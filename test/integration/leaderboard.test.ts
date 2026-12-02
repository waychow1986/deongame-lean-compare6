// 象棋积分排行榜接口（AC1～AC5、FR-001～FR-015；编码计划 §4.1、§8.1）
// 每个用例用独立的临时模式，名次布置不受其他用例影响。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, registered, startEnv, waitFor, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeEach(async () => {
  env = await startEnv({ aiDelayMs: 50 });
});
afterEach(async () => {
  await env?.close();
});

const lb = async (c: Client) => (await c.get('/api/leaderboard/xiangqi')).body;
const me = async (c: Client) => (await c.get('/api/me')).body.user;

/** 直接写入一批账号（只限集成测试的临时模式）；names 与 scores 一一对应 */
async function seed(rows: [string, number][]) {
  if (!rows.length) return;
  await env.pool.query(
    `INSERT INTO users(username, password_hash, xiangqi_score) SELECT u, 'x', s FROM unnest($1::text[], $2::int[]) AS t(u, s)`,
    [rows.map((r) => r[0]), rows.map((r) => r[1])],
  );
}

describe('权限与字段（AC1、FR-002、FR-014）', () => {
  it('未登录 401 UNAUTHENTICATED', async () => {
    const r = await new Client(env.base).get('/api/leaderboard/xiangqi');
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('所有账号参加（含新注册 1000 分）；积分等于各自 /api/me；每行只有 5 个字段；不缓存', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    await a.hook('PUT', `/api/test/users/${a.name}/balances`, { xiangqiScore: 1234 });
    const r = await a.get('/api/leaderboard/xiangqi');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('no-store');
    const body = r.body;
    expect(Object.keys(body).sort()).toEqual(['entries', 'generatedAt', 'me', 'rankLimit', 'tailTie']);
    expect(body.rankLimit).toBe(100);
    expect(typeof body.generatedAt).toBe('number');
    expect(Math.abs(body.generatedAt - Date.now())).toBeLessThan(60_000);
    expect(body.tailTie).toBeNull();
    expect(body.entries).toEqual([
      { rank: 1, username: a.name, xiangqiScore: 1234, tied: false, isMe: true },
      { rank: 2, username: b.name, xiangqiScore: 1000, tied: false, isMe: false },
    ]);
    expect(body.entries[0].xiangqiScore).toBe((await me(a)).xiangqiScore);
    expect(body.entries[1].xiangqiScore).toBe((await me(b)).xiangqiScore);
    expect(body.me).toEqual({ rank: 1, username: a.name, xiangqiScore: 1234, inList: true });
    expect((await lb(b)).me).toEqual({ rank: 2, username: b.name, xiangqiScore: 1000, inList: true });
    expect(JSON.stringify(body)).not.toMatch(/"(id|userId|createdAt|pokerChips)"/);
  });

  it('多余的查询参数被忽略', async () => {
    const a = await registered(env.base);
    const r = await a.get('/api/leaderboard/xiangqi?limit=1&x=y');
    expect(r.status).toBe(200);
    expect(r.body.entries).toHaveLength(1);
  });
});

describe('名次（AC3、FR-005、FR-006）', () => {
  it('1030、1020、1020、1010 → 名次 1、2、2、4；同分按用户名码点排序', async () => {
    await seed([['t_d', 1010], ['t_Zz', 1020], ['t_a', 1030], ['t_B', 1020]]);
    const v = await registered(env.base);
    await v.hook('PUT', `/api/test/users/${v.name}/balances`, { xiangqiScore: 5 });
    const body = await lb(v);
    expect(body.entries.map((e: any) => [e.rank, e.username, e.xiangqiScore, e.tied])).toEqual([
      [1, 't_a', 1030, false],
      [2, 't_B', 1020, true],
      [2, 't_Zz', 1020, true],
      [4, 't_d', 1010, false],
      [5, v.name, 5, false],
    ]);
  });
});

describe('上榜范围与我的名次（AC2、AC4、FR-007～FR-009）', () => {
  it('99 个不同高分 + 3 个同为 X + 1 个 X−1：102 行，最后 3 行 rank=100，X−1 不在榜内且“我的名次”为 103', async () => {
    const rows: [string, number][] = [];
    for (let i = 0; i < 99; i++) rows.push([`t_top${String(i).padStart(3, '0')}`, 5000 - i]);
    rows.push(['t_tieA', 3000], ['t_tieB', 3000], ['t_tieC', 3000]);
    await seed(rows);
    const low = await registered(env.base);
    await low.hook('PUT', `/api/test/users/${low.name}/balances`, { xiangqiScore: 2999 });
    const body = await lb(low);
    expect(body.entries).toHaveLength(102);
    expect(body.entries.slice(-3).map((e: any) => [e.rank, e.username, e.tied])).toEqual([
      [100, 't_tieA', true],
      [100, 't_tieB', true],
      [100, 't_tieC', true],
    ]);
    expect(body.entries.some((e: any) => e.username === low.name)).toBe(false);
    expect(body.tailTie).toEqual({ rank: 100, count: 3 });
    expect(body.me).toEqual({ rank: 103, username: low.name, xiangqiScore: 2999, inList: false });
    // 以榜内账号请求：me.inList=true，该行 isMe=true
    await env.pool.query(`UPDATE users SET xiangqi_score = 4950 WHERE username = $1`, [low.name]);
    const b2 = await lb(low);
    expect(b2.me).toMatchObject({ inList: true, xiangqiScore: 4950 });
    const mine = b2.entries.filter((e: any) => e.isMe);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ username: low.name, rank: b2.me.rank });
  });

  it('恰好 100 人：tailTie 为 null', async () => {
    const rows: [string, number][] = [];
    for (let i = 0; i < 99; i++) rows.push([`t_p${String(i).padStart(3, '0')}`, 3000 - i]);
    await seed(rows);
    const v = await registered(env.base);
    const body = await lb(v);
    expect(body.entries).toHaveLength(100);
    expect(body.tailTie).toBeNull();
    expect(body.me).toMatchObject({ rank: 100, inList: true });
  });

  it('1,850 人同为 1000 分（前面 99 人更高）：全部返回，tailTie.count=1850', async () => {
    const rows: [string, number][] = [];
    for (let i = 0; i < 99; i++) rows.push([`t_h${String(i).padStart(3, '0')}`, 3000 - i]);
    for (let i = 0; i < 1849; i++) rows.push([`t_s${String(i).padStart(4, '0')}`, 1000]);
    await seed(rows);
    const v = await registered(env.base); // 新账号 1000 分，第 1,850 个
    const t0 = Date.now();
    const body = await lb(v);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(body.entries).toHaveLength(99 + 1850);
    expect(body.tailTie).toEqual({ rank: 100, count: 1850 });
    expect(body.me).toMatchObject({ rank: 100, inList: true, xiangqiScore: 1000 });
  });
});

