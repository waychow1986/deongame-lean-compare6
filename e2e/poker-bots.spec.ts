// 德扑电脑玩家补位（AC15、AC12、AC21、AC24；LF-010、LF-014、LF-015、LF-017）。自建账号与牌桌，结束时清理。
import { expect, test, type Page } from '@playwright/test';
import { addBot, cleanup, createRoom, me, newPlayer, state, until, type Player } from './support/api.js';

const fmt = (n: number) => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');

/** 打开牌桌页；还没入座时会先弹出入座确认，确认后才显示牌桌（已经入座的不会弹出） */
async function buyIn(page: Page, roomId: string) {
  await page.goto(`/poker?room=${roomId}`);
  await page.getByRole('dialog', { name: '入座确认' }).getByRole('button', { name: '带入 1,000 入座' }).click();
}
async function openSeated(page: Page, roomId: string) {
  await page.goto(`/poker?room=${roomId}`);
  await expect(page.locator('#tNo')).toHaveText(`房间号 ${roomId}`);
}

/** 由页面上的按钮把当前一手打完：轮到自己时能过牌就过牌，否则跟注 */
async function playPassiveUi(p: Player, roomId: string) {
  const bar = p.page.getByRole('group', { name: '操作' });
  return until(async () => {
    const s = await state(p.api, roomId);
    if (s.hand?.result) return s;
    if (s.hand && s.hand.myOptions && s.hand.toActSeat === s.me.seat) {
      const btn = s.hand.myOptions.canCheck ? bar.getByRole('button', { name: '过牌', exact: true }) : bar.getByRole('button', { name: /^跟注/ });
      await btn.click({ timeout: 5000 }).catch(() => undefined);
    }
    return null;
  }, 60_000, 200);
}

// AC15：一名真人加电脑补位，能开局，电脑自动行动到结算
test('房主一人入座后点“加入电脑玩家补位”：发牌、电脑 1～3 秒内行动、打到结算并计入账户', async ({ browser }) => {
  let a: Player | undefined;
  try {
    a = await newPlayer(browser);
    const id = await createRoom(a, { game: 'poker' });
    await buyIn(a.page, id);
    await a.page.getByRole('region', { name: '座位 1', exact: true }).getByRole('button', { name: '坐这里' }).click();
    const center = a.page.locator('#center');
    await expect(center).toContainText('至少 2 人入座才会开始发牌（当前 1/9，含电脑玩家）');
    await center.getByRole('button', { name: '加入电脑玩家补位' }).click();
    await expect(a.page.locator('#seatCount')).toHaveText('2/9 人 · 含电脑 1');
    const botSeat = a.page.getByRole('region', { name: '座位 2 · 电脑 1' });
    await expect(botSeat).toContainText('🤖 电脑 1');
    await expect(botSeat).toContainText('电脑玩家');
    await expect(center).toContainText('第 1 手', { timeout: 15_000 });
    // 记录轮到电脑到电脑行动之间的间隔（长轮询与请求本身有延迟，只断言上限，见计划 K6）
    let measured = false;
    const before = (await me(a.api)).pokerChips;
    const bar = a.page.getByRole('group', { name: '操作' });
    const fin = await until(async () => {
      const s = await state(a!.api, id);
      if (s.hand?.result) return s;
      if (s.hand.toActSeat === 1 && !measured) {
        expect(s.hand.actionDeadline).toBeNull();
        await expect(botSeat).toContainText('思考中…');
        const t0 = Date.now();
        const seq = s.hand.actionSeq;
        await until(async () => (await state(a!.api, id)).hand.actionSeq !== seq, 5000, 50);
        expect(Date.now() - t0).toBeLessThanOrEqual(3500);
        measured = true;
      } else if (s.hand.myOptions && s.hand.toActSeat === 0) {
        const btn = s.hand.myOptions.canCheck ? bar.getByRole('button', { name: '过牌', exact: true }) : bar.getByRole('button', { name: /^跟注/ });
        await btn.click({ timeout: 5000 }).catch(() => undefined);
      }
      return null;
    }, 90_000, 150);
    const mine = fin.hand.result.deltas.find((d: any) => d.userId !== null);
    expect(fin.hand.result.deltas).toHaveLength(1);
    const dlg = a.page.getByRole('dialog', { name: '本手结算' });
    await expect(dlg).toContainText('第 1 手');
    await expect(dlg.getByTestId('settle-once-note')).toContainText('每一手的盈亏只计入账户筹码一次');
    await expect(dlg).toContainText('和电脑玩家的输赢照常计入你的账户筹码；电脑玩家没有账户，每手按 1,000 参与。');
    const after = await until(async () => {
      const m = await me(a!.api);
      return m.pokerChips === before + mine.delta ? m : null;
    });
    await expect(dlg.getByTestId('settle-account')).toContainText(fmt(after.pokerChips));
    await expect(a.page.getByTestId('wallet-chips')).toHaveText(fmt(after.pokerChips));
  } finally {
    await cleanup(a);
  }
});

