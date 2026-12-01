import { expect, test } from '@playwright/test';
import { KINGS, cleanup, hasHooks, hook, me, newPlayer, state, type Player } from './support/api.js';

// AC8、AC9（人机不计分）、AC16
test('开人机对局：玩家执红先走，电脑自动应着', async ({ browser }) => {
  let a: Player | undefined;
  try {
    a = await newPlayer(browser);
    await a.page.goto('/lobby');
    await a.page.getByRole('main').getByRole('button', { name: '开房间' }).first().click();
    const dlg = a.page.getByRole('dialog', { name: '开房间' });
    await dlg.getByRole('radio', { name: '和电脑对战' }).check({ force: true });
    await dlg.getByRole('button', { name: '创建并进入' }).click();
    await a.page.waitForURL(/\/xiangqi\?room=/);
    await expect(a.page.getByText('人机对战 · 不计积分')).toBeVisible();
    await expect(a.page.getByTestId('player-opponent')).toContainText('电脑');
    await expect(a.page.getByTestId('player-opponent')).toContainText('不计时');
    await a.page.getByRole('button', { name: 'c3 红暗子' }).click();
    await a.page.getByRole('button', { name: '走到 c4' }).click();
    await expect(a.page.locator('#moves')).toContainText('2. 黑：', { timeout: 15000 });
    await expect(a.page.getByRole('status')).toContainText('轮到你走');
  } finally {
    await cleanup(a);
  }
});

test.describe('需要造数入口的局面', () => {
  test.skip(!hasHooks, '未注入 AIDH_SECRET_TEST_HOOKS_KEY，相关场景由集成测试证明（计划 H1）');
  test('玩家将死电脑：你赢了，积分不变；再来一局后电脑一步杀：你输了，积分不变', async ({ browser }) => {
    let a: Player | undefined;
    try {
      a = await newPlayer(browser);
      const id = (await (await a.api.post('/api/rooms', { data: { game: 'xiangqi', mode: 'ai' } })).json()).room.id;
      await hook(a.api, 'POST', `/api/test/xiangqi/${id}/position`, {
        turn: 'red',
        pieces: [...KINGS, { sq: 'a0', side: 'red', type: 'chariot', hidden: false }, { sq: 'b8', side: 'red', type: 'chariot', hidden: false },
          { sq: 'i3', side: 'black', type: 'pawn', hidden: false }],
      });
      await a.page.goto(`/xiangqi?room=${id}`);
      await a.page.getByRole('button', { name: 'a0 红车' }).click();
      await a.page.getByRole('button', { name: '走到 a9' }).click();
      const win = a.page.getByRole('dialog', { name: '你赢了' });
      await expect(win).toContainText('和电脑对战不计积分');
      await expect(win.getByTestId('score-change')).toContainText('1000→1000（±0）');
      await win.getByRole('button', { name: '再来一局' }).click();
      await expect.poll(async () => (await state(a!.api, id)).game.gameNo).toBe(2);
      await hook(a.api, 'POST', `/api/test/xiangqi/${id}/position`, {
        turn: 'red',
        pieces: [{ sq: 'd0', side: 'red', type: 'king', hidden: false }, { sq: 'e9', side: 'black', type: 'king', hidden: false },
          { sq: 'i8', side: 'black', type: 'chariot', hidden: false }, { sq: 'h1', side: 'black', type: 'chariot', hidden: false },
          { sq: 'a5', side: 'red', type: 'pawn', hidden: false }],
      });
      await a.page.getByRole('button', { name: 'a5 红兵' }).click();
      await a.page.getByRole('button', { name: '走到 a6' }).click();
      await expect(a.page.getByRole('dialog', { name: '你输了' })).toContainText('你被将死了', { timeout: 15000 });
      expect((await me(a.api)).xiangqiScore).toBe(1000);
    } finally {
      await cleanup(a);
    }
  });
});
