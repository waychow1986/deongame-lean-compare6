import type { Board, PieceType, Side } from '../../src/xiangqi/types.js';
import { fromName, startPosType } from '../../src/xiangqi/types.js';

export interface Spec {
  sq: string;
  side: Side;
  type: PieceType;
  hidden?: boolean;
}

/** 由列表摆出局面；暗子的位置种类取它所在开局位置的种类 */
export function B(list: Spec[]): Board {
  const b: Board = new Array(90).fill(null);
  for (const p of list) {
    const i = fromName(p.sq)!;
    const posType = p.hidden ? startPosType(p.side, i) : p.type;
    if (!posType) throw new Error('暗子不在开局位置 ' + p.sq);
    b[i] = { side: p.side, type: p.type, hidden: !!p.hidden, posType };
  }
  return b;
}

export const n = (s: string) => fromName(s)!;
