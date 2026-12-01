import { expect, test } from '@playwright/test';
import { cleanup, createRoom, hasHooks, hook, me, newPlayer, state, type Player } from './support/api.js';

async function actApi(p: Player, id: string, action: string, amount?: number) {
  const s = await state(p.api, id);
  const r = await p.api.post(`/api/rooms/${id}/poker/action`, { data: { action, amount, actionSeq: s.hand.actionSeq } });
  expect(r.status(), await r.text()).toBe(200);
}

// AC12、AC19、FR-040、FR-041
test('入座确认后选座；1 人时等待，第 2 人入座后自动开局，每人只看到自己的底牌', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const id = await createRoom(a, { game: 'poker' });
    await a.page.goto(`/poker?room=${id}`);
    const dlg = a.page.getByRole('dialog', { name: '入座确认' });
    await expect(dlg).toContainText('1,000（固定，不可修改）');
    await expect(dlg).toContainText('筹码不与真钱挂钩');
    await dlg.getByRole('button', { name: '带入 1,000 入座' }).click();
    await a.page.getByRole('region', { name: '座位 1', exact: true }).getByRole('button', { name: '坐这里' }).click();
    await expect(a.page.getByText('等待其他玩家入座…')).toBeVisible();
    await b.page.goto(`/poker?room=${id}`);
    await b.page.getByRole('dialog', { name: '入座确认' }).getByRole('button', { name: '带入 1,000 入座' }).click();
    await b.page.getByRole('region', { name: '座位 2', exact: true }).getByRole('button', { name: '坐这里' }).click();
    await expect(a.page.locator('#center')).toContainText('第 1 手', { timeout: 15000 });
    for (const p of [a, b]) {
      const s = await state(p.api, id);
      const mine = p.page.getByRole('region', { name: `座位 ${s.me.seat + 1}`, exact: true });
      for (const c of s.hand.myHole) await expect(mine.getByRole('img', { name: new RegExp(`${({ s: '黑桃', h: '红桃', d: '方块', c: '梅花' } as any)[c[1]]} ${c[0] === 'T' ? '10' : c[0]}`) })).toBeVisible();
      const other = p.page.getByRole('region', { name: `座位 ${(1 - s.me.seat) + 1}`, exact: true });
      await expect(other.getByRole('img', { name: '盖着的牌' })).toHaveCount(2);
    }
  } finally {
    await cleanup(a, b);
  }
});

