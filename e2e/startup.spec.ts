import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';

// IR-363 / AC5（部署环境）：服务启动时连上 PostgreSQL、完成迁移并开始监听。
// 不需要测试身份，不造数据、不留数据。

test('健康检查：GET /healthz 返回 200 {"status":"ok"}', async ({ request }) => {
  const r = await request.get('/healthz');
  expect(r.status()).toBe(200);
  expect(await r.json()).toEqual({ status: 'ok' });
});

test('启动迁移已建好用户表：不存在的用户登录得到 401 INVALID_CREDENTIALS（而不是 500）', async ({ request }) => {
  const username = 'nx_' + randomBytes(5).toString('hex');
  const r = await request.post('/api/auth/login', { data: { username, password: 'not-a-real-pw-' + randomBytes(4).toString('hex') } });
  expect(r.status()).toBe(401);
  const body = await r.json();
  expect(body.error.code).toBe('INVALID_CREDENTIALS');
  expect(body.error.message).toBe('用户名或密码错误，请重新输入。');
});
