import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registered, startEnv, waitFor, type Client, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => {
  env = await startEnv({ aiDelayMs: 50 });
});
afterAll(async () => {
  await env?.close();
});

type P = Client & { name: string; id: number };

/** 开联机房间、双方准备开局；返回红方与黑方 */
async function startOnline(): Promise<{ id: string; red: P; black: P; a: P; b: P }> {
  const a = await registered(env.base);
  const b = await registered(env.base);
  const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
  await b.post(`/api/rooms/${id}/join`);
  await a.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
  await b.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
  const s = await a.get(`/api/rooms/${id}/state`);
  const red = s.body.room.mySide === 'red' ? a : b;
  const black = red === a ? b : a;
  return { id, red, black, a, b };
}

const K = [{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' }];
async function setPos(c: Client, id: string, pieces: unknown[], turn = 'red') {
  const r = await c.hook('POST', `/api/test/xiangqi/${id}/position`, { pieces, turn });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}
async function state(c: Client, id: string) {
  return (await c.get(`/api/rooms/${id}/state`)).body.room;
}
async function move(c: Client, id: string, from: string, to: string) {
  const g = (await state(c, id)).game;
  return c.post(`/api/rooms/${id}/xiangqi/move`, { from, to, moveNo: g.moveNo });
}
async function me(c: Client) {
  return (await c.get('/api/me')).body.user;
}

describe('准备与开局（AC16、FR-020）', () => {
  it('双方都准备才开局，红黑随机，红方先走', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
    await b.post(`/api/rooms/${id}/join`);
    await a.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
    let s = await state(a, id);
    expect(s.phase).toBe('ready');
    expect(s.players[0].ready).toBe(true);
    await b.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
    s = await state(a, id);
    expect(s.phase).toBe('playing');
    expect(s.game.turn).toBe('red');
    expect(new Set(s.players.map((p: any) => p.side))).toEqual(new Set(['red', 'black']));
    expect((await a.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true })).body.error.code).toBe('GAME_NOT_ACTIVE');
  });
});

describe('暗子保密与随机（AC3、FR-022、FR-023）', () => {
  it('开局快照：将帅明摆，30 个暗子不含种类；连开 3 局排列不全相同', async () => {
    const { id, red, black } = await startOnline();
    const layouts: string[] = [];
    for (let k = 0; k < 3; k++) {
      for (const c of [red, black]) {
        const s = await state(c, id);
        const board = s.game.board;
        expect(board).toHaveLength(32);
        const hidden = board.filter((p: any) => p.hidden);
        expect(hidden).toHaveLength(30);
        for (const p of hidden) expect(Object.keys(p).sort()).toEqual(['hidden', 'side', 'sq']);
        expect(board.find((p: any) => p.sq === 'e0')).toEqual({ sq: 'e0', side: 'red', hidden: false, type: 'king' });
        expect(board.find((p: any) => p.sq === 'e9')).toEqual({ sq: 'e9', side: 'black', hidden: false, type: 'king' });
        expect(JSON.stringify(s)).not.toMatch(/"type":"(advisor|elephant|horse|chariot|cannon|pawn)"/);
      }
      const lay = await red.hook('GET', `/api/test/xiangqi/${id}/layout`);
      layouts.push(JSON.stringify(lay.body.pieces));
      // 认输后双方再准备开新局
      await red.post(`/api/rooms/${id}/xiangqi/resign`);
      await red.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
      await black.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
    }
    expect(new Set(layouts).size).toBeGreaterThan(1);
  });
});