test.describe('需要造数入口的牌局', () => {
  test.skip(!hasHooks, '未注入 AIDH_SECRET_TEST_HOOKS_KEY，相关场景由集成测试证明（计划 H1）');

  // AC10：指定牌序打到摊牌
  test('3 人指定牌序：公共牌依次出现，摊牌显示赢家与牌型，弃牌者底牌不亮', async ({ browser }) => {
    const ps: Player[] = [];
    try {
      for (let i = 0; i < 3; i++) ps.push(await newPlayer(browser));
      const id = await createRoom(ps[0], { game: 'poker' });
      await hook(ps[0].api, 'POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 0, deck: ['Ah', 'Kh', 'Qh', 'Ad', 'Kd', 'Qd', '4c', '2c', '7s', '9d', '5c', 'Jc', '6c', '3h'] });
      for (let i = 0; i < 3; i++) {
        if (i) await ps[i].api.post(`/api/rooms/${id}/join`, { data: {} });
        await ps[i].api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: i } });
      }
      const [p0, p1, p2] = ps;
      await p0.page.goto(`/poker?room=${id}`);
      await p2.page.goto(`/poker?room=${id}`);
      await expect(p0.page.getByText(/第 1 手 · 翻牌前/)).toBeVisible({ timeout: 15000 });
      await expect(p0.page.getByRole('region', { name: '座位 1', exact: true }).getByRole('img', { name: '红桃 Q' })).toBeVisible();
      await expect(p0.page.getByRole('region', { name: '座位 2', exact: true }).getByRole('img', { name: '盖着的牌' })).toHaveCount(2);
      // 座位 0（p0）先行动：跟注
      await p0.page.getByRole('button', { name: '跟注 10' }).click();
      await actApi(p1, id, 'call');
      await actApi(p2, id, 'check');
      const center = p0.page.locator('#center');
      await expect(center.getByRole('img')).toHaveCount(3);
      await actApi(p1, id, 'bet', 50);
      await actApi(p2, id, 'call');
      await p0.page.getByRole('button', { name: '弃牌' }).click();
      await expect(center.getByRole('img')).toHaveCount(4);
      for (let k = 0; k < 2; k++) { await actApi(p1, id, 'check'); await actApi(p2, id, 'check'); }
      await expect(center).toContainText(`底池 130 → ${p1.name}（一对）`);
      await expect(p2.page.getByRole('region', { name: '座位 2', exact: true }).getByRole('img', { name: '红桃 A' })).toBeVisible();
      await expect(p2.page.getByRole('region', { name: '座位 1', exact: true }).getByRole('img')).toHaveCount(0);
      await expect(p2.page.getByRole('dialog', { name: '本手结算' })).toContainText('−60');
      await expect(p2.page.getByTestId('wallet-chips')).toHaveText('−60');
    } finally {
      await cleanup(...ps);
    }
  });

  // AC11、AC19：负数账户入座，输光后继续扣，下一手自动再带入；积分不变
  test('账户为负仍能入座；输一手后顶栏为更小的负数，积分不变，下一手自动带着 1,000 继续', async ({ browser }) => {
    let a: Player | undefined, b: Player | undefined;
    try {
      a = await newPlayer(browser);
      b = await newPlayer(browser);
      await hook(a.api, 'PUT', `/api/test/users/${a.name}/balances`, { pokerChips: -2350 });
      const id = await createRoom(b, { game: 'poker' });
      await hook(b.api, 'POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 0, deck: ['7c', 'As', '2d', 'Ad', '3s', 'Kh', 'Qd', '4h', '8s', '9c', 'Jd', '5s'] });
      await a.page.goto(`/poker?room=${id}`);
      const dlg = a.page.getByRole('dialog', { name: '入座确认' });
      await expect(dlg).toContainText('−2,350');
      await dlg.getByRole('button', { name: '带入 1,000 入座' }).click();
      await a.page.getByRole('region', { name: '座位 1', exact: true }).getByRole('button', { name: '坐这里' }).click();
      await b.api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: 1 } });
      await expect(a.page.getByRole('button', { name: /跟注 5/ })).toBeVisible({ timeout: 15000 });
      await a.page.getByRole('button', { name: '全下', exact: true }).click();
      await a.page.getByRole('button', { name: /^全下 1,000/ }).click();
      await actApi(b, id, 'call');
      await expect(a.page.getByTestId('wallet-chips')).toHaveText('−3,350');
      await expect(a.page.getByTestId('wallet-score')).toHaveText('1000');
      await expect(a.page.getByRole('dialog', { name: '本手结算' }).getByTestId('settle-account')).toContainText('−2,350 → −3,350');
      await expect.poll(async () => (await state(a!.api, id)).hand?.handNo, { timeout: 15000 }).toBe(2);
      const s = await state(a.api, id);
      expect(s.seats[0].player.stack + s.seats[0].player.bet).toBe(1000);
      expect((await me(a.api)).pokerChips).toBe(-3350);
    } finally {
      await cleanup(a, b);
    }
  });

  // AC12：坐满 9 人后第 10 名玩家无法入座
  test('坐满 9 人后第 10 名玩家看到“牌桌已满”', async ({ browser }) => {
    const ps: Player[] = [];
    try {
      for (let i = 0; i < 10; i++) ps.push(await newPlayer(browser));
      const id = await createRoom(ps[0], { game: 'poker' });
      for (let i = 0; i < 9; i++) {
        if (i) await ps[i].api.post(`/api/rooms/${id}/join`, { data: {} });
        await ps[i].api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: i } });
      }
      await ps[9].page.goto(`/poker?room=${id}`);
      await expect(ps[9].page.getByRole('dialog', { name: '牌桌已满' })).toContainText('坐满 9 人（真人与电脑玩家合计），无法入座');
    } finally {
      await cleanup(...ps);
    }
  });

  // AC13、AC20：超时自动弃牌；本手中离桌视为弃牌
  test('轮到的玩家限时用完被自动弃牌；本手中离桌已下注不退回', async ({ browser }) => {
    const ps: Player[] = [];
    try {
      for (let i = 0; i < 3; i++) ps.push(await newPlayer(browser));
      const id = await createRoom(ps[0], { game: 'poker' });
      await hook(ps[0].api, 'POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 0 });
      for (let i = 0; i < 3; i++) {
        if (i) await ps[i].api.post(`/api/rooms/${id}/join`, { data: {} });
        await ps[i].api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: i } });
      }
      await ps[0].page.goto(`/poker?room=${id}`);
      await expect(ps[0].page.getByRole('button', { name: '弃牌' })).toBeVisible({ timeout: 15000 });
      await hook(ps[0].api, 'POST', `/api/test/rooms/${id}/deadline`, { msFromNow: 500 });
      await expect(ps[0].page.locator('#toast')).toContainText('你已超时，被自动弃牌');
      // 座位 1（小盲）本手中离桌：已下的小盲不退回
      await ps[1].page.goto(`/poker?room=${id}`);
      await ps[1].page.getByRole('button', { name: '离桌' }).click();
      await ps[1].page.getByRole('button', { name: '离桌回大厅' }).click();
      await ps[1].page.waitForURL('**/lobby?game=poker');
      await expect.poll(async () => (await me(ps[1].api)).pokerChips).toBe(-5);
    } finally {
      await cleanup(...ps);
    }
  });
});

