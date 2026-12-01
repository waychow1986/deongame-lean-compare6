import { expect, test } from '@playwright/test';
import { PASSWORD, cleanup, newPlayer, startXiangqi, state, type Player } from './support/api.js';

// AC14、FR-050、FR-051：掉线后对手看到“掉线中”；重新登录直接回到原对局，局面一致可继续
test('关闭页面后对手看到掉线中；重新登录提示进行中的对局并直接回到棋盘继续走', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined, b2: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const { id, red } = await startXiangqi(a, b);
    // 先走一步，形成局面
    const s0 = await state(red.api, id);
    const [from, tos] = Object.entries(s0.game.legalMoves)[0] as [string, string[]];
    await red.api.post(`/api/rooms/${id}/xiangqi/move`, { data: { from, to: tos[0], moveNo: 0 } });
    await a.page.goto(`/xiangqi?room=${id}`);
    await b.page.goto(`/xiangqi?room=${id}`);
    await expect(a.page.locator('#moves')).toContainText('1. 红：');
    await b.ctx.close();
    await expect(a.page.getByTestId('player-opponent')).toContainText('掉线中', { timeout: 30000 });
    await expect(a.page.locator('#banner')).toContainText('掉线了');
    // B 在新的浏览器中重新登录
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    b2 = { name: b.name, ctx, page, api: ctx.request };
    await page.goto('/login');
    await page.getByLabel('用户名').fill(b.name);
    await page.getByLabel('密码').fill(PASSWORD);
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByRole('alert')).toContainText(`你有一局进行中的对局（中国象棋 · 房间 ${id}）`);
    await page.waitForURL(`**/xiangqi?room=${id}`);
    await expect(page.locator('#moves')).toContainText('1. 红：');
    await expect(page.locator('#banner')).toContainText('已重新连接，回到对局');
    await expect(a.page.getByTestId('player-opponent')).not.toContainText('掉线中', { timeout: 15000 });
    // 轮到黑方（B 或 A）继续走一步
    const s1 = await state(ctx.request, id);
    const blackApi = s1.mySide === 'black' ? ctx.request : a.api;
    const sb = await state(blackApi, id);
    const [f2, t2] = Object.entries(sb.game.legalMoves)[0] as [string, string[]];
    const r = await blackApi.post(`/api/rooms/${id}/xiangqi/move`, { data: { from: f2, to: t2[0], moveNo: 1 } });
    expect(r.status()).toBe(200);
    await expect(page.locator('#moves')).toContainText('2. 黑：');
  } finally {
    await cleanup(a, b2);
  }
});
