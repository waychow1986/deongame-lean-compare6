import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const LOCK_ID = 7_310_042;

/** 按文件名顺序执行 migrations/*.sql，记录在 schema_migrations；咨询锁防止并发执行。 */
export async function migrate(pool: pg.Pool, dir = join(here, 'migrations')): Promise<string[]> {
  const client = await pool.connect();
  // pg-pool 取出连接时会摘掉自己的 error 监听；迁移中连接断开时 Client 发出的 error 事件
  // 没人监听会变成未捕获异常。这里只吞掉事件，错误本身仍经正在执行的 query() 的拒绝传出（IR-363）。
  const onClientError = () => undefined;
  client.on('error', onClientError);
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())',
    );
    const done = new Set((await client.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version as string));
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = readFileSync(join(dir, f), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations(version) VALUES ($1)', [f]);
        await client.query('COMMIT');
        applied.push(f);
      } catch (e) {
        // 连接已断时 ROLLBACK 也会失败，不能掩盖原始错误；服务端会自行回滚未提交的事务
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => undefined);
    client.removeListener('error', onClientError);
    client.release();
  }
  return applied;
}
