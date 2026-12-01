// 德扑每手结算的持续重试（计划 R2、§5.1、§9；FR-048、A-11）。
// 每次重试都用同一个 handId，由数据库中的结算记录保证不重复计入（R1），因此可以放心地一直重试。
import type { Clock } from '../clock.js';
import { log } from '../log.js';

export const BASE_BACKOFF_MS = 200;
export const MAX_BACKOFF_MS = 5000;

/** 第 k 次失败后等待的毫秒数：200 × 2^(k−1)，最长 5 秒 */
export function backoffMs(k: number): number {
  return Math.min(BASE_BACKOFF_MS * 2 ** Math.min(k - 1, 30), MAX_BACKOFF_MS);
}

export interface RetryContext {
  roomId: string;
  handNo: number;
  /** 每次尝试写库前回调（参数为第几次尝试，从 1 起） */
  onAttempt?: (attempt: number) => void;
}

/** 失败后按退避间隔重试，直到成功；不设次数上限。第一次失败写 error，之后的失败写 warn，恢复后写 info。 */
export async function settleWithRetry<T>(fn: (attempt: number) => Promise<T>, clock: Clock, ctx: RetryContext): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    ctx.onAttempt?.(attempt);
    try {
      const out = await fn(attempt);
      if (attempt > 1) log.info('德扑结算重试成功', { event: 'settlement_recovered', roomId: ctx.roomId, handNo: ctx.handNo, attempt });
      return out;
    } catch (err) {
      const summary = err instanceof Error ? err.message : String(err);
      if (attempt === 1) {
        log.error('德扑筹码结算写库失败，将自动重试', { event: 'settlement_failed', roomId: ctx.roomId, handNo: ctx.handNo, attempt, error: summary });
      } else {
        log.warn('德扑筹码结算重试失败', { event: 'settlement_retry', roomId: ctx.roomId, handNo: ctx.handNo, attempt, error: summary });
      }
      await new Promise<void>((resolve) => clock.setTimeout(resolve, backoffMs(attempt)));
    }
  }
}