describe('走子规则（AC4～AC6）', () => {
  it('马位暗子按马走，走后双方看到真实种类，其他暗子仍盖着；违反位置走法被拒', async () => {
    const { id, red, black } = await startOnline();
    await setPos(red, id, [...K,
      { sq: 'b0', side: 'red', type: 'chariot', hidden: true }, { sq: 'h0', side: 'red', type: 'pawn', hidden: true },
      { sq: 'b9', side: 'black', type: 'cannon', hidden: true }]);
    const bad = await move(red, id, 'b0', 'b1');
    expect(bad.status).toBe(422);
    expect(bad.body.error).toMatchObject({ code: 'ILLEGAL_MOVE', reason: 'HIDDEN_PATTERN', message: '这枚暗子在马位上，只能按马的走法走' });
    expect((await move(red, id, 'b0', 'c2')).status).toBe(200);
    for (const c of [red, black]) {
      const s = await state(c, id);
      expect(s.game.board.find((p: any) => p.sq === 'c2')).toEqual({ sq: 'c2', side: 'red', hidden: false, type: 'chariot' });
      expect(s.game.board.find((p: any) => p.sq === 'h0')).toEqual({ sq: 'h0', side: 'red', hidden: true });
      expect(s.game.moves[0]).toMatchObject({ no: 1, side: 'red', from: 'b0', to: 'c2', revealed: 'chariot' });
      expect(s.game.moves[0].text).toContain('翻开为【车】');
    }
    // AC5：翻开后按真实种类（车）走；按位置种类（马）走被拒
    await move(black, id, 'f9', 'f8');
    const asHorse = await move(red, id, 'c2', 'd4');
    expect(asHorse.status).toBe(422);
    expect(asHorse.body.error.reason).toBe('PIECE_PATTERN');
    expect((await move(red, id, 'c2', 'c8')).status).toBe(200);
  });

  it('翻开的士出九宫、象过河，对方阵地的士象继续走（AC6）', async () => {
    const { id, red, black } = await startOnline();
    await setPos(red, id, [...K, { sq: 'd2', side: 'red', type: 'advisor' }, { sq: 'c4', side: 'red', type: 'elephant' },
      { sq: 'g7', side: 'red', type: 'advisor' }, { sq: 'a9', side: 'black', type: 'pawn' }]);
    expect((await move(red, id, 'd2', 'c3')).status).toBe(200);
    expect((await move(black, id, 'a9', 'a8')).status).toBe(200);
    expect((await move(red, id, 'c4', 'e6')).status).toBe(200);
    expect((await move(black, id, 'a8', 'a7')).status).toBe(200);
    expect((await move(red, id, 'g7', 'h8')).status).toBe(200);
    expect((await move(black, id, 'a7', 'a6')).status).toBe(200);
    expect((await move(red, id, 'e6', 'g8')).status).toBe(200);
  });
});

