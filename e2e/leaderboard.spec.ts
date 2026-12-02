// AC1～AC5、LF-001～LF-004：大厅象棋积分排行榜（编码计划 §6.1、§7.4、§8.1）
// 本文件在一个 worker 中顺序执行：自建账号的积分放在“当前榜首积分 + 1000”以上的专用区间，名次可确定；
// 其他用例文件的账号都在 1000 附近，不受影响也不影响这里。
import { expect, test, type APIRequestContext, type Page, type PlaywrightWorkerArgs } from '@playwright/test';
import { MATE_IN_ONE, PASSWORD, cleanup, hasHooks, hook, leaderboard, me, newPlayer, setScore, uname, type Player } from './support/api.js';

test.describe.configure({ mode: 'serial' });

const BASE = process.env.AIDH_SERVICE_DEONGAME_URL || 'http://localhost:8080';
const table = (p: Page) => p.getByRole('table', { name: '象棋积分排行榜' });
const rows = (p: Page) => table(p).locator('tbody tr');

interface Acc { name: string; api: APIRequestContext }

/** 本文件建过的批量账号（失败时也能清理） */
const created: Acc[] = [];

/** 经公开注册接口批量建号（每批 8 个并发），并用造数入口设定积分；返回顺序与 scores 相同 */
async function bulk(pw: PlaywrightWorkerArgs['playwright'], scores: number[]): Promise<Acc[]> {
  const out: Acc[] = [];
  for (let i = 0; i < scores.length; i += 8) {
    const part = await Promise.all(scores.slice(i, i + 8).map(async (s) => {
      const api = await pw.request.newContext({ baseURL: BASE });
      const name = uname();
      const r = await api.post('/api/auth/register', { data: { username: name, password: PASSWORD, confirmPassword: PASSWORD } });
      if (r.status() !== 201) throw new Error('注册失败 ' + r.status());
      const acc = { name, api };
      created.push(acc);
      await setScore(api, name, s);
      return acc;
    }));
    out.push(...part);
  }
  return out;
}
async function dropAll(accs: Acc[]) {
  const all = [...new Set([...accs, ...created.splice(0)])];
  for (const a of all) {
    try {
      const m = await (await a.api.get('/api/me')).json();
      if (m.activeRoom) await a.api.post(`/api/rooms/${m.activeRoom.roomId}/leave`, { data: {} });
      if (hasHooks) await hook(a.api, 'DELETE', `/api/test/users/${a.name}`);
    } catch {
      // 清理失败不影响用例结论
    }
    await a.api.dispose().catch(() => undefined);
  }
}
/** 专用区间起点：当前榜首积分 + 1000（残留账号只会更低） */
async function rangeBase(api: APIRequestContext): Promise<number> {
  const lb = await leaderboard(api);
  return (lb.entries.length ? lb.entries[0].xiangqiScore : 1000) + 1000;
}
/** 用浏览器打开大厅排行榜页签 */
async function openLb(p: Page) {
  await p.goto('/lobby');
  await p.getByRole('tab', { name: '积分排行榜' }).click();
  await expect(p.getByTestId('lb-updated')).toBeVisible();
}

// AC1、LF-001、LF-002（不依赖造数入口）
test('新注册账号打开排行榜：标题、说明、更新时间、三列表头；“我的名次”显示 1000 分且与顶栏一致；德州扑克下没有排行榜页签', async ({ browser }) => {
  let n: Player | undefined;
  try {
    n = await newPlayer(browser);
    const p = n.page;
    await p.goto('/lobby');
    const tabs = p.getByRole('tablist', { name: '大厅内容' });
    await expect(tabs.getByRole('tab', { name: '房间列表' })).toHaveAttribute('aria-selected', 'true');
    await tabs.getByRole('tab', { name: '积分排行榜' }).click();
    await expect(tabs.getByRole('tab', { name: '积分排行榜' })).toHaveAttribute('aria-selected', 'true');
    const panel = p.getByRole('tabpanel', { name: '积分排行榜' });
    await expect(panel.getByRole('heading', { name: '象棋积分排行榜' })).toBeVisible();
    await expect(panel).toContainText('积分最高的前 100 名 · 积分相同名次并列 · 只算联机对局，和电脑下的不算');
    await expect(p.getByTestId('lb-updated')).toHaveText(/^更新于 \d{2}:\d{2}$/);
    await expect(panel.getByRole('button', { name: '刷新排行榜' })).toBeVisible();
    await expect(table(p).getByRole('columnheader')).toHaveText(['名次', '玩家', '象棋积分']);
    const bar = p.getByRole('region', { name: '我的名次' });
    await expect(bar).toContainText(n.name);
    await expect(bar).toContainText('1000 分');
    await expect(p.getByTestId('wallet-score')).toHaveText('1000');
    const lb = await leaderboard(n.api);
    expect(lb.me).toMatchObject({ username: n.name, xiangqiScore: 1000 });
    await expect(bar).toContainText(`第 ${lb.me.rank} 名`);
    // 选中德州扑克：没有排行榜页签，回到房间列表
    await p.getByRole('button', { name: '德州扑克' }).click();
    await expect(tabs.getByRole('tab', { name: '积分排行榜' })).toBeHidden();
    await expect(tabs.getByRole('tab', { name: '房间列表' })).toHaveAttribute('aria-selected', 'true');
    // 侧栏链接：从德州扑克直接切到象棋排行榜
    await p.getByRole('link', { name: '查看象棋积分排行榜' }).click();
    await expect(tabs.getByRole('tab', { name: '积分排行榜' })).toHaveAttribute('aria-selected', 'true');
    await expect(p.getByRole('button', { name: '中国象棋 · 盲棋' })).toHaveAttribute('aria-pressed', 'true');
    await expect(p.getByTestId('lb-updated')).toBeVisible();
  } finally {
    await cleanup(n);
  }
});

