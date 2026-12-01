import pg from 'pg';
import type { DbConfig } from '../config.js';
import { log } from '../log.js';

export type Db = pg.Pool;

export function createPool(cfg: DbConfig, opts: { schema?: string } = {}): pg.Pool {
  const pool = new pg.Pool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    // sslmode=require：加密但不校验证书（与 libpq 的 require 语义一致）
    ssl: cfg.ssl ? { rejectUnauthorized: false } : false,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    options: opts.schema ? `-c search_path=${opts.schema}` : undefined,
  });
  pool.on('error', (err) => log.error('数据库连接异常', { event: 'db_pool_error', err }));
  return pool;
}

export async function dbHealthy(pool: pg.Pool, timeoutMs = 2000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const q = pool.query('SELECT 1');
    const t = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error('timeout')), timeoutMs);
    });
    await Promise.race([q, t]);
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
