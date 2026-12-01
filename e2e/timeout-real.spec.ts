import { expect, test } from '@playwright/test';
import { cleanup, createRoom, me, newPlayer, startXiangqi, state, type Player } from './support/api.js';

// AC13：真实等待 60 秒（象棋）与 30 秒（德扑），不使用造数入口
test('象棋：轮到的一方 60 秒内没有走子，判负并结算积分', async ({ browser }) => {
  test.setTimeout(180_000);
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const { id, red, black } = await startXiangqi(a, b);
    await black.page.goto(`/xiangqi?room=${id}`);
    await expect(black.page.getByRole('dialog', { name: '你赢了' })).toContainText('对手 60 秒内未走子，超时判负', { timeout: 75_000 });
    await expect.poll(async () => (await me(red.api)).xiangqiScore).toBe(990);
    expect((await state(black.api, id)).game.result.reason).toBe('timeout');
  } finally {
    await cleanup(a, b);
  }
});

test('德扑：轮到的玩家 30 秒内没有行动，系统自动替其弃牌', async ({ browser }) => {
  test.setTimeout(180_000);
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const id = await createRoom(a, { game: 'poker' });
    await b.api.post(`/api/rooms/${id}/join`, { data: {} });
    await a.api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: 0 } });
    await b.api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: 1 } });
    await expect.poll(async () => (await state(a!.api, id)).hand?.handNo, { timeout: 20_000 }).toBe(1);
    const s = await state(a.api, id);
    const actor = s.hand.toActSeat;
    await expect.poll(async () => (await state(a!.api, id)).seats[actor].player.lastAction, { timeout: 45_000, intervals: [1000] }).toBe('timeout_fold');
  } finally {
    await cleanup(a, b);
  }
});
