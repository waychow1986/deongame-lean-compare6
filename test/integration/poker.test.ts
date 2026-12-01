import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registered, startEnv, waitFor, type Client, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => {
  env = await startEnv({ handGapMs: 300 });
});
afterAll(async () => {
  await env?.close();
});

type P = Client & { name: string; id: number };

async function table(n: number, opts: { deck?: string[]; buttonSeat?: number } = {}): Promise<{ id: string; ps: P[] }> {
  const ps: P[] = [];
  for (let i = 0; i < n; i++) ps.push(await registered(env.base));
  const id = (await ps[0].post('/api/rooms', { game: 'poker' })).body.room.id;
  if (opts.deck || opts.buttonSeat !== undefined) await ps[0].hook('POST', `/api/test/poker/${id}/next-hand`, opts);
  for (let i = 0; i < n; i++) {
    if (i > 0) expect((await ps[i].post(`/api/rooms/${id}/join`)).status).toBe(200);
    expect((await ps[i].post(`/api/rooms/${id}/poker/sit`, { seat: i })).status).toBe(200);
  }
  return { id, ps };
}
async function st(c: Client, id: string) {
  return (await c.get(`/api/rooms/${id}/state`)).body.room;
}
async function handStarted(c: Client, id: string, handNo = 1) {
  return waitFor(async () => {
    const s = await st(c, id);
    return s.hand && s.hand.handNo === handNo ? s : null;
  }, 4000);
}
async function doAct(c: Client, id: string, action: string, amount?: number) {
  const s = await st(c, id);
  const r = await c.post(`/api/rooms/${id}/poker/action`, { action, amount, actionSeq: s.hand.actionSeq });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r;
}
async function me(c: Client) {
  return (await c.get('/api/me')).body.user;
}

describe('入座与开局（AC12、AC19、FR-040、FR-041）', () => {
  it('1 人时等待；第 2 人入座后间隔开局；盲注 5/10；列表显示可入座', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.room.id;
    let s = await st(a, id);
    expect(s.config).toEqual({ seats: 9, smallBlind: 5, bigBlind: 10, buyIn: 1000, actionSeconds: 30, minPlayers: 2 });
    expect(s.me.seat).toBeNull();
    await a.post(`/api/rooms/${id}/poker/sit`, { seat: 4 });
    s = await st(a, id);
    expect(s.status).toBe('waiting');
    expect(s.nextHandAt).toBeNull();
    expect(s.seats[4].player).toMatchObject({ username: a.name, stack: 1000 });
    await b.post(`/api/rooms/${id}/join`);
    expect((await b.post(`/api/rooms/${id}/poker/sit`, { seat: 4 })).body.error.code).toBe('SEAT_TAKEN');
    await b.post(`/api/rooms/${id}/poker/sit`, { seat: 6 });
    s = await st(a, id);
    expect(s.nextHandAt).not.toBeNull();
    s = await handStarted(a, id);
    expect(s.status).toBe('playing');
    const bets = s.seats.filter((x: any) => x.player).map((x: any) => x.player.bet).sort();
    expect(bets).toEqual([10, 5]);
    expect(s.hand.myHole).toHaveLength(2);
    const l = await a.get('/api/rooms?game=poker');
    expect(l.body.rooms.find((r: any) => r.id === id)).toMatchObject({ status: 'open', joinable: true, players: 2, capacity: 9, owner: { xiangqiScore: null } });
  });

  it('最多 9 人入座，第 10 人无法入座', async () => {
    const { id, ps } = await table(9);
    const l = await ps[0].get('/api/rooms?game=poker');
    expect(l.body.rooms.find((r: any) => r.id === id)).toMatchObject({ status: 'full', joinable: false, players: 9 });
    const x = await registered(env.base);
    const r = await x.post(`/api/rooms/${id}/join`);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatchObject({ code: 'ROOM_FULL', message: '牌桌已坐满 9 人（真人与电脑玩家合计）' });
    for (const p of ps) await p.post(`/api/rooms/${id}/leave`);
  });
});

