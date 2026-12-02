// 联机象棋积分结算：每局都计入、只计一次（AC6～AC9、FR-016～FR-026；编码计划 §8.1）
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { faultyPool, registered, startEnv, waitFor, type Client, type FaultyPool, type TestEnv } from './helpers.js';

let env: TestEnv;
let fp: FaultyPool;
beforeAll(async () => {
  env = await startEnv({}, (p) => (fp = faultyPool(p)));
});
afterAll(async () => {
  fp?.xiangqiOutage(false);
  await env?.close();
});

type P = Client & { name: string; id: number };

async function startOnline(): Promise<{ id: string; red: P; black: P }> {
  const a = await registered(env.base);
  const b = await registered(env.base);
  const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
  await b.post(`/api/rooms/${id}/join`);
  await a.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
  await b.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
  const s = await a.get(`/api/rooms/${id}/state`);
  const red = s.body.room.mySide === 'red' ? a : b;
  const black = red === a ? b : a;
  return { id, red, black };
}

/** 布置红方一步杀（a0→a9 将死） */
const MATE = [
  { sq: 'e0', side: 'red', type: 'king' },
  { sq: 'f9', side: 'black', type: 'king' },
  { sq: 'a0', side: 'red', type: 'chariot' },
  { sq: 'b8', side: 'red', type: 'chariot' },
  { sq: 'i3', side: 'black', type: 'pawn' },
];
async function mateNow(red: Client, id: string) {
  const r = await red.hook('POST', `/api/test/xiangqi/${id}/position`, { pieces: MATE, turn: 'red' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const g = (await red.get(`/api/rooms/${id}/state`)).body.room.game;
  return red.post(`/api/rooms/${id}/xiangqi/move`, { from: 'a0', to: 'a9', moveNo: g.moveNo });
}
const score = async (c: Client) => (await c.get('/api/me')).body.user.xiangqiScore as number;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('复现测试（FR-026）', () => {
  it('① 数据库不可用约 2 秒后恢复：服务未重启，这一局积分照常计入双方', async () => {
    const { id, red, black } = await startOnline();
    fp.xiangqiOutage(true);
    try {
      expect((await mateNow(red, id)).status).toBe(200);
      await sleep(2000);
    } finally {
      fp.xiangqiOutage(false);
    }
    await waitFor(async () => (await score(red)) === 1010 && (await score(black)) === 990, 10_000, 100).catch(() => undefined);
    expect([await score(red), await score(black)]).toEqual([1010, 990]);
  });

  it('② 提交成功但确认丢失一次：积分只计一次（1010 / 990，不是 1020 / 980）', async () => {
    const { id, red, black } = await startOnline();
    fp.failXiangqiCommitAfterSuccess(1);
    expect((await mateNow(red, id)).status).toBe(200);
    // 等重试结束（旧代码 200 毫秒后重试；新代码按退避重试）
    await waitFor(async () => (await red.get(`/api/rooms/${id}/state`)).body.room.game.result.settlement.applied, 10_000, 100);
    await sleep(1000);
    expect([await score(red), await score(black)]).toEqual([1010, 990]);
  });
});

describe('结算幂等（AC7、FR-018）', () => {
  it('③ 同一 gameId 调用两次：第二次返回相同前后值、积分不变；并发两次只变化一次；0 分输家记 delta=0', async () => {
    const { settleXiangqiGame } = await import('../../src/db/users.js');
    const { randomUUID } = await import('node:crypto');
    const w = await registered(env.base);
    const l = await registered(env.base);
    const input = { gameId: randomUUID(), roomId: '1234', gameNo: 1, winnerId: w.id, loserId: l.id };
    const first = await settleXiangqiGame(env.pool, input);
    expect(first.map((e) => [e.userId, e.before, e.after, e.delta])).toEqual([[w.id, 1000, 1010, 10], [l.id, 1000, 990, -10]]);
    const again = await settleXiangqiGame(env.pool, input);
    expect(again).toEqual(first);
    expect([await score(w), await score(l)]).toEqual([1010, 990]);
    const rows = await env.pool.query('SELECT user_id FROM xiangqi_game_settlements WHERE game_id = $1', [input.gameId]);
    expect(rows.rowCount).toBe(2);

    const input2 = { ...input, gameId: randomUUID(), gameNo: 2 };
    const [x, y] = await Promise.all([settleXiangqiGame(env.pool, input2), settleXiangqiGame(env.pool, input2)]);
    expect(x).toEqual(y);
    expect([await score(w), await score(l)]).toEqual([1020, 980]);

    await w.hook('PUT', `/api/test/users/${l.name}/balances`, { xiangqiScore: 0 });
    const input3 = { ...input, gameId: randomUUID(), gameNo: 3 };
    const z = await settleXiangqiGame(env.pool, input3);
    expect(z[1]).toMatchObject({ userId: l.id, before: 0, after: 0, delta: 0 });
    const r3 = await env.pool.query('SELECT delta, score_before, score_after FROM xiangqi_game_settlements WHERE game_id = $1 AND user_id = $2', [input3.gameId, l.id]);
    expect(r3.rows[0]).toEqual({ delta: 0, score_before: 0, score_after: 0 });
  });
});

describe('持续重试（AC6、FR-017、FR-019、FR-022、FR-023）', () => {
  it('④ 真实数据库报错（结算表被改名）：结算中、积分不变；表恢复后自动计入，结果框数值与 /api/me 一致', async () => {
    const { id, red, black } = await startOnline();
    await env.pool.query('ALTER TABLE xiangqi_game_settlements RENAME TO xiangqi_game_settlements_off');
    let restored = false;
    try {
      expect((await mateNow(red, id)).status).toBe(200);
      const s = await waitFor(async () => {
        const x = (await red.get(`/api/rooms/${id}/state`)).body.room;
        return x.game.result.settlement.attempts >= 2 ? x : null;
      }, 5000, 50);
      expect(s.game.result.settlement).toMatchObject({ rated: true, applied: false, pending: true });
      expect([await score(red), await score(black)]).toEqual([1000, 1000]);
      // FR-022：结算中排行榜显示结算前的积分
      expect((await red.get('/api/leaderboard/xiangqi')).body.me.xiangqiScore).toBe(1000);
      await env.pool.query('ALTER TABLE xiangqi_game_settlements_off RENAME TO xiangqi_game_settlements');
      restored = true;
    } finally {
      if (!restored) await env.pool.query('ALTER TABLE xiangqi_game_settlements_off RENAME TO xiangqi_game_settlements').catch(() => undefined);
    }
    const s = await waitFor(async () => {
      const x = (await black.get(`/api/rooms/${id}/state`)).body.room;
      return x.game.result.settlement.applied ? x : null;
    }, 10_000, 100);
    expect(s.game.result.settlement.pending).toBe(false);
    expect([await score(red), await score(black)]).toEqual([1010, 990]);
    expect((await red.get('/api/leaderboard/xiangqi')).body.me.xiangqiScore).toBe(1010);
    expect((await black.get('/api/leaderboard/xiangqi')).body.me.xiangqiScore).toBe(990);
    for (const c of [red, black]) {
      const e = s.game.result.settlement.entries.find((x: any) => x.userId === c.id);
      expect(e.after).toBe(await score(c));
    }
  });

  it('⑤ 结算中再来一局：第 2 局照常开始与结束；恢复后两局都计入、各一次', async () => {
    const { id, red, black } = await startOnline();
    fp.xiangqiOutage(true);
    let g1 = '';
    let g2 = '';
    try {
      await mateNow(red, id);
      g1 = (await red.get(`/api/rooms/${id}/state`)).body.room.game.gameId;
      await red.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
      await black.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
      const s = (await red.get(`/api/rooms/${id}/state`)).body.room;
      expect(s.phase).toBe('playing');
      g2 = s.game.gameId;
      expect(g2).not.toBe(g1);
      await black.post(`/api/rooms/${id}/xiangqi/resign`);
      expect((await red.get(`/api/rooms/${id}/state`)).body.room.game.result.settlement.pending).toBe(true);
    } finally {
      fp.xiangqiOutage(false);
    }
    await waitFor(async () => (await score(red)) === 1020 && (await score(black)) === 980, 10_000, 100).catch(() => undefined);
    expect([await score(red), await score(black)]).toEqual([1020, 980]);
    const rows = await env.pool.query('SELECT game_id, count(*)::int AS n FROM xiangqi_game_settlements WHERE game_id = ANY($1::uuid[]) GROUP BY game_id', [[g1, g2]]);
    expect(rows.rows.map((r) => r.n)).toEqual([2, 2]);
  });

  it('⑥ 结算中双方离开、房间关闭：恢复后照样计入', async () => {
    const { id, red, black } = await startOnline();
    fp.xiangqiOutage(true);
    try {
      await mateNow(red, id);
      const lv = await red.post(`/api/rooms/${id}/leave`);
      expect(lv.status).toBe(200);
      await black.post(`/api/rooms/${id}/leave`);
      expect(env.app.ctx.rooms.rooms.has(id)).toBe(false);
      expect(env.app.ctx.rooms.settler.pendingCount(id)).toBe(1);
      await sleep(500);
    } finally {
      fp.xiangqiOutage(false);
    }
    await waitFor(async () => env.app.ctx.rooms.settler.pendingCount(id) === 0, 10_000, 100);
    expect([await score(red), await score(black)]).toEqual([1010, 990]);
  });
});

describe('退出时仍未计入（AC9、FR-024）', () => {
  it('⑦ 故障期间分出胜负后服务退出：恰好 1 条 xiangqi_settlement_lost，标明哪一局且不含机密与客户内容；之后不再计入', async () => {
    const { createLogger, setLogger } = await import('../../src/log.js');
    let fp2!: FaultyPool;
    const e2 = await startEnv({}, (p) => (fp2 = faultyPool(p)));
    const lines: string[] = [];
    setLogger(createLogger((l) => lines.push(l)));
    try {
      const a = await registered(e2.base);
      const b = await registered(e2.base);
      const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
      await b.post(`/api/rooms/${id}/join`);
      await a.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
      await b.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
      const s0 = (await a.get(`/api/rooms/${id}/state`)).body.room;
      const red = s0.mySide === 'red' ? a : b;
      const black = red === a ? b : a;
      fp2.xiangqiOutage(true);
      await mateNow(red, id);
      const gameId = (await red.get(`/api/rooms/${id}/state`)).body.room.game.gameId;
      await e2.app.close();
      const lost = lines.map((l) => JSON.parse(l)).filter((x) => x.event === 'xiangqi_settlement_lost');
      expect(lost).toHaveLength(1);
      expect(lost[0]).toMatchObject({ level: 'error', roomId: id, gameId, winnerId: red.id, loserId: black.id, reason: 'shutdown' });
      const raw = lines.find((l) => l.includes('xiangqi_settlement_lost'))!;
      const secrets = [red.name, black.name, 'secret123', 'dg_session', red.cookie, process.env.AIDH_DEP_POSTGRES_PASSWORD, process.env.AIDH_DEP_POSTGRES_ENDPOINT, process.env.AIDH_DEP_POSTGRES_ADDRESS];
      for (const x of secrets) if (x) expect(raw.includes(x)).toBe(false);
      fp2.xiangqiOutage(false);
      await sleep(6000);
      const r = await e2.pool.query('SELECT id, xiangqi_score FROM users WHERE id = ANY($1::bigint[]) ORDER BY id', [[red.id, black.id]]);
      expect(r.rows.map((x) => Number(x.xiangqi_score))).toEqual([1000, 1000]);
    } finally {
      setLogger(createLogger(() => undefined));
      await e2.close();
    }
  }, 30_000);
});

describe('造数入口 settlement-fault（K9、编码计划 §7.2）', () => {
  it('⑧ ackLoss: 2：尝试 3 次，积分只变化一次', async () => {
    const { id, red, black } = await startOnline();
    const r = await red.hook('POST', `/api/test/xiangqi/${id}/settlement-fault`, { ackLoss: 2 });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, roomId: id, outage: false, ackLoss: 2, pending: 0 });
    await mateNow(red, id);
    const s = await waitFor(async () => {
      const x = (await red.get(`/api/rooms/${id}/state`)).body.room;
      return x.game.result.settlement.applied ? x : null;
    }, 10_000, 100);
    expect(s.game.result.settlement.attempts).toBe(3);
    await sleep(1000);
    expect([await score(red), await score(black)]).toEqual([1010, 990]);
  });

  it('outage：结算中直到解除；房间关闭后仍可查询与解除；之后计入', async () => {
    const { id, red, black } = await startOnline();
    expect((await red.hook('POST', `/api/test/xiangqi/${id}/settlement-fault`, { outage: true })).body).toMatchObject({ outage: true, pending: 0 });
    await mateNow(red, id);
    await red.post(`/api/rooms/${id}/leave`);
    await black.post(`/api/rooms/${id}/leave`);
    await sleep(700);
    const mid = await red.hook('POST', `/api/test/xiangqi/${id}/settlement-fault`, { outage: true });
    expect(mid.status).toBe(200);
    expect(mid.body).toMatchObject({ outage: true, pending: 1 });
    expect([await score(red), await score(black)]).toEqual([1000, 1000]);
    expect((await red.hook('POST', `/api/test/xiangqi/${id}/settlement-fault`, { outage: false })).body).toMatchObject({ outage: false, pending: 1 });
    // 房间已关闭：计入后该房间号没有未计入的对局，入口按契约返回 404 ROOM_NOT_FOUND
    await waitFor(async () => {
      const r = await red.hook('POST', `/api/test/xiangqi/${id}/settlement-fault`, { outage: false });
      return r.status === 404 && r.body.error.code === 'ROOM_NOT_FOUND';
    }, 10_000, 200);
    expect([await score(red), await score(black)]).toEqual([1010, 990]);
  });

  it('参数校验：无口令 404；空体、两者都给、ackLoss 为 0 或 6 时 400；德扑房间 400；房间不存在 404', async () => {
    const { id, red } = await startOnline();
    const path = `/api/test/xiangqi/${id}/settlement-fault`;
    expect((await red.post(path, { outage: true })).status).toBe(404);
    for (const body of [{}, { outage: true, ackLoss: 1 }, { ackLoss: 0 }, { ackLoss: 6 }, { ackLoss: 1.5 }, { outage: 'yes' }]) {
      const r = await red.hook('POST', path, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.body.error.code).toBe('BAD_REQUEST');
    }
    const p = await registered(env.base);
    const pid = (await p.post('/api/rooms', { game: 'poker' })).body.room.id;
    expect((await p.hook('POST', `/api/test/xiangqi/${pid}/settlement-fault`, { outage: true })).status).toBe(400);
    const nf = await red.hook('POST', `/api/test/xiangqi/0001/settlement-fault`, { outage: true });
    expect(nf.status).toBe(404);
    expect(nf.body.error.code).toBe('ROOM_NOT_FOUND');
  });

  it('新开同号房间时清除残留的故障注入', async () => {
    const { id, red } = await startOnline();
    await red.hook('POST', `/api/test/xiangqi/${id}/settlement-fault`, { outage: true });
    env.app.ctx.rooms.settler.clearFault(id);
    expect(env.app.ctx.rooms.settler.faultOf(id)).toEqual({ outage: false, ackLoss: 0 });
    await red.hook('POST', `/api/test/xiangqi/${id}/settlement-fault`, { outage: true });
    // 模拟房间号复用：注册表 create() 分配到同一个号时会先清除
    const reg = env.app.ctx.rooms as any;
    const orig = reg.newId;
    reg.newId = () => id;
    try {
      reg.rooms.delete(id);
      const c = await registered(env.base);
      const r = await c.post('/api/rooms', { game: 'xiangqi', mode: 'online' });
      expect(r.body.room.id).toBe(id);
      expect(env.app.ctx.rooms.settler.faultOf(id)).toEqual({ outage: false, ackLoss: 0 });
    } finally {
      reg.newId = orig;
    }
  });
});
