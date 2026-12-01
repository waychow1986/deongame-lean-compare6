// 德扑电脑玩家（计划 §8.1：AC12、AC15、AC21、AC24，AC10/AC11 含电脑的手，R4 牌桌关闭时结算）。
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registered, startEnv, waitFor, type Client, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => {
  env = await startEnv({ handGapMs: 200, botDelayMinMs: 50, botDelayMaxMs: 100 });
});
afterAll(async () => {
  await env?.close();
});

type P = Client & { name: string; id: number };

async function st(c: Client, id: string) {
  return (await c.get(`/api/rooms/${id}/state`)).body.room;
}
async function me(c: Client) {
  return (await c.get('/api/me')).body.user;
}
async function ownerTable(): Promise<{ id: string; a: P }> {
  const a = await registered(env.base);
  const id = (await a.post('/api/rooms', { game: 'poker' })).body.room.id;
  return { id, a };
}
async function listed(c: Client, id: string) {
  return (await c.get('/api/rooms?game=poker')).body.rooms.find((r: any) => r.id === id);
}
const addBot = (c: Client, id: string, seat?: number) => c.post(`/api/rooms/${id}/poker/bots`, seat === undefined ? {} : { seat });
const removeBot = (c: Client, id: string, seat: number) => c.post(`/api/rooms/${id}/poker/bots/remove`, { seat });

/** 由真人一方按“能过牌就过牌，否则跟注”打完当前一手 */
async function playPassive(c: Client, id: string, seat: number) {
  return waitFor(async () => {
    const s = await st(c, id);
    if (s.hand?.result) return s;
    if (s.hand && s.hand.toActSeat === seat && s.hand.myOptions) {
      const o = s.hand.myOptions;
      await c.post(`/api/rooms/${id}/poker/action`, { action: o.canCheck ? 'check' : 'call', actionSeq: s.hand.actionSeq });
    }
    return null;
  }, 20_000, 30);
}

describe('一名真人加电脑补位（AC15、FR-060、FR-063～FR-066）', () => {
  it('房主一人入座、加 1 名电脑后开局；电脑回合没有限时并在延时内行动；打到结算，房主账户按盈亏计入一次', async () => {
    const { id, a } = await ownerTable();
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 });
    let s = await st(a, id);
    expect(s.me.isOwner).toBe(true);
    expect(s.counts).toEqual({ seated: 1, bots: 0, humanMembers: 1 });
    expect(s.nextHandAt).toBeNull();
    const r = await addBot(a, id);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ seat: 1, botNo: 1, name: '电脑 1' });
    s = await st(a, id);
    expect(s.counts).toEqual({ seated: 2, bots: 1, humanMembers: 1 });
    expect(s.seats[1].player).toMatchObject({ kind: 'bot', userId: null, botNo: 1, username: '电脑 1', stack: 1000, removing: false, connected: true, isOwner: false });
    expect(s.seats[0].player).toMatchObject({ kind: 'human', userId: a.id, botNo: null });
    expect(s.nextHandAt).not.toBeNull();
    // 单挑：庄家 0（房主，小盲）先行动，跟注后轮到电脑（大盲）
    s = await waitFor(async () => {
      const x = await st(a, id);
      return x.hand && !x.hand.result ? x : null;
    }, 3000, 10);
    expect(s.hand.withBots).toBe(true);
    expect(s.hand.toActSeat).toBe(0);
    expect(s.hand.actionDeadline).not.toBeNull();
    await a.post(`/api/rooms/${id}/poker/action`, { action: 'call', actionSeq: s.hand.actionSeq });
    s = await st(a, id);
    if (s.hand.toActSeat === 1) {
      expect(s.hand.actionDeadline).toBeNull();
      const seq = s.hand.actionSeq;
      // 摊牌前看不到电脑底牌
      expect(s.hand.shown['1']).toBeUndefined();
      await waitFor(async () => (await st(a, id)).hand.actionSeq !== seq, 2000, 10);
    }
    const fin = await playPassive(a, id, 0);
    const mine = fin.hand.result.deltas;
    expect(mine).toHaveLength(1); // 只含真人
    await waitFor(async () => !(await st(a, id)).hand?.result?.settlementPending || null);
    const after = await st(a, id);
    const d = (after.hand.handNo === fin.hand.handNo ? after : fin).hand.result.deltas[0];
    expect(d.userId).toBe(a.id);
    expect((await me(a)).pokerChips).toBe(d.delta);
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('指定牌序与 1 名电脑打到摊牌：分池正确，房主账户按盈亏计入一次（AC10、AC11）', async () => {
    const { id, a } = await ownerTable();
    // 单挑：庄家 0（小盲）。发牌从 0 起：0: As Ah；1: 7c 2d；公共牌 Kd 9s 4h / 3c / 8d（烧牌穿插）
    const deck = ['As', '7c', 'Ah', '2d', 'Qc', 'Kd', '9s', '4h', 'Jc', '3c', 'Tc', '8d'];
    await a.hook('POST', `/api/test/poker/${id}/next-hand`, { deck, buttonSeat: 0 });
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 });
    await addBot(a, id, 1);
    // 房主一路过牌或跟注；电脑弱牌可能弃牌，也可能跟到摊牌
    const fin = await playPassive(a, id, 0);
    const res = fin.hand.result;
    const total = res.pots.reduce((x: number, p: any) => x + p.amount, 0);
    expect(res.pots.every((p: any) => p.winners.every((w: any) => w.seat === 0))).toBe(true);
    const d = res.deltas[0];
    expect(d.delta).toBeGreaterThan(0);
    expect(d.delta).toBeLessThanOrEqual(total / 2);
    await waitFor(async () => (await me(a)).pokerChips === d.delta || null);
    if (fin.hand.phase === 'showdown') expect(fin.hand.shown).toMatchObject({ 0: ['As', 'Ah'], 1: ['7c', '2d'] });
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('只有电脑在座（房主未入座）时不开局', async () => {
    const { id, a } = await ownerTable();
    await addBot(a, id);
    await addBot(a, id);
    await new Promise((r) => setTimeout(r, 500));
    const s = await st(a, id);
    expect(s.counts).toMatchObject({ seated: 2, bots: 2 });
    expect(s.hand).toBeNull();
    expect(s.nextHandAt).toBeNull();
    await a.post(`/api/rooms/${id}/leave`);
  });
});

