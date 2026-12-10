// AC4：数据库可连接、但某个迁移文件的 SQL 执行出错 → 立即失败，不重试，不再次执行迁移（真实 PostgreSQL）。
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { readConfig } from '../../src/config.js';
import { migrate } from '../../src/db/migrate.js';
import { createPool } from '../../src/db/pool.js';
import { migrateOnStartup } from '../../src/db/startup.js';
import { createLogger } from '../../src/log.js';
import { createSchema, dropSchema } from './startup-helpers.js';

let cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await Promise.resolve(c()).catch(() => undefined);
  cleanups = [];
});

describe('启动期迁移：迁移 SQL 出错（AC4）', () => {
  it('立即以原始 SQL 错误失败，只执行一次迁移，不写重试日志，出错文件的改动不生效', async () => {
    const schema = await createSchema();
    cleanups.push(() => dropSchema(schema));
    const dir = mkdtempSync(join(tmpdir(), 'ir363-mig-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, '001_ok.sql'), 'CREATE TABLE ok_table (id INT PRIMARY KEY);');
    writeFileSync(join(dir, '002_bad.sql'), 'CREATE TABLE bad_table (id INT);\nSELECT * FROM table_that_does_not_exist;');
    const pool = createPool(readConfig().db, { schema });
    cleanups.push(() => pool.end());

    let calls = 0;
    const lines: string[] = [];
    const migrateFn = (p: pg.Pool, d?: string) => {
      calls++;
      return migrate(p, d);
    };
    const err = await migrateOnStartup(pool, { dir, migrateFn, logger: createLogger((l) => lines.push(l)) }).then(
      () => null,
      (e: unknown) => e as { code?: string },
    );

    expect(err).not.toBeNull();
    expect(err!.code).toBe('42P01');
    expect(calls).toBe(1);
    expect(lines.filter((l) => JSON.parse(l).level === 'warn')).toHaveLength(0);
    const versions = (await pool.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map((r) => r.version);
    expect(versions).toEqual(['001_ok.sql']);
    const t = await pool.query(`SELECT to_regclass('ok_table')::text AS ok, to_regclass('bad_table')::text AS bad`);
    expect(t.rows[0]).toEqual({ ok: 'ok_table', bad: null });
  });
});
