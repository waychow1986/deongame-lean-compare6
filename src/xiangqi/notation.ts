// 着法记录文字（计划 §5.1）：中文纵线记法；暗子用位置种类，后接翻开种类；吃子写被吃种类。
import { GENERIC_NAME, TYPE_NAME, colOf, rowOf, type Board, type PieceType } from './types.js';

const CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** board 为走子前的局面 */
export function moveText(board: Board, from: number, to: number, revealed: PieceType | null, captured: PieceType | null): string {
  const p = board[from]!;
  const side = p.side;
  const t = p.hidden ? p.posType : p.type;
  const num = (n: number) => (side === 'red' ? CN[n] : String(n));
  const file = (i: number) => (side === 'red' ? 9 - colOf(i) : colOf(i) + 1);
  const fwd = side === 'red' ? 1 : -1;
  const dr = (rowOf(to) - rowOf(from)) * fwd;
  let action: string;
  let target: number;
  if (dr === 0) {
    action = '平';
    target = file(to);
  } else {
    action = dr > 0 ? '进' : '退';
    const diagonal = t === 'horse' || t === 'elephant' || t === 'advisor';
    target = diagonal ? file(to) : Math.abs(dr);
  }
  let s = `${side === 'red' ? '红' : '黑'}：${TYPE_NAME[side][t]}${num(file(from))}${action}${num(target)}`;
  if (p.hidden) s += `（暗子·${GENERIC_NAME[p.posType]}位，翻开为【${TYPE_NAME[side][revealed ?? p.type]}】）`;
  if (captured) s += `，吃【${TYPE_NAME[side === 'red' ? 'black' : 'red'][captured]}】`;
  return s;
}
