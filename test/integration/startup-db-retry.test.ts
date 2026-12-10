// IR-363：启动时数据库暂时不可达。以子进程运行已构建的服务，连真实 PostgreSQL（经本机转发代理）。
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  REPO_ROOT,
  TcpProxy,
  canConnect,
  containsSecret,
  createSchema,
  dropSchema,
  freePort,
  realDb,
  schemaQuery,
  startService,
  type LogRecord,
  type ServiceProcess,
} from './startup-helpers.js';

const PASSWORD = process.env.AIDH_DEP_POSTGRES_PASSWORD;
const MIGRATIONS = ['001_init.sql', '002_poker_hand_settlements.sql', '003_xiangqi_game_settlements.sql'];

let cleanups: Array<() => Promise<void>> = [];

beforeAll(() => {
  // 保证子进程运行的是当前源码
  execSync('npm run build', { cwd: REPO_ROOT, stdio: 'ignore' });
}, 120_000);

afterEach(async () => {
  for (const c of cleanups.reverse()) await c().catch(() => undefined);
  cleanups = [];
});

async function setup(opts: { cut?: { marker: string; occurrence: number }; password?: string } = {}) {
  const schema = await createSchema();
  cleanups.push(() => dropSchema(schema));
  const dbPort = await freePort();
  const appPort = await freePort();
  const proxy = new TcpProxy(dbPort, realDb(), opts.cut);
  cleanups.push(() => proxy.close());
  return {
    schema,
    dbPort,
    appPort,
    proxy,
    start(): ServiceProcess {
      const svc = startService({ dbPort, appPort, schema, password: opts.password });
      cleanups.unshift(() => svc.stop()); // 先停服务，再关代理、删模式
      return svc;
    },
  };
}

async function healthz(appPort: number): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`http://127.0.0.1:${appPort}/healthz`);
  return { status: res.status, body: await res.json() };
}

const byEvent = (svc: ServiceProcess, event: string): LogRecord[] => svc.records().filter((r) => r.event === event);
const migrateFailed = (svc: ServiceProcess): LogRecord[] => svc.records().filter((r) => r.msg === '数据库迁移失败');

async function appliedVersions(schema: string): Promise<string[]> {
  const rows = await schemaQuery<{ version: string }>(schema, 'SELECT version FROM schema_migrations ORDER BY version');
  return rows.map((r) => r.version);
}

