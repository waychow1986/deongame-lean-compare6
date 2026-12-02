import { randomBytes } from 'node:crypto';
import type { APIRequestContext, Browser, BrowserContext, Page } from '@playwright/test';

export const HOOKS_KEY = process.env.AIDH_SECRET_TEST_HOOKS_KEY || '';
export const hasHooks = HOOKS_KEY.length > 0;
export const PASSWORD = 'e2e-pass-123';

export function uname(): string {
  return 't_' + randomBytes(6).toString('base64url').replace(/[^a-z0-9]/gi, '').toLowerCase().padEnd(8, 'x').slice(0, 8);
}

export interface Player {
  name: string;
  ctx: BrowserContext;
  page: Page;
  api: APIRequestContext;
}

/** 新建一个浏览器上下文并经公开注册接口注册账号（注册即登录） */
export async function newPlayer(browser: Browser, opts: { viewport?: { width: number; height: number } } = {}): Promise<Player> {
  const ctx = await browser.newContext(opts.viewport ? { viewport: opts.viewport } : {});
  const page = await ctx.newPage();
  const name = uname();
  const r = await ctx.request.post('/api/auth/register', { data: { username: name, password: PASSWORD, confirmPassword: PASSWORD } });
  if (r.status() !== 201) throw new Error(`注册失败 ${r.status()} ${await r.text()}`);
  return { name, ctx, page, api: ctx.request };
}

export async function hook(api: APIRequestContext, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, data?: unknown) {
  // 改变状态的请求必须带 Content-Type: application/json（docs/api.md §4.1，否则 415）：没有请求体时发送 {}
  const body = data === undefined && method !== 'GET' ? {} : data;
  const r = await api.fetch(path, { method, data: body, headers: { 'X-Test-Hooks-Key': HOOKS_KEY } });
  if (!r.ok()) throw new Error(`造数入口 ${method} ${path} 失败：${r.status()} ${await r.text()}`);
  return r.status() === 204 ? null : r.json();
}

export async function state(api: APIRequestContext, roomId: string) {
  const r = await api.get(`/api/rooms/${roomId}/state`);
  return (await r.json()).room;
}

export async function me(api: APIRequestContext) {
  return (await (await api.get('/api/me')).json()).user;
}

/** 清理：离开房间，并用造数入口删除自建的 t_ 账号（没有造数口令时只离开房间） */
export async function cleanup(...players: (Player | undefined)[]) {
  for (const p of players) {
    if (!p) continue;
    try {
      const m = await (await p.api.get('/api/me')).json();
      if (m.activeRoom) await p.api.post(`/api/rooms/${m.activeRoom.roomId}/leave`, { data: {} });
      if (hasHooks) await hook(p.api, 'DELETE', `/api/test/users/${p.name}`);
    } catch {
      // 清理失败不影响用例结论
    }
    await p.ctx.close().catch(() => undefined);
  }
}

export async function createRoom(p: Player, body: Record<string, unknown>): Promise<string> {
  const r = await p.api.post('/api/rooms', { data: body });
  if (r.status() !== 201) throw new Error('开房间失败 ' + (await r.text()));
  return (await r.json()).room.id;
}

/** 联机象棋：A 开房、B 加入、双方准备；返回红方与黑方 */
export async function startXiangqi(a: Player, b: Player) {
  const id = await createRoom(a, { game: 'xiangqi', mode: 'online' });
  await b.api.post(`/api/rooms/${id}/join`, { data: {} });
  await a.api.post(`/api/rooms/${id}/xiangqi/ready`, { data: { ready: true } });
  await b.api.post(`/api/rooms/${id}/xiangqi/ready`, { data: { ready: true } });
  const s = await state(a.api, id);
  const red = s.mySide === 'red' ? a : b;
  return { id, red, black: red === a ? b : a };
}

export const KINGS = [
  { sq: 'e0', side: 'red', type: 'king', hidden: false },
  { sq: 'f9', side: 'black', type: 'king', hidden: false },
];

/** 德扑：房主加入电脑玩家（seat 省略时取座位号最小的空位） */
export async function addBot(p: Player, roomId: string, seat?: number) {
  const r = await p.api.post(`/api/rooms/${roomId}/poker/bots`, { data: seat === undefined ? {} : { seat } });
  if (r.status() !== 201) throw new Error('加入电脑玩家失败 ' + r.status() + ' ' + (await r.text()));
  return r.json();
}

/** 德扑：房主移除电脑玩家 */
export async function removeBot(p: Player, roomId: string, seat: number) {
  const r = await p.api.post(`/api/rooms/${roomId}/poker/bots/remove`, { data: { seat } });
  if (r.status() !== 200) throw new Error('移除电脑玩家失败 ' + r.status() + ' ' + (await r.text()));
  return r.json();
}

/** 德扑：只在测试环境开放的“结算确认丢失”故障注入（计划 R11） */
export async function settlementFault(api: APIRequestContext, roomId: string, ackLoss: number) {
  return hook(api, 'POST', `/api/test/poker/${roomId}/settlement-fault`, { ackLoss });
}

/** 轮询直到 fn 返回真值 */
export async function until<T>(fn: () => Promise<T | null | undefined | false>, ms = 15_000, step = 100): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('等待超时');
    await new Promise((r) => setTimeout(r, step));
  }
}

/** 象棋：只在测试环境开放的结算故障注入（编码计划 K9）。outage 模拟数据库不可用，ackLoss 模拟确认丢失 */
export async function xiangqiSettlementFault(api: APIRequestContext, roomId: string, body: { outage: boolean } | { ackLoss: number }) {
  return hook(api, 'POST', `/api/test/xiangqi/${roomId}/settlement-fault`, body);
}

/** 设定象棋积分（造数入口） */
export async function setScore(api: APIRequestContext, username: string, xiangqiScore: number) {
  return hook(api, 'PUT', `/api/test/users/${username}/balances`, { xiangqiScore });
}

/** 读取象棋积分排行榜（公开接口） */
export async function leaderboard(api: APIRequestContext) {
  const r = await api.get('/api/leaderboard/xiangqi');
  if (r.status() !== 200) throw new Error('读取排行榜失败 ' + r.status());
  return r.json();
}

/** 布置红方一步杀（a0 车走到 a9 将死） */
export const MATE_IN_ONE = [
  ...KINGS,
  { sq: 'a0', side: 'red', type: 'chariot', hidden: false },
  { sq: 'b8', side: 'red', type: 'chariot', hidden: false },
  { sq: 'i3', side: 'black', type: 'pawn', hidden: false },
];
