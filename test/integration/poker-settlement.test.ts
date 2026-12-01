// AC16 / FR-048：德扑每手盈亏只计入一次（计划 §8.1）。
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { faultyPool, registered, startEnv, waitFor, type Client, type FaultyPool, type TestEnv } from './helpers.js';

let env: TestEnv;
let fp: FaultyPool;
beforeAll(async () => {
  env = await startEnv({ handGapMs: 60_000 }, (p) => (fp = faultyPool(p)));
});
afterAll(async () => {
  await env?.close();
});

async function st(c: Client, id: string) {
  return (await c.get(`/api/rooms/${id}/state`)).body.room;
}
async function me(c: Client) {
  return (await c.get('/api/me')).body.user;
}

describe('复现：结算写库已提交但确认丢失后重试（AC16）', () => {
  it('两名真人打一手，提交后抛错一次：每人账户只变化一次', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.room.id;
    // 单挑：庄家 0 为小盲，先行动
    await a.hook('POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 0 });
    await b.post(`/api/rooms/${id}/join`);
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 });
    await b.post(`/api/rooms/${id}/poker/sit`, { seat: 1 });
    // handGapMs 很长，用造数入口无法缩短开局间隔，改为直接触发
    const table: any = env.app.ctx.rooms.rooms.get(id);
    table.startNextHand();
    const s = await st(a, id);
    expect(s.hand.toActSeat).toBe(0);
    fp.failPokerCommitAfterSuccess(1);
    const r = await a.post(`/api/rooms/${id}/poker/action`, { action: 'fold', actionSeq: s.hand.actionSeq });
    expect(r.status).toBe(200);
    await waitFor(async () => {
      const x = await st(a, id);
      return x.hand.result && !x.hand.result.settlementPending ? x : null;
    }, 15_000);
    expect(fp.injected()).toBe(1);
    // 小盲弃牌：a −5，b +5；各自只计一次
    expect((await me(a)).pokerChips).toBe(-5);
    expect((await me(b)).pokerChips).toBe(5);
    await a.post(`/api/rooms/${id}/leave`);
    await b.post(`/api/rooms/${id}/leave`);
  });
});

describe('settlePokerHand 幂等（R1）', () => {
  it('同一 handId 调用两次：第二次返回相同的 before/after，账户不变，表中每人只有一行', async () => {
    const { settlePokerHand } = await import('../../src/db/users.js');
    const { randomUUID } = await import('node:crypto');
    const a = await registered(env.base);
    const b = await registered(env.base);
    const handId = randomUUID();
    const input = { handId, roomId: '9999', handNo: 3, entries: [{ userId: a.id, delta: -40 }, { userId: b.id, delta: 40 }] };
    const r1 = await settlePokerHand(env.pool, input);
    const r2 = await settlePokerHand(env.pool, input);
    expect(r1).toEqual(r2);
    expect(r1.find((x) => x.userId === a.id)).toMatchObject({ username: a.name, before: 0, after: -40, delta: -40 });
    expect((await me(a)).pokerChips).toBe(-40);
    expect((await me(b)).pokerChips).toBe(40);
    const rows = await env.pool.query('SELECT user_id, delta, chips_before, chips_after, hand_no, room_id FROM poker_hand_settlements WHERE hand_id = $1 ORDER BY user_id', [handId]);
    expect(rows.rowCount).toBe(2);
    expect(rows.rows[0]).toMatchObject({ hand_no: 3, room_id: '9999' });
  });

  it('同一 handId 并发调用两次：账户只变化一次', async () => {
    const { settlePokerHand } = await import('../../src/db/users.js');
    const { randomUUID } = await import('node:crypto');
    const a = await registered(env.base);
    const b = await registered(env.base);
    const input = { handId: randomUUID(), roomId: '9999', handNo: 1, entries: [{ userId: a.id, delta: 15 }, { userId: b.id, delta: -15 }] };
    const [x, y] = await Promise.all([settlePokerHand(env.pool, input), settlePokerHand(env.pool, input)]);
    expect(x).toEqual(y);
    expect((await me(a)).pokerChips).toBe(15);
    expect((await me(b)).pokerChips).toBe(-15);
  });

  it('不同的手各自计入；已删除的账号跳过', async () => {
    const { settlePokerHand } = await import('../../src/db/users.js');
    const { randomUUID } = await import('node:crypto');
    const a = await registered(env.base);
    await settlePokerHand(env.pool, { handId: randomUUID(), roomId: 'r', handNo: 1, entries: [{ userId: a.id, delta: 10 }, { userId: 987654321, delta: -10 }] });
    await settlePokerHand(env.pool, { handId: randomUUID(), roomId: 'r', handNo: 2, entries: [{ userId: a.id, delta: 10 }] });
    expect((await me(a)).pokerChips).toBe(20);
  });
});

describe('故障注入入口 settlement-fault（R11）', () => {
  it('ackLoss: 2 时尝试 3 次，账户只变化一次；参数校验', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.room.id;
    expect((await a.post(`/api/test/poker/${id}/settlement-fault`, { ackLoss: 2 })).status).toBe(404); // 没有口令
    expect((await a.hook('POST', `/api/test/poker/${id}/settlement-fault`, { ackLoss: 0 })).status).toBe(400);
    expect((await a.hook('POST', `/api/test/poker/${id}/settlement-fault`, { ackLoss: 6 })).status).toBe(400);
    expect((await a.hook('POST', `/api/test/poker/0000/settlement-fault`, { ackLoss: 1 })).body.error.code).toBe('ROOM_NOT_FOUND');
    const ok = await a.hook('POST', `/api/test/poker/${id}/settlement-fault`, { ackLoss: 2 });
    expect(ok.body).toEqual({ ok: true, ackLoss: 2 });
    await a.hook('POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 0 });
    await b.post(`/api/rooms/${id}/join`);
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 });
    await b.post(`/api/rooms/${id}/poker/sit`, { seat: 1 });
    (env.app.ctx.rooms.rooms.get(id) as any).startNextHand();
    const s = await st(a, id);
    await a.post(`/api/rooms/${id}/poker/action`, { action: 'fold', actionSeq: s.hand.actionSeq });
    const fin = await waitFor(async () => {
      const x = await st(b, id);
      return x.hand.result && !x.hand.result.settlementPending ? x : null;
    }, 15_000);
    expect(fin.hand.result.settlementAttempts).toBe(3);
    expect(fin.hand.result.deltas.find((d: any) => d.userId === b.id)).toMatchObject({ before: 0, after: 5, delta: 5, applied: true });
    expect((await me(a)).pokerChips).toBe(-5);
    expect((await me(b)).pokerChips).toBe(5);
    await new Promise((r) => setTimeout(r, 1500));
    expect((await me(b)).pokerChips).toBe(5);
    await a.post(`/api/rooms/${id}/leave`);
    await b.post(`/api/rooms/${id}/leave`);
  });
});