describe('联机同步与胜负、积分（AC7、AC9、FR-029、FR-030、FR-033）', () => {
  it('一方走子后另一方长轮询立即拿到；非轮到方被拒；将死后结算 +10/−10', async () => {
    const { id, red, black } = await startOnline();
    await setPos(red, id, [...K, { sq: 'a0', side: 'red', type: 'chariot' }, { sq: 'b8', side: 'red', type: 'chariot' }, { sq: 'i3', side: 'black', type: 'pawn' }]);
    const notTurn = await move(black, id, 'i3', 'i2');
    expect(notTurn.status).toBe(409);
    expect(notTurn.body.error).toMatchObject({ code: 'NOT_YOUR_TURN', message: '还没轮到你走' });
    const s0 = await black.get(`/api/rooms/${id}/state`);
    const waiting = black.get(`/api/rooms/${id}/state?after=${s0.body.version}`);
    await new Promise((r) => setTimeout(r, 100));
    expect((await move(red, id, 'a0', 'a9')).status).toBe(200);
    const got = (await waiting).body.room;
    expect(got.game.lastMove).toEqual({ from: 'a0', to: 'a9' });
    expect(got.phase).toBe('ended');
    expect(got.game.result).toMatchObject({ winner: 'red', reason: 'checkmate' });
    const final = await waitFor(async () => {
      const s = await state(red, id);
      return s.game.result.settlement.applied ? s : null;
    });
    const st = final.game.result.settlement;
    expect(st.rated).toBe(true);
    expect(st.attempts).toBeGreaterThanOrEqual(1);
    expect(final.game.gameId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(st.entries.find((e: any) => e.userId === red.id)).toMatchObject({ before: 1000, after: 1010, delta: 10 });
    expect(st.entries.find((e: any) => e.userId === black.id)).toMatchObject({ before: 1000, after: 990, delta: -10 });
    expect((await me(red)).xiangqiScore).toBe(1010);
    expect((await me(black)).xiangqiScore).toBe(990);
  });

  it('将军提示；走后自己被将的走子被拒；困毙判负', async () => {
    const { id, red, black } = await startOnline();
    await setPos(red, id, [{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'e9', side: 'black', type: 'king' },
      { sq: 'e3', side: 'red', type: 'chariot' }, { sq: 'e7', side: 'black', type: 'chariot' }, { sq: 'a5', side: 'red', type: 'pawn' }]);
    const r = await move(red, id, 'e3', 'd3');
    expect(r.body.error).toMatchObject({ reason: 'SELF_CHECK', message: '这样走后自己的将帅会被将，不能走' });
    await setPos(red, id, [{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'd9', side: 'black', type: 'king' },
      { sq: 'e5', side: 'red', type: 'chariot' }, { sq: 'c4', side: 'red', type: 'chariot' }]);
    expect((await move(red, id, 'c4', 'c8')).status).toBe(200);
    const s = await state(black, id);
    expect(s.game.result).toMatchObject({ winner: 'red', reason: 'stalemate' });
  });

  it('积分为 0 的玩家输棋后仍为 0', async () => {
    const { id, red, black } = await startOnline();
    await black.hook('PUT', `/api/test/users/${black.name}/balances`, { xiangqiScore: 0 });
    await setPos(red, id, [...K, { sq: 'a0', side: 'red', type: 'chariot' }, { sq: 'b8', side: 'red', type: 'chariot' }, { sq: 'i3', side: 'black', type: 'pawn' }]);
    await move(red, id, 'a0', 'a9');
    await waitFor(async () => (await state(red, id)).game.result.settlement.applied);
    expect((await me(black)).xiangqiScore).toBe(0);
    const s = await state(black, id);
    expect(s.game.result.settlement.entries.find((e: any) => e.userId === black.id)).toMatchObject({ before: 0, after: 0, delta: 0 });
  });
});

describe('认输、求和、离开（AC17、FR-031）', () => {
  it('认输判负并结算', async () => {
    const { id, red, black } = await startOnline();
    await black.post(`/api/rooms/${id}/xiangqi/resign`);
    const s = await waitFor(async () => {
      const x = await state(red, id);
      return x.game.result.settlement.applied ? x : null;
    });
    expect(s.game.result).toMatchObject({ winner: 'red', reason: 'resign' });
    expect((await me(black)).xiangqiScore).toBe(990);
  });

  it('求和被拒继续并提示求和方；同意为和棋，积分不变', async () => {
    const { id, red, black } = await startOnline();
    expect((await red.post(`/api/rooms/${id}/xiangqi/draw-offer`)).status).toBe(200);
    expect((await red.post(`/api/rooms/${id}/xiangqi/draw-offer`)).body.error.code).toBe('DRAW_OFFER_PENDING');
    expect((await red.post(`/api/rooms/${id}/xiangqi/draw-response`, { accept: true })).body.error.code).toBe('NO_DRAW_OFFER');
    expect((await state(black, id)).game.drawOffer).toEqual({ from: 'red' });
    await black.post(`/api/rooms/${id}/xiangqi/draw-response`, { accept: false });
    let s = await state(red, id);
    expect(s.phase).toBe('playing');
    expect(s.game.lastDrawDeclinedBy).toBe('black');
    await black.post(`/api/rooms/${id}/xiangqi/draw-offer`);
    await red.post(`/api/rooms/${id}/xiangqi/draw-response`, { accept: true });
    s = await state(red, id);
    expect(s.game.result).toMatchObject({ winner: null, reason: 'draw_agreed' });
    expect(s.game.result.settlement).toMatchObject({ rated: true, applied: true });
    expect(s.game.result.settlement.entries.every((e: any) => e.delta === 0)).toBe(true);
    expect((await me(red)).xiangqiScore).toBe(1000);
  });

  it('对局中离开按认输判负并结算，对手留在房间并看到结果与结算（FR-031、FR-033）', async () => {
    const { id, red, black } = await startOnline();
    const r = await red.post(`/api/rooms/${id}/leave`);
    expect(r.status).toBe(200);
    expect(r.body.settlement.entries.find((e: any) => e.userId === red.id)).toMatchObject({ before: 1000, after: 990 });
    expect((await me(black)).xiangqiScore).toBe(1010);
    const s = await state(black, id);
    expect(s.players).toHaveLength(1);
    // 留下的赢家仍能看到本局结果和“结算前 → 结算后”
    expect(s.phase).toBe('ended');
    expect(s.game.result).toMatchObject({ winner: 'black', reason: 'leave' });
    expect(s.game.result.settlement).toMatchObject({ rated: true, applied: true, pending: false });
    expect(s.game.result.settlement.entries.find((e: any) => e.userId === black.id)).toMatchObject({ before: 1000, after: 1010, delta: 10 });
    // 房间对大厅仍可加入；新对手加入后上一局结果不再显示，双方重新准备
    const c = await registered(env.base);
    expect((await c.post(`/api/rooms/${id}/join`)).status).toBe(200);
    const s2 = await state(black, id);
    expect(s2.phase).toBe('ready');
    expect(s2.game).toBeNull();
  });
});

describe('超时（AC13、FR-035）', () => {
  it('轮到的一方限时用完判负并结算', async () => {
    const { id, red, black } = await startOnline();
    const s0 = await state(red, id);
    expect(s0.game.turnDeadline - Date.now()).toBeGreaterThan(55_000);
    expect((await red.get('/api/me')).body.activeRoom).toMatchObject({ roomId: id, inGame: true, myTurnDeadline: s0.game.turnDeadline });
    expect((await black.get('/api/me')).body.activeRoom.myTurnDeadline).toBeNull();
    await red.hook('POST', `/api/test/rooms/${id}/deadline`, { msFromNow: 100 });
    const s = await waitFor(async () => {
      const x = await state(black, id);
      return x.game.result?.settlement.applied ? x : null;
    });
    expect(s.game.result).toMatchObject({ winner: 'black', reason: 'timeout' });
    expect((await me(red)).xiangqiScore).toBe(990);
  });
});

describe('人机对局（AC8、AC9、FR-021、FR-053）', () => {
  it('玩家执红先走，电脑自动应着；电脑不计时', async () => {
    const a = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'ai' })).body.room.id;
    const s = await state(a, id);
    expect(s.players.find((p: any) => p.isAi)).toMatchObject({ username: '电脑', side: 'black', isAi: true });
    const [from, tos] = Object.entries(s.game.legalMoves)[0] as [string, string[]];
    await move(a, id, from, tos[0]);
    const after = await waitFor(async () => {
      const x = await state(a, id);
      return x.game.moveNo === 2 ? x : null;
    }, 3000);
    expect(after.game.moves[1].side).toBe('black');
    expect(after.game.turn).toBe('red');
    expect(after.game.turnDeadline).not.toBeNull();
    expect((await a.post(`/api/rooms/${id}/xiangqi/draw-offer`)).body.error.code).toBe('NOT_AVAILABLE_IN_AI');
  });

  it('玩家将死电脑：你赢了，积分不变；电脑一步杀：玩家输，积分不变；可直接再来一局', async () => {
    const a = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'ai' })).body.room.id;
    await setPos(a, id, [...K, { sq: 'a0', side: 'red', type: 'chariot' }, { sq: 'b8', side: 'red', type: 'chariot' }, { sq: 'i3', side: 'black', type: 'pawn' }]);
    await move(a, id, 'a0', 'a9');
    let s = await state(a, id);
    expect(s.game.result).toMatchObject({ winner: 'red', reason: 'checkmate', settlement: { rated: false } });
    expect(s.game.result.settlement).toMatchObject({ applied: true, pending: false, attempts: 0 });
    expect(s.game.result.settlement.entries).toEqual([{ userId: a.id, username: a.name, before: 1000, after: 1000, delta: 0 }]);
    expect((await a.post(`/api/rooms/${id}/xiangqi/rematch`)).status).toBe(200);
    s = await state(a, id);
    expect(s.phase).toBe('playing');
    expect(s.game.gameNo).toBe(2);
    // 电脑有一步杀：玩家走一步闲着后电脑将死玩家
    await setPos(a, id, [{ sq: 'd0', side: 'red', type: 'king' }, { sq: 'e9', side: 'black', type: 'king' },
      { sq: 'i8', side: 'black', type: 'chariot' }, { sq: 'h1', side: 'black', type: 'chariot' }, { sq: 'a5', side: 'red', type: 'pawn' }]);
    await move(a, id, 'a5', 'a6');
    s = await waitFor(async () => {
      const x = await state(a, id);
      return x.game.result ? x : null;
    }, 5000);
    expect(s.game.result).toMatchObject({ winner: 'black', reason: 'checkmate' });
    expect((await me(a)).xiangqiScore).toBe(1000);
  });
});
