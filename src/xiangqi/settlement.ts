// 联机象棋每局结算的持续重试（编码计划 K3、K4、K9、§5.1；FR-017、FR-018、FR-024、AC6、AC7、AC9）。
// 每次尝试都用同一个 gameId，由数据库中的结算记录保证不重复计入（K2），因此服务不重启就一直重试、不放弃。
import type { Clock } from '../clock.js';
import type { BalanceEntry, XiangqiGameSettlement } from '../db/users.js';
import { log } from '../log.js';
import { backoffMs } from '../poker/settlement.js';

export type XiangqiAttempt = (input: XiangqiGameSettlement, opts: { afterCommit?: () => void }) => Promise<BalanceEntry[]>;

export interface SettleCallbacks {
  /** 每次尝试写库前回调（参数为第几次尝试，从 1 起） */
  onAttempt(n: number): void;
  /** 第一次失败后，后台重试成功时回调一次 */
  onApplied(rows: BalanceEntry[]): void;
}

export interface XiangqiFault {
  outage: boolean;
  ackLoss: number;
}

interface PendingGame {
  input: XiangqiGameSettlement;
  attempts: number;
  cb: SettleCallbacks;
}

const ids = (i: XiangqiGameSettlement) => ({ roomId: i.roomId, gameId: i.gameId, gameNo: i.gameNo, winnerId: i.winnerId, loserId: i.loserId });
const summary = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** 登记所有“已分出胜负、尚未确认计入”的联机对局，负责首次尝试与之后的后台重试。 */
export class XiangqiSettler {
  private pending = new Map<string, PendingGame>();
  private faults = new Map<string, XiangqiFault>();
  private stopped = false;

  constructor(private attempt: XiangqiAttempt, private clock: Clock) {}

  /** 返回第一次尝试的结果：成功为确认值；失败为 null（已转入后台重试，计入后调用 cb.onApplied） */
  async settle(input: XiangqiGameSettlement, cb: SettleCallbacks): Promise<BalanceEntry[] | null> {
    const p: PendingGame = { input, attempts: 0, cb };
    this.pending.set(input.gameId, p);
    try {
      const rows = await this.tryOnce(p);
      this.pending.delete(input.gameId);
      return rows;
    } catch (err) {
      log.error('象棋积分结算写库失败，将自动重试', { event: 'xiangqi_settlement_failed', ...ids(input), attempt: p.attempts, error: summary(err) });
      void this.retry(p);
      return null;
    }
  }

  private async tryOnce(p: PendingGame): Promise<BalanceEntry[]> {
    p.attempts++;
    p.cb.onAttempt(p.attempts);
    const f = this.faults.get(p.input.roomId);
    if (f?.outage) throw new Error('simulated database outage');
    let afterCommit: (() => void) | undefined;
    if (f && f.ackLoss > 0) {
      f.ackLoss--;
      afterCommit = () => {
        throw new Error('simulated ack loss');
      };
    }
    return this.attempt(p.input, { afterCommit });
  }

  private async retry(p: PendingGame): Promise<void> {
    for (;;) {
      await new Promise<void>((resolve) => this.clock.setTimeout(resolve, backoffMs(p.attempts)));
      if (this.stopped || this.pending.get(p.input.gameId) !== p) return;
      try {
        const rows = await this.tryOnce(p);
        this.pending.delete(p.input.gameId);
        log.info('象棋积分结算重试成功', { event: 'xiangqi_settlement_recovered', ...ids(p.input), attempt: p.attempts });
        try {
          p.cb.onApplied(rows);
        } catch (err) {
          log.error('象棋结算回调出错', { event: 'xiangqi_settlement_callback_error', ...ids(p.input), err });
        }
        return;
      } catch (err) {
        log.warn('象棋积分结算重试失败', { event: 'xiangqi_settlement_retry', ...ids(p.input), attempt: p.attempts, error: summary(err) });
      }
    }
  }

  /** 只在测试环境由造数入口调用（K9） */
  setFault(roomId: string, f: { outage?: boolean; ackLoss?: number }): XiangqiFault {
    const cur = this.faults.get(roomId) ?? { outage: false, ackLoss: 0 };
    if (f.outage !== undefined) cur.outage = f.outage;
    if (f.ackLoss !== undefined) cur.ackLoss = f.ackLoss;
    this.faults.set(roomId, cur);
    return { ...cur };
  }

  clearFault(roomId: string): void {
    this.faults.delete(roomId);
  }

  faultOf(roomId: string): XiangqiFault {
    const f = this.faults.get(roomId);
    return f ? { ...f } : { outage: false, ackLoss: 0 };
  }

  pendingCount(roomId?: string): number {
    if (roomId === undefined) return this.pending.size;
    let n = 0;
    for (const p of this.pending.values()) if (p.input.roomId === roomId) n++;
    return n;
  }

  /** 服务退出或崩溃前调用：对每个未计入的对局写一条 error（xiangqi_settlement_lost）并停止后台重试；可重复调用。 */
  reportUnsettled(reason: 'shutdown' | 'crash'): void {
    this.stopped = true;
    for (const p of this.pending.values()) {
      log.error('象棋对局积分未计入（服务退出前数据库仍不可用），请按 gameId 在 xiangqi_game_settlements 中核实后人工处理', {
        event: 'xiangqi_settlement_lost',
        ...ids(p.input),
        attempts: p.attempts,
        reason,
      });
    }
    this.pending.clear();
  }
}
