// 盲棋走法（FR-024～FR-030）：暗子按位置种类走（含正常限制），明子按真实种类走；
// 翻开的士、象不受九宫与河界限制；将帅仍在九宫；走后不能让本方被将或将帅照面。
import { GENERIC_NAME, colOf, inBoard, other, rowOf, sq, type Board, type Move, type Piece, type PieceType, type Side } from './types.js';

export type IllegalReason = 'NO_PIECE' | 'NOT_YOUR_PIECE' | 'HIDDEN_PATTERN' | 'PIECE_PATTERN' | 'OWN_PIECE' | 'SELF_CHECK';
export type CheckResult = { ok: true } | { ok: false; reason: IllegalReason; message: string };

/** 走法种类：暗子用位置种类，明子用真实种类 */
export function moveType(p: Piece): PieceType {
  return p.hidden ? p.posType : p.type;
}

function inPalace(side: Side, c: number, r: number): boolean {
  return c >= 3 && c <= 5 && (side === 'red' ? r <= 2 : r >= 7);
}
function crossed(side: Side, r: number): boolean {
  return side === 'red' ? r >= 5 : r <= 4;
}
function ownHalf(side: Side, r: number): boolean {
  return !crossed(side, r);
}

const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const HORSE = [[1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1], [2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0]];

/**
 * 按种类生成落点（不检查自杀）。includeOwn=true 时包含本方棋子所在格（用于攻击判定以外的错误归因）。
 * 攻击判定（attackOnly）与走子共用同一套几何规则。
 */
function geometry(b: Board, from: number, p: Piece): number[] {
  const t = moveType(p);
  const side = p.side;
  const c = colOf(from);
  const r = rowOf(from);
  const out: number[] = [];
  const add = (cc: number, rr: number) => {
    if (!inBoard(cc, rr)) return;
    const q = b[sq(cc, rr)];
    if (q && q.side === side) return;
    out.push(sq(cc, rr));
  };
  switch (t) {
    case 'king':
      for (const [dc, dr] of ORTHO) if (inPalace(side, c + dc, r + dr)) add(c + dc, r + dr);
      break;
    case 'advisor':
      for (const [dc, dr] of DIAG) {
        // 暗子（在开局士位）按正常士的走法：九宫内；翻开后全盘（FR-027）
        if (p.hidden && !inPalace(side, c + dc, r + dr)) continue;
        add(c + dc, r + dr);
      }
      break;
    case 'elephant':
      for (const [dc, dr] of DIAG) {
        const ec = c + dc, er = r + dr, tc = c + 2 * dc, tr = r + 2 * dr;
        if (!inBoard(tc, tr) || b[sq(ec, er)]) continue;
        if (p.hidden && !ownHalf(side, tr)) continue; // 暗子按正常象走法不过河
        add(tc, tr);
      }
      break;
    case 'horse':
      for (const [dc, dr, lc, lr] of HORSE) {
        const tc = c + dc, tr = r + dr;
        if (!inBoard(tc, tr) || b[sq(c + lc, r + lr)]) continue;
        add(tc, tr);
      }
      break;
    case 'chariot':
      for (const [dc, dr] of ORTHO) {
        let cc = c + dc, rr = r + dr;
        while (inBoard(cc, rr)) {
          const q = b[sq(cc, rr)];
          if (q) {
            if (q.side !== side) out.push(sq(cc, rr));
            break;
          }
          out.push(sq(cc, rr));
          cc += dc;
          rr += dr;
        }
      }
      break;
    case 'cannon':
      for (const [dc, dr] of ORTHO) {
        let cc = c + dc, rr = r + dr;
        let screen = false;
        while (inBoard(cc, rr)) {
          const q = b[sq(cc, rr)];
          if (!screen) {
            if (q) screen = true;
            else out.push(sq(cc, rr));
          } else if (q) {
            if (q.side !== side) out.push(sq(cc, rr));
            break;
          }
          cc += dc;
          rr += dr;
        }
      }
      break;
    case 'pawn': {
      const fwd = side === 'red' ? 1 : -1;
      add(c, r + fwd);
      if (crossed(side, r)) {
        add(c - 1, r);
        add(c + 1, r);
      }
      break;
    }
  }
  return out;
}

/** 伪合法落点（不检查走后是否被将），供电脑搜索用 */
export function pseudoTargets(b: Board, from: number): number[] {
  const p = b[from];
  return p ? geometry(b, from, p) : [];
}

/** 炮的“攻击格”：隔一子之后直到第一个棋子（含）为止的所有格 —— 用于将军判定 */
function cannonAttacks(b: Board, from: number, target: number): boolean {
  const c = colOf(from), r = rowOf(from), tc = colOf(target), tr = rowOf(target);
  if (c !== tc && r !== tr) return false;
  const dc = Math.sign(tc - c), dr = Math.sign(tr - r);
  let cc = c + dc, rr = r + dr, count = 0;
  while (cc !== tc || rr !== tr) {
    if (b[sq(cc, rr)]) count++;
    cc += dc;
    rr += dr;
  }
  return count === 1;
}

/** bySide 的棋子能否吃到 target 格（暗子按位置走法计算） */
export function attacked(b: Board, target: number, bySide: Side): boolean {
  for (let i = 0; i < 90; i++) {
    const p = b[i];
    if (!p || p.side !== bySide) continue;
    const t = moveType(p);
    if (t === 'cannon') {
      if (cannonAttacks(b, i, target)) return true;
      continue;
    }
    if (t === 'king') continue; // 将帅照面另行判断
    // 用一个假想的对方棋子占据 target，复用几何规则
    const saved = b[target];
    b[target] = { side: other(bySide), type: 'pawn', hidden: false, posType: 'pawn' };
    const hits = geometry(b, i, p).includes(target);
    b[target] = saved;
    if (hits) return true;
  }
  return false;
}