describe('人数上限含电脑（AC12、AC21、FR-010、FR-011、FR-062）', () => {
  it('房主加 8 名电脑后坐满：再加电脑、真人加入都返回 ROOM_FULL；大厅显示 full 与 bots；移除一名后真人可以加入并入座', async () => {
    const { id, a } = await ownerTable();
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 });
    for (let i = 0; i < 8; i++) expect((await addBot(a, id)).status).toBe(201);
    const full = await addBot(a, id);
    expect(full.status).toBe(409);
    expect(full.body.error).toMatchObject({ code: 'ROOM_FULL', message: '牌桌已坐满 9 人（真人与电脑玩家合计）' });
    const b = await registered(env.base);
    const j = await b.post(`/api/rooms/${id}/join`);
    expect(j.status).toBe(409);
    expect(j.body.error.code).toBe('ROOM_FULL');
    expect(await listed(b, id)).toMatchObject({ players: 9, bots: 8, status: 'full', joinable: false });
    // 不自动让位；房主移除一名后真人可以入座
    const rm = await removeBot(a, id, 8);
    expect(rm.status).toBe(200);
    const s = await st(a, id);
    if (rm.body.removed === 'after_hand') {
      await playPassive(a, id, 0);
      await waitFor(async () => (await st(a, id)).seats[8].player === null || null, 5000);
    }
    expect((await b.post(`/api/rooms/${id}/join`)).status).toBe(200);
    expect((await b.post(`/api/rooms/${id}/poker/sit`, { seat: 8 })).status).toBe(200);
    expect(s.counts.bots).toBeGreaterThanOrEqual(7);
    await b.post(`/api/rooms/${id}/leave`);
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('只有房主、没有电脑时不开局；列表中 bots=0，象棋房间 bots=0', async () => {
    const { id, a } = await ownerTable();
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 3 });
    await new Promise((r) => setTimeout(r, 400));
    expect((await st(a, id)).hand).toBeNull();
    expect(await listed(a, id)).toMatchObject({ players: 1, bots: 0, status: 'waiting' });
    await a.post(`/api/rooms/${id}/leave`);
    const x = await registered(env.base);
    const xid = (await x.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
    const xs = (await x.get('/api/rooms?game=xiangqi')).body.rooms.find((r: any) => r.id === xid);
    expect(xs.bots).toBe(0);
    await x.post(`/api/rooms/${xid}/leave`);
  });
});

