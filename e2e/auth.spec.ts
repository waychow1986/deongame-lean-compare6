import { expect, test } from '@playwright/test';
import { PASSWORD, cleanup, newPlayer, uname, type Player } from './support/api.js';

// AC1、AC15、FR-001～FR-005
test('注册后直接进入大厅，顶栏积分 1000、筹码 0；退出后再登录数值不变', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const name = uname();
  const p: Player = { name, ctx, page, api: ctx.request };
  try {
    await page.goto('/register');
    await page.getByLabel('用户名').fill(name);
    await page.getByLabel('密码', { exact: true }).fill(PASSWORD);
    await page.getByLabel('确认密码').fill(PASSWORD);
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page.getByText('注册成功')).toBeVisible();
    await page.waitForURL('**/lobby', { timeout: 8000 });
    await expect(page.getByTestId('wallet-score')).toHaveText('1000');
    await expect(page.getByTestId('wallet-chips')).toHaveText('0');
    await page.getByRole('button', { name: '个人信息' }).click();
    await page.getByRole('button', { name: '退出登录' }).click();
    await page.waitForURL('**/login?reason=logout');
    await expect(page.getByText('你已退出登录')).toBeVisible();
    await page.getByLabel('用户名').fill(name);
    await page.getByLabel('密码').fill(PASSWORD);
    await page.getByRole('button', { name: '登录' }).click();
    await page.waitForURL('**/lobby');
    await expect(page.getByTestId('wallet-score')).toHaveText('1000');
  } finally {
    await cleanup(p);
  }
});

test('错误的密码被拒绝，留在登录页并提示', async ({ browser }) => {
  const p = await newPlayer(browser);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    await page.goto('/login');
    await page.getByLabel('用户名').fill(p.name);
    await page.getByLabel('密码').fill('wrong-password');
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByRole('alert')).toContainText('用户名或密码错误');
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/lobby');
    await expect(page).toHaveURL(/\/login$/);
  } finally {
    await ctx.close();
    await cleanup(p);
  }
});

test('格式不符与重复的用户名注册被拒', async ({ browser }) => {
  const p = await newPlayer(browser);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  try {
    await page.goto('/register');
    await page.getByLabel('用户名').fill('a!');
    await page.getByLabel('密码', { exact: true }).fill('123');
    await page.getByLabel('确认密码').fill('456');
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page.getByText('用户名需为 3～16 位中文、字母、数字或下划线')).toBeVisible();
    await expect(page.getByText('密码需为 6～32 位')).toBeVisible();
    await page.getByLabel('用户名').fill(p.name);
    await page.getByLabel('密码', { exact: true }).fill(PASSWORD);
    await page.getByLabel('确认密码').fill(PASSWORD);
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page.getByText('该用户名已被注册，换一个试试')).toBeVisible();
    await expect(page).toHaveURL(/\/register$/);
  } finally {
    await ctx.close();
    await cleanup(p);
  }
});
