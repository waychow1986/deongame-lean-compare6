// 让端到端命令在“只有已提交文件、没有 node_modules”的全新检出上也能直接运行。
//
// 平台执行冒烟命令（例如 `npx playwright test -c e2e/playwright.config.ts e2e/x.spec.ts`）时
// 不先安装依赖；这时 npx 会落到镜像里全局安装的 playwright，它解析不到本仓库的
// `@playwright/test`，加载配置即失败（ERR_MODULE_NOT_FOUND）。
//
// 这里在加载配置时检查本地依赖：缺失则 `npm ci` 安装（同一检出里并发执行的命令用目录锁
// 串行化，只装一次），再用本地的 Playwright CLI 以相同参数重新执行本条命令，并以它的
// 退出码结束当前进程。本地依赖已存在时什么都不做。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const localPackage = join(repoRoot, 'node_modules', '@playwright', 'test', 'package.json');
const localCli = join(repoRoot, 'node_modules', '@playwright', 'test', 'cli.js');
const lockDir = join(repoRoot, '.e2e-install.lock');
const LOCK_STALE_MS = 10 * 60_000;

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function installOnce(): void {
  for (;;) {
    if (existsSync(localPackage) && !existsSync(lockDir)) return;
    try {
      mkdirSync(lockDir);
    } catch {
      // 另一条命令正在安装：等它完成；锁过旧（安装进程已不在）则清掉重来。
      try {
        if (Date.now() - statSync(lockDir).mtimeMs > LOCK_STALE_MS) rmSync(lockDir, { recursive: true, force: true });
      } catch {
        /* 锁刚被释放 */
      }
      sleep(1000);
      continue;
    }
    try {
      if (existsSync(localPackage)) return;
      const r = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: repoRoot, stdio: 'inherit' });
      if (r.status !== 0) {
        console.error(`端到端依赖安装失败（npm ci 退出码 ${r.status ?? r.signal}）`);
        process.exit(r.status ?? 1);
      }
      return;
    } finally {
      rmSync(lockDir, { recursive: true, force: true });
    }
  }
}

export function ensureLocalPlaywright(): void {
  if (existsSync(localPackage) && !existsSync(lockDir)) return;
  installOnce();
  // 当前进程是全局的 playwright：改由本地 CLI 以相同参数执行，避免两份 Playwright 实例混用。
  const r = spawnSync(process.execPath, [localCli, ...process.argv.slice(2)], { cwd: process.cwd(), stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
