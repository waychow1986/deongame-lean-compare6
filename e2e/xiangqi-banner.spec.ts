// AC17、FR-036、LF-006、LF-012：象棋房间页的提示横幅不遮挡房间标题和房间号，整块棋盘在一屏内；短暂提示在屏幕底部。
import { expect, test, type Page } from '@playwright/test';
import { cleanup, hasHooks, hook, newPlayer, startXiangqi, state, type Player } from './support/api.js';

/** 断言：横幅可见；标题与房间号不与横幅相交并且点得到；90 个落点都在可视区域内；页面没有滚动 */
async function checkLayout(page: Page, what: string) {
  const alert = page.locator('#banner .alert');
  await expect(alert, what).toBeVisible();
  const m = await page.evaluate(() => {
    const w = globalThis as any;
    const document = w.document;
    const box = (el: any) => {
      const b = el.getBoundingClientRect();
      return { l: b.left, t: b.top, r: b.right, b: b.bottom };
    };
    const hits = (el: any) => {
      const b = el.getBoundingClientRect();
      const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return !!e && (e === el || el.contains(e));
    };
    const ban = document.querySelector('#banner .alert')!;
    const title = document.getElementById('roomTitle')!;
    const no = document.getElementById('roomNo')!;
    const cells = [...document.querySelectorAll('#board [role=gridcell]')].map(box);
    return { ban: box(ban), title: box(title), no: box(no), titleHit: hits(title), noHit: hits(no), cells, vh: w.innerHeight, vw: w.innerWidth, sy: w.scrollY };
  });
  const cross = (a: any, b: any) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  expect(cross(m.title, m.ban), `${what}：横幅盖住了房间标题`).toBe(false);
  expect(cross(m.no, m.ban), `${what}：横幅盖住了房间号`).toBe(false);
  expect(m.titleHit, `${what}：房间标题被其他元素挡住`).toBe(true);
  expect(m.noHit, `${what}：房间号被其他元素挡住`).toBe(true);
  expect(m.no.r, `${what}：房间号超出屏幕右侧`).toBeLessThanOrEqual(m.vw);
  expect(m.cells).toHaveLength(90);
  for (const c of m.cells) {
    expect(c.t, `${what}：棋盘落点超出屏幕上方`).toBeGreaterThanOrEqual(0);
    expect(c.b, `${what}：棋盘落点超出屏幕下方（需要滚动）`).toBeLessThanOrEqual(m.vh);
  }
  expect(m.sy).toBe(0);
}

/** 让轮到的一方走第一个合法的着法 */
async function moveAny(p: Player, id: string) {
  const s = await state(p.api, id);
  const from = Object.keys(s.game.legalMoves)[0];
  const to = s.game.legalMoves[from][0];
  const r = await p.api.post(`/api/rooms/${id}/xiangqi/move`, { data: { from, to, moveNo: s.game.moveNo } });
  expect(r.status(), await r.text()).toBe(200);
}

for (const vp of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
  test(`${vp.width}×${vp.height}：各种提示横幅都不遮挡标题和房间号，整块棋盘在一屏内`, async ({ browser }) => {
    test.setTimeout(150_000);
    let a: Player | undefined, b: Player | undefined;
    try {
      a = await newPlayer(browser, { viewport: vp });
      b = await newPlayer(browser, { viewport: vp });
      const { id, red, black } = await startXiangqi(a, b);
      await moveAny(red, id);
      await moveAny(black, id);
      // red 是被检查的一方；black 打开页面保持在线
      await black.page.goto(`/xiangqi?room=${id}`);
      await red.page.goto(`/xiangqi?room=${id}`);
      await expect(red.page.locator('#roomNo')).toHaveText(`房间号 ${id}`);
      // 1. 对手求和
      expect((await black.api.post(`/api/rooms/${id}/xiangqi/draw-offer`, { data: {} })).status()).toBe(200);
      await expect(red.page.locator('#banner')).toContainText('请求和棋。同意后对局结束，双方积分不变。');
      await expect(red.page.locator('#banner').getByRole('button', { name: '同意和棋' })).toBeVisible();
      await checkLayout(red.page, '对手求和');
      await red.page.locator('#banner').getByRole('button', { name: '拒绝' }).click();
      await expect(red.page.locator('#banner .alert')).toHaveCount(0);
      // 2. 自己发出求和
      expect((await red.api.post(`/api/rooms/${id}/xiangqi/draw-offer`, { data: {} })).status()).toBe(200);
      await expect(red.page.locator('#banner')).toContainText('已向对手发出求和，等待对方回应…');
      await checkLayout(red.page, '已发出求和');
      // 3. 对手拒绝
      expect((await black.api.post(`/api/rooms/${id}/xiangqi/draw-response`, { data: { accept: false } })).status()).toBe(200);
      await expect(red.page.locator('#banner')).toContainText('对手拒绝了求和，对局继续。');
      await checkLayout(red.page, '对手拒绝');
      await red.page.locator('#banner').getByRole('button', { name: '知道了' }).click();
      await expect(red.page.locator('#banner .alert')).toHaveCount(0);
      // 4. 即将超时（用造数入口把剩余时间设为 9 秒，检查后恢复）
      if (hasHooks) {
        await hook(red.api, 'POST', `/api/test/rooms/${id}/deadline`, { msFromNow: 9000 });
        await expect(red.page.locator('#banner')).toContainText('还剩不到 10 秒');
        await checkLayout(red.page, '即将超时');
        await hook(red.api, 'POST', `/api/test/rooms/${id}/deadline`, { msFromNow: 60_000 });
        await expect(red.page.locator('#banner .alert')).toHaveCount(0);
      }
      // 5. 短暂提示在屏幕底部：轮到自己时点对手的棋子（“只能走自己的棋子”）
      const s = await state(red.api, id);
      const oppSq = s.game.board.find((p: any) => p.side !== s.mySide).sq;
      await red.page.locator(`[role=gridcell][data-sq="${oppSq}"]`).click();
      const toast = red.page.locator('#toast');
      await expect(toast).toHaveText('只能走自己的棋子');
      const t = await toast.boundingBox();
      const board = await red.page.locator('#board').boundingBox();
      const head = await red.page.locator('.roomhead').boundingBox();
      expect(t!.y).toBeGreaterThan(board!.y);
      expect(t!.y + t!.height).toBeGreaterThan(vp.height - 80);
      expect(t!.y).toBeGreaterThan(head!.y + head!.height);
      // 6. 对手掉线
      await black.page.close();
      await expect(red.page.locator('#banner')).toContainText('掉线了', { timeout: 20_000 });
      await checkLayout(red.page, '对手掉线');
      // 7. 对手重新连接、自己回到对局
      black.page = await black.ctx.newPage();
      await black.page.goto(`/xiangqi?room=${id}`);
      await expect(red.page.locator('#banner')).toContainText('已重新连接，对局继续', { timeout: 15_000 });
      await checkLayout(red.page, '对手已重新连接');
      await red.page.reload();
      await expect(red.page.locator('#banner')).toContainText('已重新连接，回到对局');
      await checkLayout(red.page, '自己回到对局');
    } finally {
      await cleanup(a, b);
    }
  });
}
