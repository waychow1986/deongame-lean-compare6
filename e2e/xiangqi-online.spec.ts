import { expect, test } from '@playwright/test';
import { KINGS, cleanup, hasHooks, hook, me, newPlayer, startXiangqi, state, type Player } from './support/api.js';

const cell = (p: Player, sq: string) => p.page.getByRole('grid', { name: '棋盘' }).locator(`[role=gridcell][data-sq="${sq}"]`);

// AC3、AC7、AC16
test('双方点“准备”开局：将帅明摆、30 个暗子；一方走子后另一方看到同一步；没轮到时被拒', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const id = (await (await a.api.post('/api/rooms', { data: { game: 'xiangqi', mode: 'online' } })).json()).room.id;
    await b.api.post(`/api/rooms/${id}/join`, { data: {} });
    await a.page.goto(`/xiangqi?room=${id}`);
    await b.page.goto(`/xiangqi?room=${id}`);
    await a.page.getByRole('button', { name: '准备' }).click();
    await expect(b.page.getByText('已准备')).toBeVisible();
    await b.page.getByRole('button', { name: '准备' }).click();
    for (const p of [a, b]) {
      const grid = p.page.getByRole('grid', { name: '棋盘' });
      await expect(grid.getByRole('button', { name: /暗子$/ })).toHaveCount(30);
      await expect(grid.getByRole('button', { name: 'e0 红帅' })).toBeVisible();
      await expect(grid.getByRole('button', { name: 'e9 黑将' })).toBeVisible();
    }
    const s = await state(a.api, id);
    const red = s.mySide === 'red' ? a : b;
    const black = red === a ? b : a;
    await expect(red.page.getByRole('status')).toContainText('轮到你走');
    // 黑方抢先走子被拒
    await black.page.getByRole('button', { name: 'a6 黑暗子' }).click();
    await expect(black.page.locator('#toast')).toContainText('还没轮到你走');
    // 红方走兵位暗子 a3 → a4
    await red.page.getByRole('button', { name: 'a3 红暗子' }).click();
    await red.page.getByRole('button', { name: '走到 a4' }).click();
    for (const p of [red, black]) {
      await expect(p.page.locator('#moves')).toContainText('1. 红：兵九进一（暗子·兵位，翻开为');
      await expect(cell(p, 'a4').getByRole('button')).toHaveAccessibleName(/^a4 红(?!暗子)/);
      await expect(p.page.getByRole('grid', { name: '棋盘' }).getByRole('button', { name: /暗子$/ })).toHaveCount(29);
    }
  } finally {
    await cleanup(a, b);
  }
});