// AC12、AC21、FR-062：坐满 9 人（含电脑）后不能再加电脑、真人不能入座
test('房主加 8 名电脑坐满：加入按钮不可用、空位没有“＋ 电脑玩家”；大厅显示已满与电脑数；直接打开牌桌看到“牌桌已满”', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const id = await createRoom(a, { game: 'poker' });
    await a.api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: 0 } });
    await openSeated(a.page, id);
    const head = a.page.getByRole('button', { name: '加入电脑玩家', exact: true });
    await expect(head).toBeEnabled();
    for (let i = 0; i < 8; i++) await addBot(a, id);
    await expect(a.page.locator('#seatCount')).toHaveText('9/9 人 · 含电脑 8');
    await expect(head).toBeDisabled();
    await expect(a.page.locator('.roomhead')).toContainText('已坐满 9 人');
    await expect(a.page.getByRole('button', { name: /在座位 \d 加入电脑玩家/ })).toHaveCount(0);
    // 第二名玩家在大厅看到这张牌桌已满
    await b.page.goto('/lobby?game=poker');
    const card = b.page.getByRole('article', { name: `房间 ${id}` });
    await expect(card).toContainText('人数已满');
    await expect(card).toContainText('其中电脑玩家 8 名');
    await expect(card.getByRole('button', { name: '入座' })).toHaveCount(0);
    await expect(card.locator('.seats i.bot')).toHaveCount(8);
    await b.page.goto(`/poker?room=${id}`);
    await expect(b.page.getByRole('dialog', { name: '牌桌已满' })).toContainText('这张牌桌已经坐满 9 人（真人与电脑玩家合计），无法入座。');
  } finally {
    await cleanup(b, a);
  }
});

// AC24、LF-017：权限、牌局中移除、最后一名真人离桌
test('非房主没有加入或移除按钮；牌局中移除电脑打完本手后离座；最后一名真人离桌后牌桌关闭', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const id = await createRoom(a, { game: 'poker' });
    await a.api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: 0 } });
    await addBot(a, id, 1);
    await addBot(a, id, 2);
    await b.api.post(`/api/rooms/${id}/join`, { data: {} });
    await buyIn(b.page, id);
    await expect(b.page.getByRole('region', { name: '座位 2 · 电脑 1' })).toBeVisible();
    await expect(b.page.getByRole('button', { name: '加入电脑玩家', exact: true })).toHaveCount(0);
    await expect(b.page.getByRole('button', { name: /^移除 电脑/ })).toHaveCount(0);
    await expect(b.page.getByRole('button', { name: /在座位 \d 加入电脑玩家/ })).toHaveCount(0);
    // 非房主离开房间，房主成为最后一名真人
    await b.api.post(`/api/rooms/${id}/leave`, { data: {} });
    await openSeated(a.page, id);
    await until(async () => {
      const s = await state(a!.api, id);
      return s.hand && !s.hand.result && s.seats[2].player.inHand ? s : null;
    }, 20_000);
    await a.page.getByRole('button', { name: '移除 电脑 2' }).click();
    const rm = a.page.getByRole('dialog', { name: '移除电脑玩家' });
    await expect(rm).toContainText('会把这一手打完，本手结束后离座');
    await rm.getByRole('button', { name: '移除' }).click();
    await expect(a.page.getByRole('region', { name: '座位 3 · 电脑 2' })).toContainText('本手结束后离座');
    await playPassiveUi(a, id);
    await expect(a.page.getByRole('region', { name: '座位 3', exact: true })).toBeVisible({ timeout: 10_000 });
    await a.page.getByRole('dialog', { name: '本手结算' }).getByRole('button', { name: '继续下一手' }).click();
    // 最后一名真人离桌
    await a.page.locator('#btnLeave').click();
    const lv = a.page.getByRole('dialog', { name: '离开牌桌' });
    await expect(lv).toContainText('你是桌上最后一名真人玩家。离开后牌桌关闭，桌上的 1 名电脑玩家一并移出，大厅不再显示这张牌桌。');
    await lv.getByRole('button', { name: '离桌回大厅' }).click();
    await expect(a.page).toHaveURL(/\/lobby/);
    await a.page.reload();
    await expect(a.page.getByRole('article', { name: `房间 ${id}` })).toHaveCount(0);
    expect((await a.api.get(`/api/rooms/${id}/state`)).status()).toBe(404);
  } finally {
    await cleanup(b, a);
  }
});