describe('发牌、下注与摊牌（AC10、FR-042、FR-043）', () => {
  it('3 人按指定牌序打到摊牌：只看到自己的底牌，公共牌依次出现，摊牌分池', async () => {
    // 庄家 0、小盲 1、大盲 2；发牌从 1 起：1: Ah Ad；2: Kh Kd；0: Qh Qd；公共牌 2c 7s 9d / Jc / 3h
    const deck = ['Ah', 'Kh', 'Qh', 'Ad', 'Kd', 'Qd', '4c', '2c', '7s', '9d', '5c', 'Jc', '6c', '3h'];
    const { id, ps } = await table(3, { deck, buttonSeat: 0 });
    const s0 = await handStarted(ps[0], id);
    expect([s0.hand.buttonSeat, s0.hand.sbSeat, s0.hand.bbSeat]).toEqual([0, 1, 2]);
    expect(s0.hand.board).toEqual([]);
    const holes = [['Qh', 'Qd'], ['Ah', 'Ad'], ['Kh', 'Kd']];
    for (let i = 0; i < 3; i++) {
      const s = await st(ps[i], id);
      expect(s.hand.myHole).toEqual(holes[i]);
      const text = JSON.stringify(s);
      for (let j = 0; j < 3; j++) if (j !== i) for (const card of holes[j]) expect(text).not.toContain(`"${card}"`);
      expect(text).not.toContain('"Jc"');
      expect(s.hand.shown).toEqual({});
    }
    expect((await st(ps[0], id)).hand.myOptions).toMatchObject({ canCheck: false, callAmount: 10 });
    expect((await st(ps[1], id)).hand.myOptions).toBeNull();
    expect((await ps[1].post(`/api/rooms/${id}/poker/action`, { action: 'call', actionSeq: s0.hand.actionSeq })).body.error.code).toBe('NOT_YOUR_TURN');
    await doAct(ps[0], id, 'call');
    await doAct(ps[1], id, 'call');
    await doAct(ps[2], id, 'check');
    expect((await st(ps[0], id)).hand).toMatchObject({ phase: 'flop', board: ['2c', '7s', '9d'] });
    const bad = await ps[1].post(`/api/rooms/${id}/poker/action`, { action: 'call', actionSeq: (await st(ps[1], id)).hand.actionSeq });
    expect(bad.status).toBe(422);
    expect(bad.body.error).toMatchObject({ code: 'INVALID_ACTION', reason: 'NOTHING_TO_CALL' });
    await doAct(ps[1], id, 'bet', 50);
    await doAct(ps[2], id, 'call');
    await doAct(ps[0], id, 'fold');
    expect((await st(ps[2], id)).hand).toMatchObject({ phase: 'turn', board: ['2c', '7s', '9d', 'Jc'] });
    await doAct(ps[1], id, 'check');
    await doAct(ps[2], id, 'check');
    await doAct(ps[1], id, 'check');
    await doAct(ps[2], id, 'check');
    const fin = await waitFor(async () => {
      const s = await st(ps[0], id);
      return s.hand.result && !s.hand.result.settlementPending ? s : null;
    });
    expect(fin.hand.phase).toBe('showdown');
    expect(fin.hand.board).toEqual(['2c', '7s', '9d', 'Jc', '3h']);
    expect(fin.hand.shown).toEqual({ 1: ['Ah', 'Ad'], 2: ['Kh', 'Kd'] }); // 弃牌者的底牌不亮
    expect(fin.hand.result.pots).toEqual([{ amount: 130, winners: [{ seat: 1, username: ps[1].name, amount: 130, handName: '一对' }] }]);
    const deltas = Object.fromEntries(fin.hand.result.deltas.map((d: any) => [d.userId, d]));
    expect(deltas[ps[1].id]).toMatchObject({ before: 0, after: 70, delta: 70, applied: true });
    expect(deltas[ps[2].id]).toMatchObject({ before: 0, after: -60, delta: -60, applied: true });
    expect(deltas[ps[0].id]).toMatchObject({ delta: -10 });
    expect((await me(ps[2])).pokerChips).toBe(-60);
    expect((await me(ps[2])).xiangqiScore).toBe(1000);
    // 5 秒（测试中缩短）后开始下一手，庄家移到下一位
    const s2 = await handStarted(ps[0], id, 2);
    expect(s2.hand.buttonSeat).toBe(1);
    for (const p of ps) await p.post(`/api/rooms/${id}/leave`);
  });
});

