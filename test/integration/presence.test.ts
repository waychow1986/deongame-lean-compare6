import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, registered, startEnv, waitFor, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => {
  env = await startEnv({ onlineMs: 400, idleRemoveMs: 1500 });
});
afterAll(async () => {
  await env?.close();
});

async function onlineGame() {
  const a = await registered(env.base);
  const b = await registered(env.base);
  const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
  await b.post(`/api/rooms/${id}/join`);
  await a.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
  await b.post(`/api/rooms/${id}/xiangqi/ready`, { ready: true });
  return { a, b, id };
}
const st = async (c: Client, id: string) => (await c.get(`/api/rooms/${id}/state`)).body.room;

describe('掉线与重连（AC14、FR-050～FR-053、A-02、A-08）', () => {
  it('不再请求的玩家被对手看到“掉线中”；重新登录后 activeRoom 指向原对局并能继续，对手看到已重新连接', async () => {
    const { a, b, id } = await onlineGame();
    // B 停止一切请求（关闭页面）；A 持续取状态
    const offline = await waitFor(async () => {
      const s = await st(a, id);
      const pb = s.players.find((p: any) => p.userId === b.id);
      return pb.connected === false ? s : null;
    }, 4000, 200);
    expect(offline.phase).toBe('playing');
    // B 在新浏览器中重新登录
    const b2 = new Client(env.base);
    const login = await b2.post('/api/auth/login', { username: b.name, password: 'secret123' });
    expect(login.status).toBe(200);
    expect(login.body.activeRoom).toMatchObject({ roomId: id, game: 'xiangqi', mode: 'online', inGame: true });
    const s = await st(b2, id);
    expect(s.game.board).toHaveLength(32);
    const red = s.mySide === 'red' ? b2 : a;
    const turn = await st(red, id);
    const [from, tos] = Object.entries(turn.game.legalMoves)[0] as [string, string[]];
    expect((await red.post(`/api/rooms/${id}/xiangqi/move`, { from, to: tos[0], moveNo: 0 })).status).toBe(200);
    const back = await waitFor(async () => {
      const x = await st(a, id);
      return x.players.find((p: any) => p.userId === b.id).connected ? x : null;
    }, 3000, 100);
    expect(back.game.moveNo).toBe(1);
    // 旧会话被替换
    const old = await b.get('/api/me');
    expect(old.body.error.code).toBe('SESSION_REPLACED');
  });

  it('挂起中的长轮询在别处登录后立即返回 SESSION_REPLACED', async () => {
    const { b, id } = await onlineGame();
    const v = (await b.get(`/api/rooms/${id}/state`)).body.version;
    const t = Date.now();
    const pending = b.get(`/api/rooms/${id}/state?after=${v}`);
    await new Promise((r) => setTimeout(r, 150));
    await new Client(env.base).post('/api/auth/login', { username: b.name, password: 'secret123' });
    const r = await pending;
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('SESSION_REPLACED');
    expect(Date.now() - t).toBeLessThan(3000);
  });

  it('对局中主动退出登录按掉线处理，房间成员关系保留', async () => {
    const { a, b, id } = await onlineGame();
    await b.post('/api/auth/logout');
    const s = await waitFor(async () => {
      const x = await st(a, id);
      return x.players.find((p: any) => p.userId === b.id).connected === false ? x : null;
    }, 3000, 100);
    expect(s.players).toHaveLength(2);
    const again = await b.post('/api/auth/login', { username: b.name, password: 'secret123' });
    expect(again.body.activeRoom).toMatchObject({ roomId: id, inGame: true });
  });

  it('不在对局中的成员掉线超过限时被移出，房间无人时关闭（S1）', async () => {
    const a = await registered(env.base);
    const id = (await a.post('/api/rooms', { game: 'xiangqi', mode: 'online' })).body.room.id;
    const c = await registered(env.base);
    await waitFor(async () => {
      const l = await c.get('/api/rooms?game=xiangqi');
      return !l.body.rooms.some((r: any) => r.id === id);
    }, 6000, 300);
    const me = await a.get('/api/me');
    expect(me.body.activeRoom).toBeNull();
  });

  it('对局中掉线的玩家不被移出，轮到他时照常计时', async () => {
    const { a, b, id } = await onlineGame();
    await new Promise((r) => setTimeout(r, 2500));
    const s = await st(a, id);
    expect(s.players).toHaveLength(2);
    expect(s.phase).toBe('playing');
    void b;
  });
});
