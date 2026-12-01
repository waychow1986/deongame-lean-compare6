import { expect, test } from '@playwright/test';
import { cleanup, newPlayer, state, type Player } from './support/api.js';

// AC2、AC18、FR-010～FR-015
test('A 用开房间弹窗开象棋房间，B 在大厅看到并加入，双方看到对方；房主离开后 B 成为房主，最后离开房间消失', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    await a.page.goto('/lobby');
    await a.page.getByRole('main').getByRole('button', { name: '开房间' }).first().click();
    const dlg = a.page.getByRole('dialog', { name: '开房间' });
    await dlg.getByRole('radio', { name: '联机对战' }).check({ force: true });
    await dlg.getByRole('textbox', { name: '房间名' }).fill('e2e 房间');
    await dlg.getByRole('button', { name: '创建并进入' }).click();
    await a.page.waitForURL(/\/xiangqi\?room=\d{4}/);
    const id = new URL(a.page.url()).searchParams.get('room')!;
    await expect(a.page.getByText('等待对手加入…')).toBeVisible();

    await b.page.goto('/lobby');
    await b.page.getByRole('textbox', { name: '搜索房间号或房主' }).fill(id);
    const card = b.page.getByRole('article', { name: `房间 ${id}` });
    await expect(card).toContainText('e2e 房间');
    await expect(card).toContainText(a.name);
    await card.getByRole('button', { name: '加入' }).click();
    await b.page.waitForURL(`**/xiangqi?room=${id}`);
    await expect(b.page.getByTestId('player-opponent')).toContainText(a.name);
    await expect(a.page.getByTestId('player-opponent')).toContainText(b.name);
    await expect(a.page.getByTestId('player-opponent')).toContainText('积分 1000');

    // 对局中（两人）的房间没有加入按钮
    const c = await newPlayer(browser);
    await c.page.goto('/lobby');
    await c.page.getByRole('textbox', { name: '搜索房间号或房主' }).fill(id);
    const full = c.page.getByRole('article', { name: `房间 ${id}` });
    await expect(full).toContainText('对局进行中');
    await expect(full.getByRole('button')).toHaveCount(0);
    await cleanup(c);

    await a.page.getByRole('button', { name: '离开' }).click();
    await a.page.waitForURL('**/lobby');
    await expect.poll(async () => (await state(b!.api, id)).players[0].isOwner).toBe(true);
    await expect(b.page.getByTestId('player-me')).toContainText('房主');
    await b.page.getByRole('button', { name: '离开' }).click();
    await b.page.waitForURL('**/lobby');
    const list = await (await b.api.get(`/api/rooms?game=xiangqi&q=${id}`)).json();
    expect(list.rooms.find((r: any) => r.id === id)).toBeUndefined();
  } finally {
    await cleanup(a, b);
  }
});

test('德扑牌桌：开牌桌后其他玩家在德扑列表中看到“入座”', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    await a.page.goto('/lobby');
    await a.page.getByRole('main').getByRole('button', { name: '开房间' }).first().click();
    const dlg = a.page.getByRole('dialog', { name: '开房间' });
    await dlg.getByRole('radio', { name: '德州扑克' }).check({ force: true });
    await expect(dlg).toContainText('小盲 5 / 大盲 10');
    await dlg.getByRole('button', { name: '创建并进入' }).click();
    await a.page.waitForURL(/\/poker\?room=\d{4}/);
    const id = new URL(a.page.url()).searchParams.get('room')!;
    await b.page.goto('/lobby?game=poker');
    await b.page.getByRole('textbox', { name: '搜索房间号或房主' }).fill(id);
    const card = b.page.getByRole('article', { name: `房间 ${id}` });
    await expect(card).toContainText(`${a.name} 的牌桌`);
    await expect(card.getByRole('button', { name: '入座' })).toBeVisible();
  } finally {
    await cleanup(a, b);
  }
});
