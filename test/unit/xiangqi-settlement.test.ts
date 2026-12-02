// AC6、AC7、AC9：联机象棋结算的持续重试、故障注入与退出时的未计入记录（编码计划 K3、K4、§5.1）。
import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../src/clock.js';
import type { BalanceEntry, XiangqiGameSettlement } from '../../src/db/users.js';
import { createLogger, setLogger } from '../../src/log.js';
import { XiangqiSettler } from '../../src/xiangqi/settlement.js';

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

const input = (gameId = 'g-1', roomId = '1234'): XiangqiGameSettlement => ({ gameId, roomId, gameNo: 3, winnerId: 11, loserId: 22 });
const rows: BalanceEntry[] = [
  { userId: 11, username: 'w', before: 1000, after: 1010, delta: 10 },
  { userId: 22, username: 'l', before: 1000, after: 990, delta: -10 },
];

function capture() {
  const lines: any[] = [];
  setLogger(createLogger((l) => lines.push(JSON.parse(l))));
  return lines;
}

describe('XiangqiSettler', () => {
  it('第一次成功：返回确认值，不登记为未计入，不写错误日志', async () => {
    const lines = capture();
    const s = new XiangqiSettler(async () => rows, new FakeClock());
    const attempts: number[] = [];
    const out = await s.settle(input(), { onAttempt: (n) => attempts.push(n), onApplied: () => { throw new Error('不应调用'); } });
    expect(out).toEqual(rows);
    expect(attempts).toEqual([1]);
    expect(s.pendingCount()).toBe(0);
    expect(lines.filter((l) => l.level === 'error')).toEqual([]);
  });

  it('连续失败 3 次后成功：尝试 4 次，间隔 200、400、800 毫秒；onApplied 只调用一次；日志 error→warn→warn→info', async () => {
    const lines = capture();
    const clock = new FakeClock();
    const t0 = clock.now();
    const at: number[] = [];
    let n = 0;
    const s = new XiangqiSettler(async () => {
      at.push(clock.now() - t0);
      if (++n <= 3) throw new Error('db down');
      return rows;
    }, clock);
    const applied: BalanceEntry[][] = [];
    const attempts: number[] = [];
    const first = await s.settle(input(), { onAttempt: (k) => attempts.push(k), onApplied: (r) => applied.push(r) });
    expect(first).toBeNull();
    expect(s.pendingCount()).toBe(1);
    expect(s.pendingCount('1234')).toBe(1);
    expect(s.pendingCount('9999')).toBe(0);
    for (const step of [200, 400, 800]) {
      clock.advance(step - 1);
      await flush();
      expect(applied).toHaveLength(0);
      clock.advance(1);
      await flush();
    }
    expect(at).toEqual([0, 200, 600, 1400]);
    expect(attempts).toEqual([1, 2, 3, 4]);
    expect(applied).toEqual([rows]);
    expect(s.pendingCount()).toBe(0);
    clock.advance(60_000);
    await flush();
    expect(applied).toHaveLength(1);
    const evs = lines.filter((l) => String(l.event).startsWith('xiangqi_settlement_'));
    expect(evs.map((e) => [e.level, e.event])).toEqual([
      ['error', 'xiangqi_settlement_failed'],
      ['warn', 'xiangqi_settlement_retry'],
      ['warn', 'xiangqi_settlement_retry'],
      ['info', 'xiangqi_settlement_recovered'],
    ]);
    expect(evs[0]).toMatchObject({ roomId: '1234', gameId: 'g-1', gameNo: 3, winnerId: 11, loserId: 22, attempt: 1, error: 'db down' });
  });

  it('连续失败 20 次仍在重试（没有上限），间隔封顶 5,000 毫秒', async () => {
    capture();
    const clock = new FakeClock();
    const at: number[] = [];
    let n = 0;
    const s = new XiangqiSettler(async () => {
      at.push(clock.now());
      if (++n <= 25) throw new Error('db down');
      return rows;
    }, clock);
    let applied = 0;
    await s.settle(input(), { onAttempt: () => undefined, onApplied: () => applied++ });
    for (let i = 0; i < 1500 && applied === 0; i++) {
      clock.advance(100);
      await flush();
    }
    expect(n).toBe(26);
    expect(applied).toBe(1);
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    expect(Math.max(...gaps)).toBe(5000);
    expect(gaps.slice(0, 6)).toEqual([200, 400, 800, 1600, 3200, 5000]);
  });

  it('故障注入 outage：期间不调用写库函数；解除后计入', async () => {
    capture();
    const clock = new FakeClock();
    let calls = 0;
    const s = new XiangqiSettler(async () => {
      calls++;
      return rows;
    }, clock);
    s.setFault('1234', { outage: true });
    let applied = 0;
    expect(await s.settle(input(), { onAttempt: () => undefined, onApplied: () => applied++ })).toBeNull();
    clock.advance(10_000);
    await flush();
    expect(calls).toBe(0);
    expect(s.faultOf('1234')).toEqual({ outage: true, ackLoss: 0 });
    s.setFault('1234', { outage: false });
    clock.advance(5000);
    await flush();
    expect(calls).toBe(1);
    expect(applied).toBe(1);
    // 其他房间号不受影响
    s.setFault('1234', { outage: true });
    expect(await s.settle(input('g-2', '5678'), { onAttempt: () => undefined, onApplied: () => undefined })).toEqual(rows);
  });

  it('故障注入 ackLoss：把 afterCommit 传给写库函数，抛错后用同一局重试', async () => {
    capture();
    const clock = new FakeClock();
    const seen: string[] = [];
    const s = new XiangqiSettler(async (inp, opts) => {
      seen.push(inp.gameId);
      opts.afterCommit?.();
      return rows;
    }, clock);
    s.setFault('1234', { ackLoss: 2 });
    let attempts = 0;
    let applied = 0;
    expect(await s.settle(input(), { onAttempt: (k) => (attempts = k), onApplied: () => applied++ })).toBeNull();
    clock.advance(200);
    await flush();
    clock.advance(400);
    await flush();
    expect(attempts).toBe(3);
    expect(applied).toBe(1);
    expect(seen).toEqual(['g-1', 'g-1', 'g-1']);
    expect(s.faultOf('1234')).toEqual({ outage: false, ackLoss: 0 });
    s.clearFault('1234');
    expect(s.faultOf('1234')).toEqual({ outage: false, ackLoss: 0 });
  });

  it('reportUnsettled：每个未计入对局各一条 xiangqi_settlement_lost（error），已计入的不写；之后不再尝试', async () => {
    const clock = new FakeClock();
    let fail = true;
    let calls = 0;
    const s = new XiangqiSettler(async () => {
      calls++;
      if (fail) throw new Error('db down');
      return rows;
    }, clock);
    capture();
    await s.settle(input('g-a', '1111'), { onAttempt: () => undefined, onApplied: () => undefined });
    await s.settle({ gameId: 'g-b', roomId: '2222', gameNo: 1, winnerId: 33, loserId: 44 }, { onAttempt: () => undefined, onApplied: () => undefined });
    clock.advance(200);
    await flush();
    fail = false;
    await s.settle(input('g-c', '3333'), { onAttempt: () => undefined, onApplied: () => undefined });
    const lines = capture();
    s.reportUnsettled('shutdown');
    const lost = lines.filter((l) => l.event === 'xiangqi_settlement_lost');
    expect(lost).toHaveLength(2);
    expect(lost.every((l) => l.level === 'error')).toBe(true);
    expect(lost.map((l) => l.gameId).sort()).toEqual(['g-a', 'g-b']);
    const a = lost.find((l) => l.gameId === 'g-a');
    expect(Object.keys(a).sort()).toEqual(['attempts', 'event', 'gameId', 'gameNo', 'level', 'loserId', 'msg', 'reason', 'roomId', 'ts', 'winnerId']);
    expect(a).toMatchObject({ roomId: '1111', gameNo: 3, winnerId: 11, loserId: 22, attempts: 2, reason: 'shutdown' });
    expect(a.msg).toContain('gameId');
    expect(s.pendingCount()).toBe(0);
    const before = calls;
    clock.advance(60_000);
    await flush();
    expect(calls).toBe(before);
    // 可重复调用，不再重复记录
    s.reportUnsettled('crash');
    expect(lines.filter((l) => l.event === 'xiangqi_settlement_lost')).toHaveLength(2);
  });
});
