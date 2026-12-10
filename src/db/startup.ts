// 启动期迁移：数据库暂时不可达（连接类错误）时，在总时限内按递增间隔重试连接与迁移（IR-363）。
// 非连接类错误（认证失败、库不存在、权限不足、SQL 执行出错等）立即失败，不重试。
import type pg from 'pg';
import { log, type Logger } from '../log.js';
import { migrate } from './migrate.js';

/** 总时限：超过它仍连不上才放弃（意图 Q1 的人工回答：120 秒）。 */
export const STARTUP_RETRY_TOTAL_MS = 120_000;
/** 相邻两次尝试的开始时刻间隔，用尽后一直取最后一个值。 */
export const STARTUP_RETRY_INTERVALS_MS = [1_000, 2_000, 4_000, 8_000, 15_000];

export interface StartupRetryOptions {
  /** 传给 migrate()，缺省为构建产物中的 migrations */
  dir?: string;
  totalMs?: number;
  intervalsMs?: number[];
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  migrateFn?: (pool: pg.Pool, dir?: string) => Promise<string[]>;
  logger?: Logger;
}

const NODE_CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ENETDOWN',
  'EPIPE',
  'ECONNABORTED',
  'ENOTFOUND',
  'EAI_AGAIN',
]);
// 57P01 admin_shutdown、57P02 crash_shutdown、57P03 cannot_connect_now（数据库正在启动/重启）
const PG_CONNECTION_CODES = new Set(['57P01', '57P02', '57P03']);
const PG_CONNECTION_MESSAGES = [
  /^Connection terminated/,
  /^timeout exceeded when trying to connect/,
  /^Client has encountered a connection error and is not queryable/,
];

/** 是否为“尚未能与数据库建立或保持连接”的错误；判定不了的按非连接类处理。 */
export function isConnectionError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  if (err instanceof AggregateError && err.errors.some((e) => isConnectionError(e))) return true;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string') {
    if (NODE_CONNECTION_CODES.has(code) || PG_CONNECTION_CODES.has(code)) return true;
    if (/^08[0-9A-Z]{3}$/.test(code)) return true; // SQLSTATE 08 类：connection exception
  }
  const message = (err as { message?: unknown }).message;
  return typeof message === 'string' && PG_CONNECTION_MESSAGES.some((re) => re.test(message));
}

/** 只取错误码与消息，不带出连接配置等其他字段（日志不得含口令）。 */
function reasonOf(err: unknown): { code?: string; message: string } {
  let e = err as { code?: unknown; message?: unknown } | null;
  if (err instanceof AggregateError && !err.message && err.errors.length > 0) e = err.errors[0];
  const out: { code?: string; message: string } = { message: typeof e?.message === 'string' ? e.message : String(err) };
  if (typeof e?.code === 'string') out.code = e.code;
  return out;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 执行迁移；连接类错误在总时限内按递增间隔重试，每次失败写一条 warn。
 * 间隔按“尝试开始时刻”排，且不小于上一个实际间隔，因此相邻尝试的间隔逐次不减少。
 * 最终失败时抛出最后一次的原始错误，由调用方写 fatal 并退出。
 */
export async function migrateOnStartup(pool: pg.Pool, opts: StartupRetryOptions = {}): Promise<string[]> {
  const totalMs = opts.totalMs ?? STARTUP_RETRY_TOTAL_MS;
  const intervals = opts.intervalsMs ?? STARTUP_RETRY_INTERVALS_MS;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? defaultSleep;
  const migrateFn = opts.migrateFn ?? migrate;
  const logger = opts.logger ?? log;

  const t0 = now();
  const deadline = t0 + totalMs;
  let prevStart: number | null = null;
  for (let attempt = 1; ; attempt++) {
    const start = now();
    try {
      return await migrateFn(pool, opts.dir);
    } catch (err) {
      if (!isConnectionError(err)) throw err;
      if (now() >= deadline) throw err;
      let planned = intervals[Math.min(attempt - 1, intervals.length - 1)];
      if (prevStart !== null) planned = Math.max(planned, start - prevStart);
      const next = Math.min(start + planned, deadline);
      const delayMs = Math.max(0, next - now());
      logger.warn(`数据库暂时连不上，第 ${attempt} 次重试将在 ${delayMs} 毫秒后进行`, {
        event: 'migrate_retry',
        retry: attempt,
        delayMs,
        elapsedMs: now() - t0,
        reason: reasonOf(err),
      });
      prevStart = start;
      await sleep(delayMs);
    }
  }
}
