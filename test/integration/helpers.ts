import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createApp, type App, type AppOptions } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { migrate } from '../../src/db/migrate.js';
import { createPool } from '../../src/db/pool.js';
import { setLogger, createLogger } from '../../src/log.js';

export const TEST_KEY = 'integration-test-hooks-key-0123456789';

export interface TestEnv {
  app: App;
  base: string;
  pool: pg.Pool;
  schema: string;
  close(): Promise<void>;
}

/** 在 dev 实例中建临时模式 it_<随机>，进程内启动服务（随机端口），测完删除模式。 */
export async function startEnv(opts: Partial<AppOptions> = {}, wrap?: (p: pg.Pool) => pg.Pool): Promise<TestEnv> {
  if (!process.env.LOG_VERBOSE) setLogger(createLogger(() => undefined));
  const cfg = readConfig();
  const schema = 'it_' + randomBytes(6).toString('hex');
  const admin = createPool(cfg.db);
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.end();
  const pool = createPool(cfg.db, { schema });
  await migrate(pool);
  const app = createApp({ db: wrap ? wrap(pool) : pool, testHooksKey: TEST_KEY, ...opts });
  const port = await app.listen(0, '127.0.0.1');
  return {
    app,
    base: `http://127.0.0.1:${port}`,
    pool,
    schema,
    async close() {
      await app.close();
      await pool.end();
      const a = createPool(cfg.db);
      await a.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await a.end();
    },
  };
}

export interface ApiResult {
  status: number;
  body: any;
  headers: Headers;
}

/** 带 Cookie 的简单客户端（每个实例代表一个浏览器）。 */
export class Client {
  cookie = '';
  constructor(public base: string) {}

  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<ApiResult> {
    const h: Record<string, string> = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(this.base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const first = c.split(';')[0];
      const [k, v] = [first.slice(0, first.indexOf('=')), first.slice(first.indexOf('=') + 1)];
      if (k === 'dg_session') this.cookie = v ? `dg_session=${v}` : '';
    }
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }
  get(path: string) {
    return this.req('GET', path);
  }
  post(path: string, body: unknown = {}) {
    return this.req('POST', path, body);
  }
  hook(method: string, path: string, body?: unknown) {
    return this.req(method, path, body ?? (method === 'GET' || method === 'DELETE' ? undefined : {}), { 'x-test-hooks-key': TEST_KEY });
  }
}

let counter = 0;
export function uname(prefix = 't_'): string {
  counter++;
  return (prefix + randomBytes(4).toString('hex') + counter.toString(36)).slice(0, 16);
}

export async function registered(base: string, name = uname()): Promise<Client & { name: string; id: number }> {
  const c = new Client(base) as Client & { name: string; id: number };
  const r = await c.post('/api/auth/register', { username: name, password: 'secret123', confirmPassword: 'secret123' });
  if (r.status !== 201) throw new Error('注册失败 ' + JSON.stringify(r.body));
  c.name = name;
  c.id = r.body.user.id;
  return c;
}

export async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 5000, step = 50): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('等待超时');
    await new Promise((r) => setTimeout(r, step));
  }
}

export interface FaultyPool extends pg.Pool {
  /** 让接下来 n 次涉及 poker_chips 的事务在 COMMIT 成功之后抛错（模拟“已提交但没收到确认”） */
  failPokerCommitAfterSuccess(n?: number): void;
  /** 已经注入过的“提交后抛错”次数 */
  injected(): number;
  /** 象棋结算：打开后，涉及 xiangqi_score 的事务在接触数据库时失败（模拟数据库不可用），直到关闭 */
  xiangqiOutage(on: boolean): void;
  /** 象棋结算：让接下来 n 次涉及 xiangqi_score 的事务在 COMMIT 成功之后抛错（模拟确认丢失） */
  failXiangqiCommitAfterSuccess(n?: number): void;
  /** 象棋结算：已注入的失败次数（不可用 + 确认丢失） */
  xiangqiInjected(): number;
}

/** 包装连接池：只影响 pool.connect() 取出的连接上的事务，pool.query 原样透传。 */
export function faultyPool(pool: pg.Pool): FaultyPool {
  let remaining = 0;
  let injected = 0;
  let xqOutage = false;
  let xqRemaining = 0;
  let xqInjected = 0;
  const wrapClient = (c: pg.PoolClient): pg.PoolClient => {
    let touched = false;
    let xqTouched = false;
    return new Proxy(c, {
      get(target, prop, recv) {
        if (prop === 'query') {
          return async (...args: any[]) => {
            const text = typeof args[0] === 'string' ? args[0] : args[0]?.text ?? '';
            if (/^\s*BEGIN/i.test(text)) {
              touched = false;
              xqTouched = false;
            }
            if (/poker_chips/i.test(text) && /UPDATE/i.test(text)) touched = true;
            if (/xiangqi_score/i.test(text)) {
              if (xqOutage) {
                xqInjected++;
                throw new Error('simulated database outage');
              }
              if (/UPDATE/i.test(text)) xqTouched = true;
            }
            const out = await (target.query as any)(...args);
            if (/^\s*COMMIT/i.test(text) && touched && remaining > 0) {
              remaining--;
              injected++;
              touched = false;
              throw new Error('simulated ack loss after COMMIT');
            }
            if (/^\s*COMMIT/i.test(text) && xqTouched && xqRemaining > 0) {
              xqRemaining--;
              xqInjected++;
              xqTouched = false;
              throw new Error('simulated ack loss after COMMIT');
            }
            return out;
          };
        }
        const v = Reflect.get(target, prop, recv);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
  };
  return new Proxy(pool, {
    get(target, prop, recv) {
      if (prop === 'failPokerCommitAfterSuccess') return (n = 1) => { remaining += n; };
      if (prop === 'injected') return () => injected;
      if (prop === 'xiangqiOutage') return (on: boolean) => { xqOutage = on; };
      if (prop === 'failXiangqiCommitAfterSuccess') return (n = 1) => { xqRemaining += n; };
      if (prop === 'xiangqiInjected') return () => xqInjected;
      if (prop === 'connect') {
        return async (...args: any[]) => {
          if (args.length) return (target.connect as any)(...args);
          return wrapClient(await target.connect());
        };
      }
      const v = Reflect.get(target, prop, recv);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  }) as FaultyPool;
}
