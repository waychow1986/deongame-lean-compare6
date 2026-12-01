// 其他和棋与胜负（FR-032、A-04；实现口径见计划 §5.1）：
// 同一局面第 3 次出现时，循环中只有一方每步都在将军则将军方负（长将），否则判和；
// 连续 120 步没有吃子也没有翻开暗子判和；双方都只剩将帅判和。
import type { Board, Side } from './types.js';

export type DrawReason = 'perpetual_check' | 'repetition' | 'move_limit' | 'bare_kings';
export interface DrawResult {
  winner: Side | null;
  reason: DrawReason;
}

export const MOVE_LIMIT = 120;

export function positionKey(b: Board, turn: Side): string {
  let s = turn[0];
  for (const p of b) s += p ? (p.side === 'red' ? 'R' : 'B') + (p.hidden ? 'h' + p.posType[0] + p.posType[1] : p.type[0] + p.type[1]) : '.';
  return s;
}

interface Entry {
  key: string;
  /** 走出这一步的一方（初始局面为 null） */
  mover: Side | null;
  check: boolean;
}

export class DrawTracker {
  private history: Entry[] = [];
  noProgress = 0;

  start(b: Board, turn: Side): void {
    this.history = [{ key: positionKey(b, turn), mover: null, check: false }];
    this.noProgress = 0;
  }

  /**
   * 记录一步之后的局面。turn：下一步轮到谁；mover：刚走的一方；gaveCheck：这一步是否将军；
   * irreversible：这一步有吃子或翻开（之后的局面不会与之前重复）。
   */
  record(b: Board, turn: Side, mover: Side, gaveCheck: boolean, irreversible: boolean): DrawResult | null {
    let pieces = 0;
    for (const p of b) if (p) pieces++;
    if (pieces === 2) return { winner: null, reason: 'bare_kings' };
    const key = positionKey(b, turn);
    if (irreversible) {
      this.history = [];
      this.noProgress = 0;
    } else this.noProgress++;
    this.history.push({ key, mover, check: gaveCheck });
    const idx: number[] = [];
    this.history.forEach((e, i) => e.key === key && idx.push(i));
    if (idx.length >= 3) {
      const cycle = this.history.slice(idx[0] + 1);
      const all = (side: Side) => {
        const ms = cycle.filter((e) => e.mover === side);
        return ms.length > 0 && ms.every((e) => e.check);
      };
      const red = all('red');
      const black = all('black');
      if (red && !black) return { winner: 'black', reason: 'perpetual_check' };
      if (black && !red) return { winner: 'red', reason: 'perpetual_check' };
      return { winner: null, reason: 'repetition' };
    }
    if (this.noProgress >= MOVE_LIMIT) return { winner: null, reason: 'move_limit' };
    return null;
  }
}