// LF-009、LF-011：9 人满桌摊牌时（手机与电脑宽度），公共牌与中央分池标签不伸出台面、不被座位压住
test.describe('满桌摊牌（手机与电脑宽度）', () => {
  test.skip(!hasHooks, '未注入 AIDH_SECRET_TEST_HOOKS_KEY，需要指定牌序与庄家');

  test('390 宽 9 人摊牌平分底池：分池标签在台面内，与座位框互不重叠', async ({ browser }) => {
    const ps: Player[] = [];
    try {
      ps.push(await newPlayer(browser, { viewport: { width: 390, height: 844 } }));
      for (let i = 1; i < 9; i++) ps.push(await newPlayer(browser));
      const id = await createRoom(ps[0], { game: 'poker' });
      // 公共牌 A K Q J 10 杂色：两人都是顺子，平分底池（标签最长的情形之一）
      const hole = ['2c', '3c', '4c', '5c', '6c', '7c', '8c', '9c', '2d', '3d', '4d', '5d', '6d', '7d', '8d', '9d', '2h', '3h'];
      await hook(ps[0].api, 'POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 0, deck: [...hole, '4h', 'As', 'Kd', 'Qc', '5h', 'Jh', '6h', 'Ts'] });
      for (let i = 0; i < 9; i++) {
        if (i) await ps[i].api.post(`/api/rooms/${id}/join`, { data: {} });
        await ps[i].api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: i } });
      }
      await expect.poll(async () => (await state(ps[0].api, id)).hand?.handNo, { timeout: 15000 }).toBe(1);
      // 庄家座位 1（下标 0），小盲 2、大盲 3；其余 7 人弃牌，小盲跟注、大盲过牌，之后都过牌到摊牌
      for (const s of [3, 4, 5, 6, 7, 8, 0]) await actApi(ps[s], id, 'fold');
      await actApi(ps[1], id, 'call');
      await actApi(ps[2], id, 'check');
      for (let k = 0; k < 3; k++) { await actApi(ps[1], id, 'check'); await actApi(ps[2], id, 'check'); }
      const page = ps[0].page;
      await page.goto(`/poker?room=${id}`);
      const pot = page.getByRole('region', { name: '底池' });
      await expect(pot).toContainText('底池 20');
      await expect(page.getByRole('region', { name: '座位 2', exact: true })).toContainText('顺子 · 赢 10');
      await expect(page.getByRole('region', { name: '座位 3', exact: true })).toContainText('顺子 · 赢 10');
      const labels = await pot.locator('span').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, text: e.textContent }; }));
      const seats = await page.locator('.seat .box').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
      const felt = await page.locator('#felt').evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right }; });
      expect(labels.length).toBeGreaterThan(0);
      expect(seats).toHaveLength(9);
      for (const lb of labels) {
        expect(lb.l, `标签“${lb.text}”左缘伸出台面`).toBeGreaterThanOrEqual(felt.l);
        expect(lb.r, `标签“${lb.text}”右缘伸出台面`).toBeLessThanOrEqual(felt.r);
        for (const s of seats) {
          const overlap = lb.l < s.r && s.l < lb.r && lb.t < s.b && s.t < lb.b;
          expect(overlap, `标签“${lb.text}”与座位框重叠`).toBe(false);
        }
      }
      expect(await page.locator('html').evaluate((e) => e.scrollWidth)).toBeLessThanOrEqual(390);
    } finally {
      await cleanup(...ps);
    }
  });
  // LF-009 第 2 轮核验：桌面宽度 9 人平分、多个分池时，分池标签折行把公共牌推到上方座位下面
  test('1440 宽 9 人全下平分、4 个分池：公共牌与分池标签在台面内，与座位框互不重叠', async ({ browser }) => {
    test.setTimeout(120_000);
    const ps: Player[] = [];
    try {
      ps.push(await newPlayer(browser, { viewport: { width: 1440, height: 900 } }));
      for (let i = 1; i < 9; i++) ps.push(await newPlayer(browser));
      const id = await createRoom(ps[0], { game: 'poker' });
      const play = async (handNo: number, choose: (seat: number) => string) => {
        await expect.poll(async () => (await state(ps[0].api, id)).hand?.handNo, { timeout: 20000 }).toBe(handNo);
        for (let n = 0; n < 60; n++) {
          const s = await state(ps[0].api, id);
          if (s.hand.result) return s;
          const seat = s.hand.toActSeat;
          await actApi(ps[seat], id, choose(seat));
        }
        throw new Error('一手牌没有结束');
      };
      // 第 1 手：除大盲外全部弃牌，使各人筹码不同
      await hook(ps[0].api, 'POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 8 });
      for (let i = 0; i < 9; i++) {
        if (i) await ps[i].api.post(`/api/rooms/${id}/join`, { data: {} });
        await ps[i].api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: i } });
      }
      await play(1, () => 'fold');
      // 第 2 手：座位 0/1/2 全下，其余弃牌
      await hook(ps[0].api, 'POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 1, deck: 'Kh 2c 4c 6c 4h 6h 4s Ah Qh Kd 3d 5d 7d 5h 7h 5s Ad Qd Tc 2s 8c Js Td 3h Th 9d'.split(' ') });
      await play(2, (seat) => (seat <= 2 ? 'allin' : 'fold'));
      // 第 3 手：9 人全下，公共牌 A K Q J 10，所有人平分
      const hole = ['2c', '3c', '4c', '5c', '6c', '7c', '8c', '9c', '2d', '3d', '4d', '5d', '6d', '7d', '8d', '9d', '2h', '3h'];
      await hook(ps[0].api, 'POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 2, deck: [...hole, '4h', 'As', 'Kd', 'Qh', '5h', 'Jc', '6h', 'Ts'] });
      const end = await play(3, () => 'allin');
      expect(end.hand.result.pots.length).toBeGreaterThanOrEqual(3);
      const page = ps[0].page;
      await page.goto(`/poker?room=${id}`);
      const pot = page.getByRole('region', { name: '底池' });
      await expect(pot).toContainText('主池');
      const box = (els: any[]) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, text: e.getAttribute('aria-label') || e.textContent }; });
      const labels = await pot.locator('span').evaluateAll(box);
      const board = await page.locator('.board-cards .pc-card').evaluateAll(box);
      const seats = await page.locator('.seat .box').evaluateAll(box);
      const felt = await page.locator('#felt').evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
      expect(seats).toHaveLength(9);
      expect(board).toHaveLength(5);
      for (const lb of [...labels, ...board]) {
        expect(lb.l, `“${lb.text}”左缘伸出台面`).toBeGreaterThanOrEqual(felt.l);
        expect(lb.r, `“${lb.text}”右缘伸出台面`).toBeLessThanOrEqual(felt.r);
        expect(lb.t, `“${lb.text}”上缘伸出台面`).toBeGreaterThanOrEqual(felt.t);
        expect(lb.b, `“${lb.text}”下缘伸出台面`).toBeLessThanOrEqual(felt.b);
        for (const s of seats) {
          const overlap = lb.l < s.r && s.l < lb.r && lb.t < s.b && s.t < lb.b;
          expect(overlap, `“${lb.text}”与座位框重叠`).toBe(false);
        }
      }
      // 分池标签不得互相重叠
      for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i], b = labels[j];
        expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b, `分池标签“${a.text}”与“${b.text}”重叠`).toBe(false);
      }
      expect(await page.locator('html').evaluate((e) => e.scrollWidth)).toBeLessThanOrEqual(1440);
    } finally {
      await cleanup(...ps);
    }
  });
});