test.describe('需要造数入口的局面', () => {
  test.skip(!hasHooks, '未注入 AIDH_SECRET_TEST_HOOKS_KEY，相关场景由集成测试证明（计划 H1）');

  // AC3：连开 3 局，暗子排列不全相同
  test('连开 3 局暗子排列不全相同', async ({ browser }) => {
    let a: Player | undefined, b: Player | undefined;
    try {
      a = await newPlayer(browser);
      b = await newPlayer(browser);
      const { id, red, black } = await startXiangqi(a, b);
      const layouts = new Set<string>();
      for (let k = 0; k < 3; k++) {
        layouts.add(JSON.stringify((await hook(red.api, 'GET', `/api/test/xiangqi/${id}/layout`)).pieces));
        await red.api.post(`/api/rooms/${id}/xiangqi/resign`, { data: {} });
        await red.api.post(`/api/rooms/${id}/xiangqi/ready`, { data: { ready: true } });
        await black.api.post(`/api/rooms/${id}/xiangqi/ready`, { data: { ready: true } });
      }
      expect(layouts.size).toBeGreaterThan(1);
    } finally {
      await cleanup(a, b);
    }
  });

  // AC4、AC5、AC6
  test('马位暗子走非马步被拒并显示原因；按马步走后双方看到真实种类；翻开的仕出九宫、相过河', async ({ browser }) => {
    let a: Player | undefined, b: Player | undefined;
    try {
      a = await newPlayer(browser);
      b = await newPlayer(browser);
      const { id, red, black } = await startXiangqi(a, b);
      await hook(red.api, 'POST', `/api/test/xiangqi/${id}/position`, {
        turn: 'red',
        pieces: [...KINGS, { sq: 'b0', side: 'red', type: 'chariot', hidden: true }, { sq: 'h0', side: 'red', type: 'pawn', hidden: true },
          { sq: 'd2', side: 'red', type: 'advisor', hidden: false }, { sq: 'c4', side: 'red', type: 'elephant', hidden: false },
          { sq: 'a9', side: 'black', type: 'pawn', hidden: false }],
      });
      await red.page.goto(`/xiangqi?room=${id}`);
      await black.page.goto(`/xiangqi?room=${id}`);
      await red.page.getByRole('button', { name: 'b0 红暗子' }).click();
      await cell(red, 'b1').click();
      await expect(red.page.locator('#toast')).toContainText('这枚暗子在马位上，只能按马的走法走');
      await red.page.getByRole('button', { name: '走到 c2' }).click();
      for (const p of [red, black]) {
        await expect(p.page.getByRole('button', { name: 'c2 红车' })).toBeVisible();
        await expect(p.page.getByRole('button', { name: 'h0 红暗子' })).toBeVisible();
      }
      await black.page.getByRole('button', { name: 'a9 黑卒' }).click();
      await black.page.getByRole('button', { name: '走到 a8' }).click();
      // 翻开的车按车走：按马步走被拒
      await red.page.getByRole('button', { name: 'c2 红车' }).click();
      await cell(red, 'd4').click();
      await expect(red.page.locator('#toast')).toContainText('车只能直走');
      // 仕出九宫
      await red.page.getByRole('button', { name: 'd2 红仕' }).click();
      await red.page.getByRole('button', { name: '走到 c3' }).click();
      await expect(black.page.getByRole('button', { name: 'c3 红仕' })).toBeVisible();
      await black.page.getByRole('button', { name: 'a8 黑卒' }).click();
      await black.page.getByRole('button', { name: '走到 a7' }).click();
      // 相过河
      await red.page.getByRole('button', { name: 'c4 红相' }).click();
      await red.page.getByRole('button', { name: '走到 e6' }).click();
      await expect(black.page.getByRole('button', { name: 'e6 红相' })).toBeVisible();
    } finally {
      await cleanup(a, b);
    }
  });

  // AC7、AC9：将死后双方看到胜负，积分 +10 / −10；积分为 0 的玩家输后仍为 0
  test('将死对方：结果框显示胜负与积分变化，顶栏同步；积分为 0 的输家仍为 0', async ({ browser }) => {
    let a: Player | undefined, b: Player | undefined;
    try {
      a = await newPlayer(browser);
      b = await newPlayer(browser);
      const { id, red, black } = await startXiangqi(a, b);
      await hook(red.api, 'PUT', `/api/test/users/${black.name}/balances`, { xiangqiScore: 0 });
      await hook(red.api, 'POST', `/api/test/xiangqi/${id}/position`, {
        turn: 'red',
        pieces: [...KINGS, { sq: 'a0', side: 'red', type: 'chariot', hidden: false }, { sq: 'b8', side: 'red', type: 'chariot', hidden: false },
          { sq: 'i3', side: 'black', type: 'pawn', hidden: false }],
      });
      await red.page.goto(`/xiangqi?room=${id}`);
      await black.page.goto(`/xiangqi?room=${id}`);
      await red.page.getByRole('button', { name: 'a0 红车' }).click();
      await red.page.getByRole('button', { name: '走到 a9' }).click();
      const win = red.page.getByRole('dialog', { name: '你赢了' });
      await expect(win).toContainText('你将死了对方');
      await expect(win.getByTestId('score-change')).toContainText('1000→1010（+10）');
      const lose = black.page.getByRole('dialog', { name: '你输了' });
      await expect(lose).toContainText('你被将死了');
      await expect(lose.getByTestId('score-change')).toContainText('0→0（±0）');
      await expect(lose).toContainText('积分最低为 0');
      await expect(red.page.getByTestId('wallet-score')).toHaveText('1010');
      expect((await me(black.api)).xiangqiScore).toBe(0);
    } finally {
      await cleanup(a, b);
    }
  });

  // AC13：60 秒未走判负（缩短限时）
  test('轮到的一方限时用完判负并结算', async ({ browser }) => {
    let a: Player | undefined, b: Player | undefined;
    try {
      a = await newPlayer(browser);
      b = await newPlayer(browser);
      const { id, red, black } = await startXiangqi(a, b);
      await black.page.goto(`/xiangqi?room=${id}`);
      await hook(red.api, 'POST', `/api/test/rooms/${id}/deadline`, { msFromNow: 1500 });
      const win = black.page.getByRole('dialog', { name: '你赢了' });
      await expect(win).toContainText('对手 60 秒内未走子，超时判负');
      await expect.poll(async () => (await me(red.api)).xiangqiScore).toBe(990);
    } finally {
      await cleanup(a, b);
    }
  });
});

