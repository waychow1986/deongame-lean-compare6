import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registered, startEnv, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => {
  env = await startEnv();
});
afterAll(async () => {
  await env?.close();
});

describe('大厅与房间（AC2、AC18、FR-010～FR-015、A-01）', () => {
  it('A 开联机象棋房间，B 在列表中看到并加入，双方看到对方用户名与积分', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    const c = await a.post('/api/rooms', { game: 'xiangqi', mode: 'online', name: '  我的房间 ' });
    expect(c.status).toBe(201);
    const id = c.body.room.id;
    expect(c.body.room).toEqual({ id, game: 'xiangqi', mode: 'online' });
    expect(id).toMatch(/^\d{4}$/);
    const list = await b.get('/api/rooms?game=xiangqi');
    const mine = list.body.rooms.find((r: any) => r.id === id);
    expect(mine).toMatchObject({ name: '我的房间', owner: { username: a.name, xiangqiScore: 1000 }, players: 1, capacity: 2, status: 'waiting', joinable: true });
    expect(list.body.pageSize).toBe(12);
    const j = await b.post(`/api/rooms/${id}/join`);
    expect(j.status).toBe(200);
    const sa = await a.get(`/api/rooms/${id}/state`);
    const sb = await b.get(`/api/rooms/${id}/state`);
    for (const s of [sa, sb]) {
      expect(s.body.room.phase).toBe('ready');
      const names = s.body.room.players.map((p: any) => [p.username, p.xiangqiScore]);
      expect(names).toEqual([[a.name, 1000], [b.name, 1000]]);
    }
    const after = await b.get('/api/rooms?game=xiangqi');
    expect(after.body.rooms.find((r: any) => r.id === id)).toMatchObject({ status: 'playing', joinable: false, players: 2 });
    // 已满：第三人被拒
    const d = await registered(env.base);
    const full = await d.post(`/api/rooms/${id}/join`);
    expect(full.status).toBe(409);
    expect(full.body.error).toMatchObject({ code: 'ROOM_NOT_JOINABLE', reason: 'PLAYING' });
    // 一人一房
    const again = await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_IN_ROOM');
    expect(again.body.error.details).toEqual({ roomId: id, game: 'xiangqi' });
    // /api/me 给出所在房间
    const me = await a.get('/api/me');
    expect(me.body.activeRoom).toMatchObject({ roomId: id, game: 'xiangqi', mode: 'online', inGame: false });
  });

  it('默认房间名、房间名过长被拒；筛选与搜索', async () => {
    const a = await registered(env.base);
    const long = await a.post('/api/rooms', { game: 'xiangqi', mode: 'online', name: '房'.repeat(21) });
    expect(long.status).toBe(400);
    expect(long.body.error.fields).toEqual({ name: 'ROOM_NAME_TOO_LONG' });
    const c = await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' });
    const id = c.body.room.id;
    const b = await registered(env.base);
    const l = await b.get(`/api/rooms?game=xiangqi&q=${encodeURIComponent(a.name)}`);
    expect(l.body.rooms.map((r: any) => r.id)).toEqual([id]);
    expect(l.body.rooms[0].name).toBe(`${a.name} 的房间`);
    const byId = await b.get(`/api/rooms?game=xiangqi&q=${id}`);
    expect(byId.body.rooms.map((r: any) => r.id)).toContain(id);
    const joinable = await b.get('/api/rooms?game=xiangqi&filter=joinable');
    expect(joinable.body.rooms.every((r: any) => r.joinable)).toBe(true);
    const busy = await b.get('/api/rooms?game=xiangqi&filter=busy');
    expect(busy.body.rooms.every((r: any) => !r.joinable)).toBe(true);
    expect((await b.get('/api/rooms?game=chess')).status).toBe(400);
  });

  it('房主离开后剩下的玩家成为房主；最后一人离开后房间关闭并从列表消失', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
    await b.post(`/api/rooms/${id}/join`);
    const left = await a.post(`/api/rooms/${id}/leave`);
    expect(left.body).toEqual({ left: true, settlement: null });
    const s = await b.get(`/api/rooms/${id}/state`);
    expect(s.body.room.players).toHaveLength(1);
    expect(s.body.room.players[0]).toMatchObject({ username: b.name, isOwner: true });
    expect(s.body.room.phase).toBe('waiting');
    const l = await a.get('/api/rooms?game=xiangqi');
    expect(l.body.rooms.find((r: any) => r.id === id).owner.username).toBe(b.name);
    expect((await a.get(`/api/rooms/${id}/state`)).status).toBe(403);
    await b.post(`/api/rooms/${id}/leave`);
    const l2 = await a.get('/api/rooms?game=xiangqi');
    expect(l2.body.rooms.find((r: any) => r.id === id)).toBeUndefined();
    expect((await b.get(`/api/rooms/${id}/state`)).status).toBe(404);
    expect((await b.post(`/api/rooms/${id}/join`)).status).toBe(404);
  });

  it('人机对局不出现在列表中，开房后立即开局', async () => {
    const a = await registered(env.base);
    const c = await a.post('/api/rooms', { game: 'xiangqi', mode: 'ai' });
    expect(c.status).toBe(201);
    const id = c.body.room.id;
    const l = await a.get('/api/rooms?game=xiangqi');
    expect(l.body.rooms.find((r: any) => r.id === id)).toBeUndefined();
    const s = await a.get(`/api/rooms/${id}/state`);
    expect(s.body.room.phase).toBe('playing');
    expect(s.body.room.mySide).toBe('red');
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('长轮询：版本变化时立即返回', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
    const v = (await a.get(`/api/rooms/${id}/state`)).body.version;
    const t = Date.now();
    const pending = a.get(`/api/rooms/${id}/state?after=${v}`);
    await new Promise((r) => setTimeout(r, 200));
    await b.post(`/api/rooms/${id}/join`);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(res.body.version).toBeGreaterThan(v);
    expect(res.body.room.players).toHaveLength(2);
    expect(Date.now() - t).toBeLessThan(3000);
  });

  it('不在房间的人取状态被拒；未登录被拒', async () => {
    const a = await registered(env.base);
    const b = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
    expect((await b.get(`/api/rooms/${id}/state`)).body.error.code).toBe('NOT_IN_ROOM');
    expect((await b.post(`/api/rooms/${id}/leave`)).status).toBe(403);
    const anon = await fetch(`${env.base}/api/rooms/${id}/state`);
    expect(anon.status).toBe(401);
  });
});