describe('积分来源（AC5、FR-012、FR-013）', () => {
  const MATE = [
    { sq: 'e0', side: 'red', type: 'king' },
    { sq: 'f9', side: 'black', type: 'king' },
    { sq: 'a0', side: 'red', type: 'chariot' },
    { sq: 'b8', side: 'red', type: 'chariot' },
    { sq: 'i3', side: 'black', type: 'pawn' },
  ];

  it('人机对局赢了：名次与积分不变；联机将死：赢家 +10、输家 −10，名次按新积分重算', async () => {
    const h = await registered(env.base);
    const w0 = await registered(env.base);
    const l0 = await registered(env.base);
    await seed([['t_mid', 1005]]);
    const before = await lb(h);
    expect(before.me).toMatchObject({ rank: 2, xiangqiScore: 1000, inList: true });
    // 人机：玩家将死电脑
    const aid = (await h.post('/api/rooms', { game: 'xiangqi', mode: 'ai' })).body.room.id;
    await h.hook('POST', `/api/test/xiangqi/${aid}/position`, { pieces: MATE, turn: 'red' });
    let g = (await h.get(`/api/rooms/${aid}/state`)).body.room.game;
    await h.post(`/api/rooms/${aid}/xiangqi/move`, { from: 'a0', to: 'a9', moveNo: g.moveNo });
    expect((await h.get(`/api/rooms/${aid}/state`)).body.room.game.result.winner).toBe('red');
    const afterAi = await lb(h);
    expect(afterAi.me).toEqual(before.me);
    await h.post(`/api/rooms/${aid}/leave`);
    // 联机：w0、l0 对局，红方将死
    const id = (await w0.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
    await l0.post(`/api/rooms/${id}/join`);
    await w0.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
    await l0.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
    const red = (await w0.get(`/api/rooms/${id}/state`)).body.room.mySide === 'red' ? w0 : l0;
    const black = red === w0 ? l0 : w0;
    await red.hook('POST', `/api/test/xiangqi/${id}/position`, { pieces: MATE, turn: 'red' });
    g = (await red.get(`/api/rooms/${id}/state`)).body.room.game;
    await red.post(`/api/rooms/${id}/xiangqi/move`, { from: 'a0', to: 'a9', moveNo: g.moveNo });
    await waitFor(async () => (await red.get(`/api/rooms/${id}/state`)).body.room.game.result.settlement.applied);
    const rb = await lb(red);
    expect(rb.entries.map((e: any) => [e.username, e.rank, e.xiangqiScore])).toEqual([
      [red.name, 1, 1010],
      ['t_mid', 2, 1005],
      [h.name, 3, 1000],
      [black.name, 4, 990],
    ]);
    expect(rb.me).toMatchObject({ rank: 1, xiangqiScore: 1010 });
    expect((await lb(black)).me).toMatchObject({ rank: 4, xiangqiScore: 990 });
  });
});
