import { createApp, type App } from './app.js';
import { ConfigError, readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { migrateOnStartup } from './db/startup.js';
import { log } from './log.js';

let app: App | null = null;

async function main(): Promise<void> {
  let cfg;
  try {
    cfg = readConfig();
  } catch (err) {
    log.fatal(err instanceof ConfigError ? err.message : '读取配置失败', { event: 'config_error' });
    process.exit(1);
  }
  const pool = createPool(cfg.db);
  try {
    const applied = await migrateOnStartup(pool);
    log.info('数据库迁移完成', { event: 'migrated', applied });
  } catch (err) {
    log.fatal('数据库迁移失败', { event: 'migrate_failed', err });
    process.exit(1);
  }
  const a = createApp({ db: pool, testHooksKey: cfg.testHooksKey });
  app = a;
  const port = await a.listen(cfg.port, '0.0.0.0');
  log.info('服务已启动', { event: 'started', port, testHooks: cfg.testHooksKey !== null });

  const shutdown = async (signal: string) => {
    log.info('正在退出', { event: 'shutdown', signal });
    const t = setTimeout(() => process.exit(0), 5000);
    t.unref();
    // app.close() → rooms.stop() 对仍未计入的象棋对局写 xiangqi_settlement_lost（AC9）
    await a.close().catch(() => undefined);
    await pool.end().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

process.on('uncaughtException', (err) => {
  log.fatal('未捕获的异常', { event: 'uncaught_exception', err });
  try {
    app?.ctx.rooms.settler.reportUnsettled('crash');
  } catch {
    // 退出前尽力记录，失败也要退出
  }
  process.exit(1);
});
process.on('unhandledRejection', (err) => {
  log.error('未处理的 Promise 拒绝', { event: 'unhandled_rejection', err: err instanceof Error ? err : String(err) });
});

void main();