describe('负数账户与自动再带入（AC11、AC19、FR-044、FR-045）', () => {
  it('账户为负仍能入座带入 1,000；输光后继续扣减，下一手自动再带入，积分不变', async () => {
    // 单挑：庄家 0 为小盲。发牌从 0 起：0: 7c 2d；1: As Ad
    const deck = ['7c', 'As', '2d', 'Ad', '3s', 'Kh', 'Qd', '4h', '8s', '9c', 'Jd', '5s'];
    const a = await registered(env.base);
    await a.hook('PUT', `/api/test/users/${a.name}/balances`, { pokerChips: -2350 });
    const b = await registered(env.base);
    const id = (await b.post('/api/rooms', { game: 'poker' })).body.room.id;
    await b.hook('POST', `/api/test/poker/${id}/next-hand`, { deck, buttonSeat: 0 });
    await a.post(`/api/rooms/${id}/join`);
    expect((await a.post(`/api/rooms/${id}/poker/sit`, { seat: 0 })).status).toBe(200);
    await b.post(`/api/rooms/${id}/poker/sit`, { seat: 1 });
    let s = await handStarted(a, id);
    expect(s.me.accountChips).toBe(-2350);
    await doAct(a, id, 'allin');
    await doAct(b, id, 'call');
    s = await waitFor(async () => {
      const x = await st(a, id);
      return x.hand.result && !x.hand.result.settlementPending ? x : null;
    });
    expect(s.seats[0].player.stack).toBe(0);
    expect((await me(a)).pokerChips).toBe(-3350);
    expect(s.me.accountChips).toBe(-3350);
    s = await handStarted(a, id, 2);
    expect(s.seats[0].player.stack + s.seats[0].player.bet).toBe(1000);
    expect((await me(a)).pokerChips).toBe(-3350);
    expect((await me(a)).xiangqiScore).toBe(1000);
    await a.post(`/api/rooms/${id}/leave`);
    await b.post(`/api/rooms/${id}/leave`);
  });
});

describe('超时、离桌（AC13、AC20、FR-046、FR-047）', () => {
  it('30 秒未行动自动弃牌（用造数入口缩短）', async () => {
    const { id, ps } = await table(2, { buttonSeat: 0 });
    const s = await handStarted(ps[0], id);
    expect(s.hand.actionDeadline - Date.now()).toBeGreaterThan(25_000);
    expect((await ps[0].get('/api/me')).body.activeRoom).toMatchObject({ roomId: id, game: 'poker', inGame: true, myTurnDeadline: s.hand.actionDeadline });
    await ps[0].hook('POST', `/api/test/rooms/${id}/deadline`, { msFromNow: 50 });
    const after = await waitFor(async () => {
      const x = await st(ps[1], id);
      return x.hand.result ? x : null;
    });
    expect(after.seats[0].player.lastAction).toBe('timeout_fold');
    expect(after.seats[0].player.timeoutStreak).toBe(1);
    for (const p of ps) await p.post(`/api/rooms/${id}/leave`);
  });

  it('连续 2 手超时自动离桌，座位变空', async () => {
    const { id, ps } = await table(3, { buttonSeat: 0 });
    // 第 1 手：座位 0 先行动，超时
    await handStarted(ps[0], id);
    await ps[0].hook('POST', `/api/test/rooms/${id}/deadline`, { msFromNow: 30 });
    await waitFor(async () => (await st(ps[1], id)).hand.toActSeat === 1);
    await doAct(ps[1], id, 'fold');
    await waitFor(async () => (await st(ps[1], id)).hand.result);
    // 第 2 手：庄家 1，小盲 2，大盲 0，座位 1 先行动；座位 1 弃牌后座位 2 跟注，轮到座位 0 时超时
    await handStarted(ps[1], id, 2);
    await doAct(ps[1], id, 'fold');
    await doAct(ps[2], id, 'call');
    await waitFor(async () => (await st(ps[1], id)).hand.toActSeat === 0);
    await ps[0].hook('POST', `/api/test/rooms/${id}/deadline`, { msFromNow: 30 });
    const s = await waitFor(async () => {
      const x = await st(ps[1], id);
      return x.hand.result ? x : null;
    });
    expect(s.seats[0].player).toBeNull();
    // 自动离桌后该玩家留在牌桌页还是回到大厅尚待产品负责人决定（实现报告 asks），此处不断言
    for (const p of ps) await p.post(`/api/rooms/${id}/leave`);
  });

  it('本手中离桌视为弃牌，已下注不退回，盈亏计入账户', async () => {
    const { id, ps } = await table(3, { buttonSeat: 0 });
    await handStarted(ps[0], id);
    await doAct(ps[0], id, 'raise', 40);
    const r = await ps[0].post(`/api/rooms/${id}/leave`);
    expect(r.body).toEqual({ left: true, settlement: null });
    const s = await st(ps[1], id);
    expect(s.seats[0].player).toBeNull();
    await doAct(ps[1], id, 'fold');
    await waitFor(async () => (await me(ps[0])).pokerChips === -40);
    expect((await me(ps[2])).pokerChips).toBe(45);
    for (const p of ps.slice(1)) await p.post(`/api/rooms/${id}/leave`);
  });
});
