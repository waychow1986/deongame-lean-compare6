// AC6～AC8：联机象棋积分结算——数据库暂不可用时“结算中”、恢复后自动计入；确认丢失时只计一次（编码计划 §8.1）
import { expect, test, type Page } from '@playwright/test';
import { MATE_IN_ONE, cleanup, hasHooks, hook, me, newPlayer, startXiangqi, state, until, xiangqiSettlementFault, type Player } from './support/api.js';

test.skip(!hasHooks, '未注入 AIDH_SECRET_TEST_HOOKS_KEY：数据库不可用与确认丢失无法从公开接口造出，由集成测试 test/integration/xiangqi-settlement.test.ts 证明（计划 H1）');

async function mateByUi(red: Player) {
  await red.page.getByRole('button', { name: 'a0 红车' }).click();
  await red.page.getByRole('button', { name: '走到 a9' }).click();
}
const resultBox = (p: Page, title: '你赢了' | '你输了') => p.getByRole('dialog', { name: title });

// AC6、AC8、LF-005
test('数据库暂不可用：结果框显示“结算中”，顶栏不变；恢复后自动变为“前→后”，与顶栏一致', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined, id = '';
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const s = await startXiangqi(a, b);
    id = s.id;
    const { red, black } = s;
    await hook(red.api, 'POST', `/api/test/xiangqi/${id}/position`, { turn: 'red', pieces: MATE_IN_ONE });
    await red.page.goto(`/xiangqi?room=${id}`);
    await black.page.goto(`/xiangqi?room=${id}`);
    await xiangqiSettlementFault(red.api, id, { outage: true });
    await mateByUi(red);
    const win = resultBox(red.page, '你赢了');
    const lose = resultBox(black.page, '你输了');
    for (const box of [win, lose]) {
      await expect(box.getByTestId('score-pending')).toHaveText('象棋积分结算中…');
      await expect(box).toContainText('服务暂时繁忙，这一局的积分会在恢复后自动计入（只计一次），无需任何操作。');
      await expect(box).not.toContainText('结算暂未完成');
      await expect(box.getByRole('button', { name: '回到大厅' })).toBeEnabled();
      await expect(box.getByRole('button', { name: '再来一局' })).toBeEnabled();
    }
    await expect(red.page.getByTestId('wallet-score')).toHaveText('1000');
    await expect(black.page.getByTestId('wallet-score')).toHaveText('1000');
    await red.page.waitForTimeout(3000);
    await expect(win.getByTestId('score-pending')).toBeVisible();
    expect((await state(red.api, id)).game.result.settlement).toMatchObject({ pending: true, applied: false });
    expect((await me(red.api)).xiangqiScore).toBe(1000);

    await xiangqiSettlementFault(red.api, id, { outage: false });
    await expect(win.getByTestId('score-change')).toContainText('1000→1010（+10）', { timeout: 10_000 });
    await expect(lose.getByTestId('score-change')).toContainText('1000→990（−10）', { timeout: 10_000 });
    await expect(win.getByTestId('score-pending')).toHaveCount(0);
    // AC8：结果框“后”与同页顶栏一致
    await expect(red.page.getByTestId('wallet-score')).toHaveText('1010');
    await expect(black.page.getByTestId('wallet-score')).toHaveText('990');
    const st = (await state(red.api, id)).game.result.settlement;
    expect(st).toMatchObject({ pending: false, applied: true });
    expect(st.attempts).toBeGreaterThanOrEqual(2);
    expect((await me(red.api)).xiangqiScore).toBe(1010);
    expect((await me(black.api)).xiangqiScore).toBe(990);
  } finally {
    if (a && id) await xiangqiSettlementFault(a.api, id, { outage: false }).catch(() => undefined);
    await cleanup(a, b);
  }
});

// AC6、FR-023、R4
test('结算中双方回到大厅：恢复后照样计入，大厅“我的战绩”与排行榜显示新积分', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined, id = '';
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const s = await startXiangqi(a, b);
    id = s.id;
    const { red, black } = s;
    await hook(red.api, 'POST', `/api/test/xiangqi/${id}/position`, { turn: 'red', pieces: MATE_IN_ONE });
    await red.page.goto(`/xiangqi?room=${id}`);
    await xiangqiSettlementFault(red.api, id, { outage: true });
    await mateByUi(red);
    const win = resultBox(red.page, '你赢了');
    await expect(win.getByTestId('score-pending')).toBeVisible();
    await win.getByRole('button', { name: '回到大厅' }).click();
    await red.page.waitForURL(/\/lobby/);
    await black.api.post(`/api/rooms/${id}/leave`, { data: {} });
    expect(await xiangqiSettlementFault(red.api, id, { outage: true })).toMatchObject({ pending: 1 });
    await expect(red.page.getByTestId('wallet-score')).toHaveText('1000');

    await xiangqiSettlementFault(red.api, id, { outage: false });
    // 房间已关闭：计入后该房间号没有未计入的对局，入口返回 404（契约 §7.2）
    await until(async () => {
      const r = await red.api.post(`/api/test/xiangqi/${id}/settlement-fault`, { data: { outage: false }, headers: { 'X-Test-Hooks-Key': process.env.AIDH_SECRET_TEST_HOOKS_KEY || '' } });
      return r.status() === 404;
    }, 10_000, 200);
    expect((await me(red.api)).xiangqiScore).toBe(1010);
    expect((await me(black.api)).xiangqiScore).toBe(990);
    await red.page.reload();
    await expect(red.page.getByTestId('wallet-score')).toHaveText('1010');
    await red.page.getByRole('link', { name: '查看象棋积分排行榜' }).click();
    // 测试环境中 1010 分不一定进前 100 名，“我的名次”条总会显示本人积分
    await expect(red.page.getByTestId('lb-mybar')).toContainText(`${red.name} · 1010 分`);
  } finally {
    if (a && id) await xiangqiSettlementFault(a.api, id, { outage: false }).catch(() => undefined);
    await cleanup(a, b);
  }
});

// AC7
test('确认丢失两次后重试：同一局只计一次（1010 / 990），之后不再变化', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const { id, red, black } = await startXiangqi(a, b);
    await hook(red.api, 'POST', `/api/test/xiangqi/${id}/position`, { turn: 'red', pieces: MATE_IN_ONE });
    await red.page.goto(`/xiangqi?room=${id}`);
    await black.page.goto(`/xiangqi?room=${id}`);
    await xiangqiSettlementFault(red.api, id, { ackLoss: 2 });
    await mateByUi(red);
    await until(async () => {
      const st = (await state(red.api, id)).game?.result?.settlement;
      return st && st.applied && st.attempts >= 3;
    }, 15_000, 200);
    await expect(resultBox(red.page, '你赢了').getByTestId('score-change')).toContainText('1000→1010（+10）');
    await expect(resultBox(black.page, '你输了').getByTestId('score-change')).toContainText('1000→990（−10）');
    await expect(red.page.getByTestId('wallet-score')).toHaveText('1010');
    await expect(black.page.getByTestId('wallet-score')).toHaveText('990');
    await red.page.waitForTimeout(6000);
    expect((await me(red.api)).xiangqiScore).toBe(1010);
    expect((await me(black.api)).xiangqiScore).toBe(990);
  } finally {
    await cleanup(a, b);
  }
});