// AC17：认输与求和
test('求和被拒后继续；同意为和棋积分不变；认输判负', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const { id, red, black } = await startXiangqi(a, b);
    await red.page.goto(`/xiangqi?room=${id}`);
    await black.page.goto(`/xiangqi?room=${id}`);
    await red.page.getByRole('button', { name: '求和' }).click();
    await black.page.getByRole('button', { name: '拒绝' }).click();
    await expect(red.page.locator('#banner')).toContainText('对手拒绝了求和'); // FR-036：第 4 次实现起改为横幅（原为短暂提示）
    await black.page.getByRole('button', { name: '求和' }).click();
    await red.page.getByRole('button', { name: '同意' }).click();
    await expect(red.page.getByRole('dialog', { name: '和棋' })).toContainText('1000→1000（±0）');
    await expect(black.page.getByRole('dialog', { name: '和棋' })).toBeVisible();
    // 再来一局后认输
    await red.page.getByRole('dialog', { name: '和棋' }).getByRole('button', { name: '再来一局' }).click();
    await black.page.getByRole('dialog', { name: '和棋' }).getByRole('button', { name: '再来一局' }).click();
    await expect(red.page.getByRole('button', { name: '认输' })).toBeVisible();
    await red.page.getByRole('button', { name: '认输' }).click();
    await red.page.getByRole('button', { name: '确认认输' }).click();
    await expect(red.page.getByRole('dialog', { name: '你输了' })).toContainText('1000→990（−10）');
    await expect(black.page.getByRole('dialog', { name: '你赢了' })).toContainText('对手认输');
  } finally {
    await cleanup(a, b);
  }
});

// AC17、FR-033：对局中一方离开，留在房间的赢家看到结果框与积分变化
test('对局中对手离开：留下的一方看到“你赢了”与积分 1000→1010，之后等待新对手', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const { id, red, black } = await startXiangqi(a, b);
    await red.page.goto(`/xiangqi?room=${id}`);
    await black.page.goto(`/xiangqi?room=${id}`);
    await expect(black.page.getByRole('button', { name: '认输' })).toBeVisible();
    await red.page.getByRole('button', { name: '离开', exact: true }).click();
    await red.page.getByRole('button', { name: '确认离开' }).click();
    await expect(red.page).toHaveURL(/\/lobby/);
    const dlg = black.page.getByRole('dialog', { name: '你赢了' });
    await expect(dlg).toContainText('对手在对局中离开，按认输处理');
    await expect(dlg).toContainText('1000→1010（+10）');
    // 结果框保持显示，不被“等待对手加入”覆盖
    await black.page.waitForTimeout(2000);
    await expect(dlg).toBeVisible();
    await expect(black.page.getByRole('status')).toContainText('对局结束');
    expect((await me(black.api)).xiangqiScore).toBe(1010);
    expect((await me(red.api)).xiangqiScore).toBe(990);
  } finally {
    await cleanup(a, b);
  }
});