test.describe('需要造数入口的名次布置', () => {
  test.skip(!hasHooks, '未注入 AIDH_SECRET_TEST_HOOKS_KEY：名次布置需要造数入口，由集成测试 test/integration/leaderboard.test.ts 证明（计划 H1）');

  // AC1、AC3、LF-002、LF-003
  test('同分并列跳号（+30、+20、+20、+10 → 1、2 并列、2 并列、4）；本人行高亮带“我”，积分等于顶栏；“定位到我”', async ({ browser, playwright }) => {
    let a: Player | undefined;
    let accs: Acc[] = [];
    try {
      a = await newPlayer(browser);
      const base = await rangeBase(a.api);
      accs = await bulk(playwright, [base + 30, base + 20, base + 10]);
      await setScore(a.api, a.name, base + 20);
      await openLb(a.page);
      const r = rows(a.page);
      const names = [accs[0].name, ...[accs[1].name, a.name].sort(), accs[2].name];
      for (let i = 0; i < 4; i++) {
        await expect(r.nth(i).locator('td').nth(1)).toContainText(names[i]);
      }
      await expect(r.nth(0).locator('td').first()).toHaveText('1');
      await expect(r.nth(1).locator('td').first()).toHaveText('2并列');
      await expect(r.nth(2).locator('td').first()).toHaveText('2并列');
      await expect(r.nth(3).locator('td').first()).toHaveText('4');
      await expect(r.nth(0).locator('td').last()).toHaveText(String(base + 30));
      const mine = a.page.getByTestId('lb-me-row');
      await expect(mine).toContainText(a.name);
      await expect(mine).toContainText('我');
      await expect(mine.locator('td').last()).toHaveText(String(base + 20));
      await expect(a.page.getByTestId('wallet-score')).toHaveText(String(base + 20));
      const bar = a.page.getByRole('region', { name: '我的名次' });
      await expect(bar).toContainText('第 2 名');
      await bar.getByRole('button', { name: '定位到我' }).click();
      await expect(mine).toBeInViewport();
    } finally {
      await dropAll(accs);
      await cleanup(a);
    }
  });

  // AC2、AC4、LF-003、LF-004
  test('103 个账号：只列名次 ≤ 100 的 102 行，第 100 名 3 人并列与同分提示；第 103 名在榜单下方看到自己的名次', async ({ browser, playwright }) => {
    test.setTimeout(240_000);
    let low: Player | undefined;
    let accs: Acc[] = [];
    try {
      low = await newPlayer(browser);
      const base = await rangeBase(low.api);
      const scores: number[] = [];
      for (let i = 0; i < 99; i++) scores.push(base + 1000 - i * 5); // 最低为 base + 510
      scores.push(base + 500, base + 500, base + 500);
      accs = await bulk(playwright, scores);
      await setScore(low.api, low.name, base + 495);
      await openLb(low.page);
      await expect(rows(low.page)).toHaveCount(102);
      const tail = rows(low.page);
      for (const i of [99, 100, 101]) {
        await expect(tail.nth(i).locator('td').first()).toHaveText('100并列');
        await expect(tail.nth(i).locator('td').last()).toHaveText(String(base + 500));
      }
      await expect(table(low.page)).not.toContainText(low.name);
      await expect(low.page.getByTestId('lb-tie-notice')).toContainText('第 100 名有 3 人同分');
      const bar = low.page.getByRole('region', { name: '我的名次' });
      await expect(bar).toContainText('第 103 名');
      await expect(bar).toContainText(low.name);
      await expect(bar).toContainText(`${base + 495} 分`);
      await expect(bar).toContainText('未进入前 100 名');
      await expect(bar.getByRole('button', { name: '定位到我' })).toHaveCount(0);
      // 手机宽度：不出现横向滚动；列表滚动时表头仍可见
      await low.page.setViewportSize({ width: 390, height: 844 });
      await openLb(low.page);
      await expect(rows(low.page)).toHaveCount(102);
      expect(await low.page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);
      await low.page.locator('.lb-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await expect(table(low.page).getByRole('columnheader', { name: '名次' })).toBeInViewport();
    } finally {
      await dropAll(accs);
      await cleanup(low);
    }
  });

  // AC5
  test('人机对局赢了：积分与名次不变；联机分出胜负：赢家 +10、输家 −10，名次按新积分重算', async ({ browser }) => {
    let h: Player | undefined, w: Player | undefined, l: Player | undefined;
    try {
      h = await newPlayer(browser);
      w = await newPlayer(browser);
      l = await newPlayer(browser);
      const base = await rangeBase(h.api);
      await setScore(h.api, h.name, base + 205);
      await setScore(w.api, w.name, base + 200);
      await setScore(l.api, l.name, base + 100);
      await openLb(h.page);
      await expect(h.page.getByTestId('lb-me-row').locator('td').first()).toHaveText('1');
      // 人机对局：一步杀赢电脑
      const aid = (await (await h.api.post('/api/rooms', { data: { game: 'xiangqi', mode: 'ai' } })).json()).room.id;
      await hook(h.api, 'POST', `/api/test/xiangqi/${aid}/position`, { turn: 'red', pieces: MATE_IN_ONE });
      const g = (await (await h.api.get(`/api/rooms/${aid}/state`)).json()).room.game;
      expect((await h.api.post(`/api/rooms/${aid}/xiangqi/move`, { data: { from: 'a0', to: 'a9', moveNo: g.moveNo } })).status()).toBe(200);
      expect((await (await h.api.get(`/api/rooms/${aid}/state`)).json()).room.game.result.winner).toBe('red');
      await h.api.post(`/api/rooms/${aid}/leave`, { data: {} });
      await h.page.getByRole('button', { name: '刷新排行榜' }).click();
      await expect(h.page.getByTestId('lb-me-row').locator('td').first()).toHaveText('1');
      await expect(h.page.getByTestId('lb-me-row').locator('td').last()).toHaveText(String(base + 205));
      expect((await me(h.api)).xiangqiScore).toBe(base + 205);
      // 联机对局：一步杀
      const id = (await (await w.api.post('/api/rooms', { data: { game: 'xiangqi', mode: 'online' } })).json()).room.id;
      await l.api.post(`/api/rooms/${id}/join`, { data: {} });
      await w.api.post(`/api/rooms/${id}/xiangqi/ready`, { data: { ready: true } });
      await l.api.post(`/api/rooms/${id}/xiangqi/ready`, { data: { ready: true } });
      const s = (await (await w.api.get(`/api/rooms/${id}/state`)).json()).room;
      const red = s.mySide === 'red' ? w : l;
      const black = red === w ? l : w;
      await hook(red.api, 'POST', `/api/test/xiangqi/${id}/position`, { turn: 'red', pieces: MATE_IN_ONE });
      const g2 = (await (await red.api.get(`/api/rooms/${id}/state`)).json()).room.game;
      expect((await red.api.post(`/api/rooms/${id}/xiangqi/move`, { data: { from: 'a0', to: 'a9', moveNo: g2.moveNo } })).status()).toBe(200);
      await red.api.post(`/api/rooms/${id}/leave`, { data: {} });
      await black.api.post(`/api/rooms/${id}/leave`, { data: {} });
      const rs = red === w ? base + 210 : base + 110;
      const bs = black === l ? base + 90 : base + 190;
      // 专用区间内名次 = 区间中积分比他高的账号数 + 1
      const all = [[h.name, base + 205], [red.name, rs], [black.name, bs]] as [string, number][];
      const rankOf = (x: number) => all.filter((y) => y[1] > x).length + 1;
      for (const [p, score] of [[red, rs], [black, bs]] as [Player, number][]) {
        await openLb(p.page);
        const row = p.page.getByTestId('lb-me-row');
        await expect(row.locator('td').last()).toHaveText(String(score));
        await expect(row.locator('td').first()).toHaveText(String(rankOf(score)));
        await expect(p.page.getByTestId('wallet-score')).toHaveText(String(score));
      }
      await h.page.getByRole('button', { name: '刷新排行榜' }).click();
      await expect(h.page.getByTestId('lb-me-row').locator('td').first()).toHaveText(String(rankOf(base + 205)));
    } finally {
      await cleanup(h, w, l);
    }
  });
});
