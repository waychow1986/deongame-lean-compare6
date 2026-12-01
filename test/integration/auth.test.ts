import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, registered, startEnv, uname, type TestEnv } from './helpers.js';

let env: TestEnv;
beforeAll(async () => {
  env = await startEnv();
});
afterAll(async () => {
  await env?.close();
});

describe('账号（AC1、AC15、FR-001～FR-005）', () => {
  it('注册即登录，新账号积分 1000、筹码 0，Cookie 为 HttpOnly', async () => {
    const c = new Client(env.base);
    const name = uname();
    const r = await c.post('/api/auth/register', { username: name, password: 'secret123', confirmPassword: 'secret123' });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ username: name, xiangqiScore: 1000, pokerChips: 0 });
    const setCookie = r.headers.getSetCookie()[0];
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    const me = await c.get('/api/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ username: name, xiangqiScore: 1000, pokerChips: 0 });
    expect(me.body.activeRoom).toBeNull();
    expect(typeof me.body.serverNow).toBe('number');
  });

  it('重复用户名被拒，格式错误逐项列出', async () => {
    const a = await registered(env.base);
    const c = new Client(env.base);
    const dup = await c.post('/api/auth/register', { username: a.name, password: 'secret123', confirmPassword: 'secret123' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('USERNAME_TAKEN');
    expect(dup.body.error.fields.username).toBe('USERNAME_TAKEN');
    const bad = await c.post('/api/auth/register', { username: 'a!', password: '123', confirmPassword: '456' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_FAILED');
    expect(bad.body.error.fields).toEqual({ username: 'USERNAME_FORMAT', password: 'PASSWORD_FORMAT', confirmPassword: 'PASSWORD_MISMATCH' });
    expect(c.cookie).toBe('');
  });

  it('正确密码登录成功；错误密码与不存在的用户名同样被拒', async () => {
    const a = await registered(env.base);
    const c = new Client(env.base);
    const wrong = await c.post('/api/auth/login', { username: a.name, password: 'wrongpass' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrong.body.error.message).toBe('用户名或密码错误，请重新输入。');
    const nouser = await c.post('/api/auth/login', { username: 'nobody_' + a.name.slice(2, 8), password: 'wrongpass' });
    expect(nouser.status).toBe(401);
    expect(nouser.body.error.message).toBe(wrong.body.error.message);
    expect((await c.get('/api/me')).status).toBe(401);
    const ok = await c.post('/api/auth/login', { username: a.name, password: 'secret123' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.username).toBe(a.name);
    expect(ok.body.activeRoom).toBeNull();
    expect((await c.get('/api/me')).status).toBe(200);
  });

  it('退出后会话失效；再登录积分与筹码不变', async () => {
    const a = await registered(env.base);
    expect((await a.post('/api/auth/logout')).status).toBe(204);
    expect(a.cookie).toBe('');
    expect((await a.get('/api/me')).status).toBe(401);
    const r = await a.post('/api/auth/login', { username: a.name, password: 'secret123' });
    expect(r.body.user).toMatchObject({ xiangqiScore: 1000, pokerChips: 0 });
  });

  it('同一账号在别处登录后，旧会话返回 SESSION_REPLACED（A-02）', async () => {
    const a = await registered(env.base);
    const b = new Client(env.base);
    expect((await b.post('/api/auth/login', { username: a.name, password: 'secret123' })).status).toBe(200);
    const old = await a.get('/api/me');
    expect(old.status).toBe(401);
    expect(old.body.error.code).toBe('SESSION_REPLACED');
    expect((await b.get('/api/me')).status).toBe(200);
  });

  it('未登录访问大厅、房间页面被带到登录页；登录与注册页不要求登录', async () => {
    const c = new Client(env.base);
    for (const p of ['/lobby', '/xiangqi?room=1234', '/poker?room=1234', '/']) {
      const r = await c.get(p);
      expect(r.status, p).toBe(302);
      expect(r.headers.get('location')).toBe('/login');
    }
    expect((await c.get('/login')).status).toBe(200);
    expect((await c.get('/register')).status).toBe(200);
    const a = await registered(env.base);
    expect((await a.get('/lobby')).status).toBe(200);
    const root = await a.get('/');
    expect(root.headers.get('location')).toBe('/lobby');
  });

  it('改变状态的请求必须是 JSON，Origin 必须同源', async () => {
    const r1 = await fetch(env.base + '/api/auth/login', { method: 'POST', body: 'username=a', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(r1.status).toBe(415);
    const r2 = await fetch(env.base + '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'abc', password: 'abcdef' }),
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    });
    expect(r2.status).toBe(403);
    expect(((await r2.json()) as any).error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('健康检查', async () => {
    const r = await fetch(env.base + '/healthz');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: 'ok' });
  });
});
