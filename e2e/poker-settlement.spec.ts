// 德扑每手只记一次（AC16、LF-016）：用测试环境的“结算确认丢失”故障注入复现重试，账户只变化一次。
import { expect, test } from '@playwright/test';
import { cleanup, createRoom, hasHooks, hook, me, newPlayer, settlementFault, state, until, type Player } from './support/api.js';

const fmt = (n: number) => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');

test.skip(!hasHooks, '未注入 AIDH_SECRET_TEST_HOOKS_KEY，AC16 由集成测试的复现测试证明（计划 H1）');

test('结算写库提交后确认丢失一次：自动重试，结算框写明只记一次，账户筹码只变化一次', async ({ browser }) => {
  let a: Player | undefined, b: Player | undefined;
  try {
    a = await newPlayer(browser);
    b = await newPlayer(browser);
    const id = await createRoom(a, { game: 'poker' });
    // 单挑：庄家 0（a，小盲）先行动
    await hook(a.api, 'POST', `/api/test/poker/${id}/next-hand`, { buttonSeat: 0 });
    await b.api.post(`/api/rooms/${id}/join`, { data: {} });
    await a.api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: 0 } });
    await b.api.post(`/api/rooms/${id}/poker/sit`, { data: { seat: 1 } });
    const beforeA = (await me(a.api)).pokerChips;
    const beforeB = (await me(b.api)).pokerChips;
    await b.page.goto(`/poker?room=${id}`); // b 已经入座，不弹入座确认
    await expect(b.page.locator('#tNo')).toHaveText(`房间号 ${id}`);
    const s = await until(async () => {
      const x = await state(a!.api, id);
      return x.hand && !x.hand.result ? x : null;
    }, 20_000);
    await settlementFault(a.api, id, 1);
    // a 在页面外弃牌：a −5，b +5
    const r = await a.api.post(`/api/rooms/${id}/poker/action`, { data: { action: 'fold', actionSeq: s.hand.actionSeq } });
    expect(r.status()).toBe(200);
    const dlg = b.page.getByRole('dialog', { name: '本手结算' });
    await expect(dlg).toContainText('第 1 手');
    await expect(dlg.getByTestId('settle-once-note')).toHaveText('每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。');
    const fin = await until(async () => {
      const x = await state(b!.api, id);
      return x.hand?.result && x.hand.result.settlementAttempts >= 2 && !x.hand.result.settlementPending ? x : null;
    }, 20_000);
    const dB = fin.hand.result.deltas.find((d: any) => d.username === b!.name);
    expect(dB).toMatchObject({ delta: 5, applied: true, before: beforeB, after: beforeB + 5 });
    expect((await me(a.api)).pokerChips).toBe(beforeA - 5);
    expect((await me(b.api)).pokerChips).toBe(beforeB + 5);
    await expect(dlg.getByTestId('settle-account')).toContainText(fmt(beforeB + 5));
    await expect(dlg.getByTestId('settle-account')).not.toContainText('结算中');
    await expect(b.page.getByTestId('wallet-chips')).toHaveText(fmt(beforeB + 5));
    // 再等 6 秒（超过最长重试间隔），账户数值不变
    await b.page.waitForTimeout(6000);
    expect((await me(a.api)).pokerChips).toBe(beforeA - 5);
    expect((await me(b.api)).pokerChips).toBe(beforeB + 5);
  } finally {
    await cleanup(a, b);
  }
});
