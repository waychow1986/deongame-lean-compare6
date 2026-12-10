import { describe, expect, it } from 'vitest';
import type pg from 'pg';
import { createLogger } from '../../src/log.js';
import {
  STARTUP_RETRY_INTERVALS_MS,
  STARTUP_RETRY_TOTAL_MS,
  isConnectionError,
  migrateOnStartup,
} from '../../src/db/startup.js';

const pool = {} as pg.Pool;

function err(message: string, code?: string): Error {
  const e = new Error(message) as Error & { code?: string };
  if (code !== undefined) e.code = code;
  return e;
}
const refused = () => err('connect ECONNREFUSED 10.0.0.5:5432', 'ECONNREFUSED');
const timedOut = () => err('Connection terminated due to connection timeout');

type Step = { ms?: number; fail?: Error; ok?: string[] };

/** 假时钟 + 假迁移函数：每次尝试按脚本推进时钟后成功或失败；最后一步一直重复。 */
function harness(steps: Step[]) {
  let t = 1_000_000;
  const starts: number[] = [];
  const lines: string[] = [];
  let calls = 0;
  const opts = {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    migrateFn: async () => {
      const s = steps[Math.min(calls, steps.length - 1)];
      calls++;
      starts.push(t);
      t += s.ms ?? 0;
      if (s.fail) throw s.fail;
      return s.ok ?? [];
    },
    logger: createLogger((l) => lines.push(l)),
  };
  return {
    opts,
    starts,
    lines,
    records: () => lines.map((l) => JSON.parse(l)),
    calls: () => calls,
    now: () => t,
    t0: 1_000_000,
  };
}