describe('启动时数据库暂时不可达（IR-363）', () => {
  it('复现 IR-363：启动时数据库不可达、若干秒后恢复，服务完成迁移并提供 /healthz', async () => {
    const env = await setup();
    const svc = env.start();
    // 前 10 秒数据库端口上没有监听（连接被拒绝），之后恢复
    await new Promise((r) => setTimeout(r, 10_000));
    expect(svc.exitInfo, `服务在数据库恢复前已退出（退出码 ${svc.exitInfo?.code}）；最后几行日志：\n${svc.tail()}`).toBeNull();
    await env.proxy.open();

    await svc.waitForEvent('migrated', 40_000);
    await svc.waitForEvent('started', 10_000);
    expect(await healthz(env.appPort)).toEqual({ status: 200, body: { status: 'ok' } });
    expect(svc.exitInfo).toBeNull();
    expect(migrateFailed(svc)).toHaveLength(0);
    expect(svc.records().filter((r) => r.level === 'fatal')).toHaveLength(0);
    expect(await appliedVersions(env.schema)).toEqual(MIGRATIONS);

    // AC2：每次连接类失败一条 warn，写明第几次重试；相邻尝试的间隔逐次不减少且至少一次更长
    const warns = byEvent(svc, 'migrate_retry');
    expect(warns.length).toBeGreaterThanOrEqual(3);
    for (const [i, w] of warns.entries()) {
      expect(w.level).toBe('warn');
      expect(w.retry).toBe(i + 1);
      expect(String(w.msg)).toContain(`第 ${i + 1} 次重试`);
    }
    const ts = warns.map((w) => Date.parse(String(w.ts)));
    const gaps = ts.slice(1).map((t, i) => t - ts[i]);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1] - 100);
    expect(gaps.some((g, i) => i > 0 && g > gaps[i - 1] + 500)).toBe(true);

    // AC6：日志不含口令
    expect(containsSecret(svc.lines, PASSWORD)).toBe(false);
  }, 60_000);

  it('数据库一开始就可用：完成迁移并监听，不写重试日志（AC5）', async () => {
    const env = await setup();
    await env.proxy.open();
    const svc = env.start();
    await svc.waitForEvent('migrated', 30_000);
    await svc.waitForEvent('started', 10_000);
    expect(await healthz(env.appPort)).toEqual({ status: 200, body: { status: 'ok' } });
    expect(byEvent(svc, 'migrate_retry')).toHaveLength(0);
    expect(migrateFailed(svc)).toHaveLength(0);
    expect(await appliedVersions(env.schema)).toEqual(MIGRATIONS);
    expect(containsSecret(svc.lines, PASSWORD)).toBe(false);
  }, 60_000);

  it.skipIf(process.env.AIDH_DEP_POSTGRES_SSLMODE === 'require')(
    '迁移中途连接中断：被中断的迁移文件回滚后重做，服务不崩溃并完成启动（FR-009；SSLMODE=require 时代理无法按内容掐断，跳过）',
    async () => {
      // 第一个连接上第 2 次出现 INSERT INTO schema_migrations 时（001 已提交、002 的 SQL 已执行未提交）掐断
      const env = await setup({ cut: { marker: 'INSERT INTO schema_migrations', occurrence: 2 } });
      await env.proxy.open();
      const svc = env.start();
      await svc.waitForEvent('migrated', 40_000);
      await svc.waitForEvent('started', 10_000);
      expect(env.proxy.cut).toBe(true);
      expect(byEvent(svc, 'uncaught_exception')).toHaveLength(0);
      expect(byEvent(svc, 'migrate_retry').length).toBeGreaterThanOrEqual(1);
      expect(migrateFailed(svc)).toHaveLength(0);
      expect(await healthz(env.appPort)).toEqual({ status: 200, body: { status: 'ok' } });
      expect(await appliedVersions(env.schema)).toEqual(MIGRATIONS);
      const [t] = await schemaQuery<{ t: string | null }>(env.schema, `SELECT to_regclass('poker_hand_settlements')::text AS t`);
      expect(t.t).toBe('poker_hand_settlements');
      expect(containsSecret(svc.lines, PASSWORD)).toBe(false);
    },
    60_000,
  );

  it('总时限内一直不可达：120～130 秒之间写 fatal“数据库迁移失败”并以退出码 1 退出，退出前没有监听（AC3）', async () => {
    const env = await setup();
    const svc = env.start();
    let listened = false;
    const probe = setInterval(() => {
      void canConnect(env.appPort).then((ok) => {
        if (ok) listened = true;
      });
    }, 1000);
    try {
      const exit = await svc.exited;
      const elapsed = exit.at - svc.startedAt;
      expect(exit.code).toBe(1);
      expect(elapsed).toBeGreaterThanOrEqual(120_000);
      expect(elapsed).toBeLessThanOrEqual(130_000);
    } finally {
      clearInterval(probe);
    }
    expect(listened).toBe(false);
    const fatals = svc.records().filter((r) => r.level === 'fatal');
    expect(fatals).toHaveLength(1);
    expect(fatals[0]).toMatchObject({ msg: '数据库迁移失败', event: 'migrate_failed' });
    expect(byEvent(svc, 'started')).toHaveLength(0);
    expect(byEvent(svc, 'migrate_retry').length).toBeGreaterThanOrEqual(3);
    expect(containsSecret(svc.lines, PASSWORD)).toBe(false);
  }, 150_000);

  it('非连接类错误（认证失败）：立即写 fatal 并以退出码 1 退出，不重试', async () => {
    const wrong = 'wrong-' + randomBytes(12).toString('hex');
    const env = await setup({ password: wrong });
    await env.proxy.open();
    const svc = env.start();
    const exit = await Promise.race([svc.exited, new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
    expect(exit, `服务 10 秒内没有退出；最后几行日志：\n${svc.tail()}`).not.toBeNull();
    expect(exit!.code).toBe(1);
    const fatals = svc.records().filter((r) => r.level === 'fatal');
    expect(fatals).toHaveLength(1);
    expect(fatals[0]).toMatchObject({ msg: '数据库迁移失败', event: 'migrate_failed' });
    expect(byEvent(svc, 'migrate_retry')).toHaveLength(0);
    expect(containsSecret(svc.lines, PASSWORD)).toBe(false);
    expect(containsSecret(svc.lines, wrong)).toBe(false);
  }, 60_000);
});