describe('权限、加入与移除时机、关闭（AC24、FR-060、FR-063、FR-067、FR-068）', () => {
  it('非房主加入或移除返回 NOT_OWNER；不在房间返回 NOT_IN_ROOM；座位不对返回 BAD_REQUEST / SEAT_TAKEN / BOT_NOT_FOUND', async () => {
    const { id, a } = await ownerTable();
    const b = await registered(env.base);
    expect((await addBot(b, id)).body.error.code).toBe('NOT_IN_ROOM');
    await b.post(`/api/rooms/${id}/join`);
    const nb = await addBot(b, id);
    expect(nb.status).toBe(403);
    expect(nb.body.error).toMatchObject({ code: 'NOT_OWNER', message: '只有房主可以加入或移除电脑玩家' });
    expect((await st(b, id)).me.isOwner).toBe(false);
    await addBot(a, id, 2);
    expect((await removeBot(b, id, 2)).body.error.code).toBe('NOT_OWNER');
    expect((await addBot(a, id, 9)).status).toBe(400);
    expect((await addBot(a, id, 2)).body.error.code).toBe('SEAT_TAKEN');
    const nf = await removeBot(a, id, 4);
    expect(nf.status).toBe(404);
    expect(nf.body.error.code).toBe('BOT_NOT_FOUND');
    await b.post(`/api/rooms/${id}/poker/sit`, { seat: 4 });
    expect((await removeBot(a, id, 4)).body.error.code).toBe('BOT_NOT_FOUND'); // 真人座位不能当电脑移除
    expect((await removeBot(a, id, 99)).status).toBe(400);
    await b.post(`/api/rooms/${id}/leave`);
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('牌局中加入的电脑下一手才参与；牌局中移除的电脑返回 after_hand，打完本手后离座；没有牌局时立即离座', async () => {
    const { id, a } = await ownerTable();
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 });
    // 没有牌局时加入再移除：立即离座
    await addBot(a, id, 5);
    // nextHandAt 已排定但还没开局：电脑不在任何一手里
    const now = await removeBot(a, id, 5);
    expect(now.body.removed).toBe('now');
    let s = await st(a, id);
    expect(s.seats[5].player).toBeNull();
    expect(s.nextHandAt).toBeNull();
    await addBot(a, id, 1);
    s = await waitFor(async () => {
      const x = await st(a, id);
      return x.hand && !x.hand.result ? x : null;
    }, 3000, 10);
    const mid = await addBot(a, id, 2);
    expect(mid.status).toBe(201);
    s = await st(a, id);
    expect(s.seats[2].player.waitingNextHand).toBe(true);
    expect(s.seats[2].player.inHand).toBe(false);
    const rm = await removeBot(a, id, 1);
    if (rm.body.removed === 'after_hand') {
      expect((await st(a, id)).seats[1].player.removing).toBe(true);
      expect((await removeBot(a, id, 1)).body.removed).toBe('after_hand');
      await playPassive(a, id, 0);
      expect((await st(a, id)).seats[1].player).toBeNull();
    }
    // 下一手由房主与电脑 2 参与
    s = await waitFor(async () => {
      const x = await st(a, id);
      return x.hand && x.hand.handNo === 2 ? x : null;
    }, 5000);
    // 电脑 1 加入后被立即移除，座位 1 是电脑 2，座位 2 是电脑 3
    expect(s.seats[2].player).toMatchObject({ waitingNextHand: false, botNo: 3 });
    expect((await addBot(a, id)).body.botNo).toBe(4); // 编号不复用
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('最后一名真人离开后牌桌关闭：列表中没有、状态接口 404；一手中途离开的真人账户恰好减去已投入额一次（R4）', async () => {
    const { id, a } = await ownerTable();
    await a.hook('POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 1 });
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 });
    await addBot(a, id, 1);
    await addBot(a, id, 2);
    // 庄家 1、小盲 2、大盲 0（房主已投入 10）
    const s = await waitFor(async () => {
      const x = await st(a, id);
      return x.hand && !x.hand.result ? x : null;
    }, 3000, 10);
    expect(s.hand.bbSeat).toBe(0);
    expect((await a.post(`/api/rooms/${id}/leave`)).status).toBe(200);
    expect(await listed(a, id)).toBeUndefined();
    const g = await a.get(`/api/rooms/${id}/state`);
    expect(g.status).toBe(404);
    expect(g.body.error.code).toBe('ROOM_NOT_FOUND');
    await waitFor(async () => (await me(a)).pokerChips === -10 || null);
    await new Promise((r) => setTimeout(r, 300));
    expect((await me(a)).pokerChips).toBe(-10);
  });

  it('两名真人与电脑同桌：一人中途离桌，其余人打完，离桌者的盈亏计入一次', async () => {
    const { id, a } = await ownerTable();
    const b = await registered(env.base);
    await a.hook('POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 2 });
    await b.post(`/api/rooms/${id}/join`);
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 });
    await b.post(`/api/rooms/${id}/poker/sit`, { seat: 1 });
    await addBot(a, id, 2);
    // 庄家 2、小盲 0（a 投入 5）、大盲 1
    await waitFor(async () => {
      const x = await st(a, id);
      return x.hand && !x.hand.result ? x : null;
    }, 3000, 10);
    await a.post(`/api/rooms/${id}/leave`);
    await playPassive(b, id, 1);
    await waitFor(async () => (await me(a)).pokerChips === -5 || null);
    await new Promise((r) => setTimeout(r, 300));
    expect((await me(a)).pokerChips).toBe(-5);
    await b.post(`/api/rooms/${id}/leave`);
  });
});
