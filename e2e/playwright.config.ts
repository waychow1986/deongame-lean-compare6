import { ensureLocalPlaywright } from './support/bootstrap.js';

// 全新检出（没有 node_modules）时先安装依赖并改由本地 Playwright 执行，见 support/bootstrap.ts。
ensureLocalPlaywright();
const { defineConfig, devices } = await import('@playwright/test');

// 访问地址取 AIDH_SERVICE_DEONGAME_URL（本机运行时可设为 http://localhost:8080）
const baseURL = process.env.AIDH_SERVICE_DEONGAME_URL || 'http://localhost:8080';

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  workers: 4,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: '../test-results',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    locale: 'zh-CN',
    viewport: { width: 1366, height: 900 },
    trace: 'off',
    screenshot: 'only-on-failure',
    ignoreHTTPSErrors: false,
  },
});