describe('migrateOnStartup', () => {
  it('第一次就成功：返回已执行的迁移，不写重试日志（AC5）', async () => {
    const h = harness([{ ok: ['001_init.sql'] }]);
    await expect(migrateOnStartup(pool, h.opts)).resolves.toEqual(['001_init.sql']);
    expect(h.calls()).toBe(1);
    expect(h.lines).toHaveLength(0);
  });

  it('连续被拒绝后成功：每次失败一条 warn，第几次重试连续，间隔 1、2、4、8、15、15 秒（FR-003/FR-004）', async () => {
    const h = harness([...Array.from({ length: 6 }, () => ({ fail: refused() })), { ok: ['a.sql'] }]);
    await expect(migrateOnStartup(pool, h.opts)).resolves.toEqual(['a.sql']);
    const recs = h.records();
    expect(recs).toHaveLength(6);
    expect(recs.map((r) => r.level)).toEqual(Array(6).fill('warn'));
    expect(recs.map((r) => r.event)).toEqual(Array(6).fill('migrate_retry'));
    expect(recs.map((r) => r.retry)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(recs.map((r) => r.delayMs)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
    expect(recs[2].msg).toBe('数据库暂时连不上，第 3 次重试将在 4000 毫秒后进行');
    expect(recs[0].reason).toEqual({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED 10.0.0.5:5432' });
    expect(recs[3].elapsedMs).toBe(7000);
    expect(STARTUP_RETRY_INTERVALS_MS).toEqual([1000, 2000, 4000, 8000, 15000]);
  });

  it('耗时不一的失败：相邻尝试开始时刻的间隔逐次不减少，且至少一次更长（AC2）', async () => {
    const steps: Step[] = [];
    for (let i = 0; i < 8; i++) steps.push(i % 2 === 0 ? { ms: 5000, fail: timedOut() } : { ms: 0, fail: refused() });
    steps.push({ ok: [] });
    const h = harness(steps);
    await migrateOnStartup(pool, h.opts);
    const gaps = h.starts.slice(1).map((s, i) => s - h.starts[i]);
    expect(gaps.length).toBe(8);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1]);
    expect(gaps.some((g, i) => i > 0 && g > gaps[i - 1])).toBe(true);
  });

  it('一直被拒绝：总时限 120 秒用尽后抛出最后一次的原始错误，最后一次尝试开始于 t0+120 秒（AC3）', async () => {
    const errors: Error[] = [];
    const h = harness([{ fail: refused() }]);
    // 每次都换成新的错误对象，便于确认抛出的是最后一次
    let n = 0;
    const base = h.opts.migrateFn;
    h.opts.migrateFn = async () => {
      n++;
      try {
        return await base();
      } catch {
        const e = err(`connect ECONNREFUSED #${n}`, 'ECONNREFUSED');
        errors.push(e);
        throw e;
      }
    };
    expect(STARTUP_RETRY_TOTAL_MS).toBe(120_000);
    const thrown = await migrateOnStartup(pool, h.opts).then(
      () => null,
      (e: unknown) => e,
    );
    expect(errors.length).toBeGreaterThan(1);
    expect(thrown).toBe(errors[errors.length - 1]);
    expect(h.starts[h.starts.length - 1]).toBe(h.t0 + 120_000);
    expect(h.starts[h.starts.length - 2]).toBeLessThan(h.t0 + 120_000);
    expect(h.now()).toBeGreaterThanOrEqual(h.t0 + 120_000);
    // 最后一次失败之后不再写重试日志
    expect(h.records()).toHaveLength(h.calls() - 1);
  });

  it('每次都是 5 秒连接超时：放弃时刻在 t0+120 秒与 t0+125 秒之间（AC3）', async () => {
    const h = harness([{ ms: 5000, fail: timedOut() }]);
    await expect(migrateOnStartup(pool, h.opts)).rejects.toThrow('Connection terminated due to connection timeout');
    expect(h.now()).toBeGreaterThanOrEqual(h.t0 + 120_000);
    expect(h.now()).toBeLessThanOrEqual(h.t0 + 125_000);
  });

  it('第一次就是 SQL 错误：立即抛出，只执行 1 次迁移，不写重试日志（AC4）', async () => {
    const sqlErr = err('relation "nope" does not exist', '42P01');
    const h = harness([{ fail: sqlErr }]);
    await expect(migrateOnStartup(pool, h.opts)).rejects.toBe(sqlErr);
    expect(h.calls()).toBe(1);
    expect(h.lines).toHaveLength(0);
  });

  it('先被拒绝 2 次、再遇认证失败：立即抛出，不再重试', async () => {
    const auth = err('password authentication failed for user "app"', '28P01');
    const h = harness([{ fail: refused() }, { fail: refused() }, { fail: auth }, { ok: [] }]);
    await expect(migrateOnStartup(pool, h.opts)).rejects.toBe(auth);
    expect(h.calls()).toBe(3);
    expect(h.records()).toHaveLength(2);
  });

  it('warn 日志只记错误码与消息，不带出连接配置中的口令（AC6）', async () => {
    const secret = 'S3cr3t-pw-' + Math.random().toString(36).slice(2);
    const e = err('connect ECONNREFUSED 10.0.0.5:5432 (password auth pending)', 'ECONNREFUSED') as Error & Record<string, unknown>;
    e.config = { password: secret, user: 'app' };
    e.client = { password: secret };
    const h = harness([{ fail: e }, { ok: [] }]);
    await migrateOnStartup(pool, h.opts);
    expect(h.lines).toHaveLength(1);
    expect(h.lines[0].includes(secret)).toBe(false);
    expect(Object.keys(h.records()[0].reason).sort()).toEqual(['code', 'message']);
  });
});

describe('isConnectionError', () => {
  const yes: Array<[string, unknown]> = [
    ...['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'EHOSTDOWN', 'ENETDOWN', 'EPIPE', 'ECONNABORTED', 'ENOTFOUND', 'EAI_AGAIN'].map(
      (c) => [c, err('x', c)] as [string, unknown],
    ),
    ['连接超时', timedOut()],
    ['连接意外中断', err('Connection terminated unexpectedly')],
    ['取连接超时', err('timeout exceeded when trying to connect')],
    ['连接不可查询', err('Client has encountered a connection error and is not queryable')],
    ...['08000', '08001', '08003', '08004', '08006', '57P01', '57P02', '57P03'].map((c) => [c, err('x', c)] as [string, unknown]),
    ['AggregateError', new AggregateError([err('connect ECONNREFUSED ::1:5432', 'ECONNREFUSED'), err('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED')])],
  ];
  const no: Array<[string, unknown]> = [
    ...['28P01', '28000', '3D000', '42501', '42P01', '42601'].map((c) => [c, err('x', c)] as [string, unknown]),
    ['普通错误', err('x')],
    ['非错误对象', 'ECONNREFUSED'],
    ['null', null],
    ['AggregateError 无连接类', new AggregateError([err('x', '28P01')])],
  ];
  it.each(yes)('%s 判为连接类错误', (_n, e) => expect(isConnectionError(e)).toBe(true));
  it.each(no)('%s 不是连接类错误', (_n, e) => expect(isConnectionError(e)).toBe(false));
});
