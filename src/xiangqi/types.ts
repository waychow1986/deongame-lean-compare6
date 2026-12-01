// 棋子、坐标（ICCS：列 a～i、行 0～9，红方底线为 0）与走子
export type Side = 'red' | 'black';
export type PieceType = 'king' | 'advisor' | 'elephant' | 'horse' | 'chariot' | 'cannon' | 'pawn';

export interface Piece {
  side: Side;
  /** 真实种类（暗子的真实种类只在服务端） */
  type: PieceType;
  hidden: boolean;
  /** 开局位置的种类（暗子按它走） */
  posType: PieceType;
}

/** 90 格，下标 = row * 9 + col */
export type Board = (Piece | null)[];

export interface Move {
  from: number;
  to: number;
}

export const FILES = 'abcdefghi';

export function sq(col: number, row: number): number {
  return row * 9 + col;
}
export function colOf(i: number): number {
  return i % 9;
}
export function rowOf(i: number): number {
  return Math.floor(i / 9);
}
export function inBoard(col: number, row: number): boolean {
  return col >= 0 && col < 9 && row >= 0 && row < 10;
}
export function toName(i: number): string {
  return FILES[colOf(i)] + rowOf(i);
}
export function fromName(s: unknown): number | null {
  if (typeof s !== 'string' || !/^[a-i][0-9]$/.test(s)) return null;
  return sq(FILES.indexOf(s[0]), Number(s[1]));
}
export function other(side: Side): Side {
  return side === 'red' ? 'black' : 'red';
}

export const TYPE_NAME: Record<Side, Record<PieceType, string>> = {
  red: { king: '帅', advisor: '仕', elephant: '相', horse: '马', chariot: '车', cannon: '炮', pawn: '兵' },
  black: { king: '将', advisor: '士', elephant: '象', horse: '马', chariot: '车', cannon: '炮', pawn: '卒' },
};

/** 不分红黑的通称（用于提示文字） */
export const GENERIC_NAME: Record<PieceType, string> = {
  king: '将', advisor: '士', elephant: '象', horse: '马', chariot: '车', cannon: '炮', pawn: '兵',
};

/** 标准开局位置（红方视角；黑方为对称行 9 - row） */
export const START_LAYOUT: { col: number; row: number; type: PieceType }[] = [
  { col: 0, row: 0, type: 'chariot' }, { col: 8, row: 0, type: 'chariot' },
  { col: 1, row: 0, type: 'horse' }, { col: 7, row: 0, type: 'horse' },
  { col: 2, row: 0, type: 'elephant' }, { col: 6, row: 0, type: 'elephant' },
  { col: 3, row: 0, type: 'advisor' }, { col: 5, row: 0, type: 'advisor' },
  { col: 1, row: 2, type: 'cannon' }, { col: 7, row: 2, type: 'cannon' },
  { col: 0, row: 3, type: 'pawn' }, { col: 2, row: 3, type: 'pawn' }, { col: 4, row: 3, type: 'pawn' },
  { col: 6, row: 3, type: 'pawn' }, { col: 8, row: 3, type: 'pawn' },
];

/** 某方某格是否为开局位置，返回该位置的种类 */
export function startPosType(side: Side, i: number): PieceType | null {
  const col = colOf(i);
  const row = side === 'red' ? rowOf(i) : 9 - rowOf(i);
  if (col === 4 && row === 0) return 'king';
  const p = START_LAYOUT.find((s) => s.col === col && s.row === row);
  return p ? p.type : null;
}
