import { randomInt } from 'node:crypto';
import { START_LAYOUT, sq, type Board, type Piece, type PieceType, type Side } from './types.js';

/** 开局布子（FR-022、A-03）：将帅明摆；每方其余 15 子按方打乱（crypto.randomInt + Fisher-Yates）后盖在开局位置上。 */
export function newBoard(rand: (max: number) => number = (max) => randomInt(max)): Board {
  const b: Board = new Array(90).fill(null);
  for (const side of ['red', 'black'] as Side[]) {
    const kingSq = side === 'red' ? sq(4, 0) : sq(4, 9);
    b[kingSq] = { side, type: 'king', hidden: false, posType: 'king' };
    const types: PieceType[] = START_LAYOUT.map((p) => p.type);
    for (let i = types.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [types[i], types[j]] = [types[j], types[i]];
    }
    START_LAYOUT.forEach((p, k) => {
      const row = side === 'red' ? p.row : 9 - p.row;
      const piece: Piece = { side, type: types[k], hidden: true, posType: p.type };
      b[sq(p.col, row)] = piece;
    });
  }
  return b;
}

export function cloneBoard(b: Board): Board {
  return b.map((p) => (p ? { ...p } : null));
}