export function findKing(b: Board, side: Side): number {
  for (let i = 0; i < 90; i++) {
    const p = b[i];
    if (p && p.side === side && p.type === 'king') return i;
  }
  return -1;
}

export function kingsFacing(b: Board): boolean {
  const rk = findKing(b, 'red'), bk = findKing(b, 'black');
  if (rk < 0 || bk < 0 || colOf(rk) !== colOf(bk)) return false;
  const c = colOf(rk);
  for (let r = rowOf(rk) + 1; r < rowOf(bk); r++) if (b[sq(c, r)]) return false;
  return true;
}

export function inCheck(b: Board, side: Side): boolean {
  const k = findKing(b, side);
  if (k < 0) return true;
  return attacked(b, k, other(side));
}

function leavesSafe(b: Board, from: number, to: number): boolean {
  const p = b[from]!;
  const saved = b[to];
  b[to] = p;
  b[from] = null;
  const ok = !inCheck(b, p.side) && !kingsFacing(b);
  b[from] = p;
  b[to] = saved;
  return ok;
}

/** 某个棋子的全部合法落点 */
export function legalTargets(b: Board, from: number): number[] {
  const p = b[from];
  if (!p) return [];
  return geometry(b, from, p).filter((to) => leavesSafe(b, from, to));
}

export function allLegalMoves(b: Board, side: Side): Move[] {
  const out: Move[] = [];
  for (let i = 0; i < 90; i++) {
    const p = b[i];
    if (!p || p.side !== side) continue;
    for (const to of legalTargets(b, i)) out.push({ from: i, to });
  }
  return out;
}

/** 走法不符时给出具体原因（计划 §4.5 的 reason 与 message） */
function patternMessage(b: Board, from: number, to: number, p: Piece): string {
  const t = moveType(p);
  const name = GENERIC_NAME[t];
  const c = colOf(from), r = rowOf(from), tc = colOf(to), tr = rowOf(to);
  const dc = tc - c, dr = tr - r;
  if (t === 'horse' && ((Math.abs(dc) === 1 && Math.abs(dr) === 2) || (Math.abs(dc) === 2 && Math.abs(dr) === 1))) {
    return '马不能这样走（蹩马腿）';
  }
  if (t === 'elephant' && Math.abs(dc) === 2 && Math.abs(dr) === 2) {
    if (b[sq(c + dc / 2, r + dr / 2)]) return '象不能这样走（塞象眼）';
    return '象不能这样走';
  }
  if (t === 'cannon' && (dc === 0 || dr === 0) && b[to]) return '炮吃子必须隔一个棋子';
  if ((t === 'chariot' || t === 'cannon') && (dc === 0 || dr === 0)) return `${name}不能越过其他棋子`;
  if (t === 'pawn') {
    const fwd = p.side === 'red' ? 1 : -1;
    if (!crossed(p.side, r) && !(dc === 0 && dr === fwd)) return '兵没过河只能向前走';
    if (dr === -fwd) return '兵不能后退';
    return '兵每次只能走一步';
  }
  if (t === 'king') {
    if (Math.abs(dc) + Math.abs(dr) === 1) return '将帅不能走出九宫';
    return '将帅每次只能直走一步';
  }
  if (t === 'advisor') return '士只能斜走一步';
  if (t === 'horse') return '马只能走日字';
  if (t === 'elephant') return '象只能走田字';
  return `${name}只能直走`;
}

export function checkMove(b: Board, side: Side, from: number, to: number): CheckResult {
  const p = b[from];
  if (!p) return { ok: false, reason: 'NO_PIECE', message: '起点没有棋子' };
  if (p.side !== side) return { ok: false, reason: 'NOT_YOUR_PIECE', message: '只能走自己的棋子' };
  const target = b[to];
  if (target && target.side === side) return { ok: false, reason: 'OWN_PIECE', message: '不能吃自己的棋子' };
  if (from === to || !geometry(b, from, p).includes(to)) {
    if (p.hidden) {
      const n = GENERIC_NAME[p.posType];
      return { ok: false, reason: 'HIDDEN_PATTERN', message: `这枚暗子在${n}位上，只能按${n}的走法走` };
    }
    return { ok: false, reason: 'PIECE_PATTERN', message: patternMessage(b, from, to, p) };
  }
  if (!leavesSafe(b, from, to)) return { ok: false, reason: 'SELF_CHECK', message: '这样走后自己的将帅会被将，不能走' };
  return { ok: true };
}

export interface Applied {
  board: Board;
  /** 被吃的棋子（已翻开） */
  captured: Piece | null;
  /** 走动的暗子翻开后的真实种类；明子为 null */
  revealed: PieceType | null;
}

/** 执行走子（不检查合法性），返回新局面 */
export function applyMove(b: Board, from: number, to: number): Applied {
  const nb = b.map((p) => (p ? { ...p } : null));
  const p = nb[from]!;
  const cap = nb[to];
  const revealed = p.hidden ? p.type : null;
  p.hidden = false;
  nb[to] = p;
  nb[from] = null;
  return { board: nb, captured: cap ? { ...cap, hidden: false } : null, revealed };
}

/** 轮到 side 走：没有合法走法时被将为将死、否则困毙（FR-030） */
export function gameStatus(b: Board, side: Side): 'checkmate' | 'stalemate' | null {
  if (allLegalMoves(b, side).length > 0) return null;
  return inCheck(b, side) ? 'checkmate' : 'stalemate';
}
