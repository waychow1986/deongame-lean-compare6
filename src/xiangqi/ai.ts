// 电脑对手（计划 §5.2）：只用公开信息；α-β 剪枝 + 吃子延伸，迭代加深到 3 层，节点数上限 20,000。
import { randomInt } from 'node:crypto';
import { allLegalMoves, applyMove, attacked, findKing, gameStatus, kingsFacing, moveType, pseudoTargets as targetsOf } from './rules.js';
import { START_LAYOUT, colOf, other, rowOf, type Board, type Move, type Piece, type PieceType, type Side } from './types.js';

const VALUE: Record<PieceType, number> = { king: 0, chariot: 90, cannon: 45, horse: 40, elephant: 20, advisor: 20, pawn: 10 };
const MATE = 100_000;

export interface AiOptions {
  nodeLimit?: number;
  maxDepth?: number;
  rand?: (max: number) => number;
}

/** 去掉暗子真实种类：暗子一律按位置种类处理，保证不读取隐藏信息 */
function publicView(b: Board): Board {
  return b.map((p) => (p ? (p.hidden ? { side: p.side, type: p.posType, hidden: true, posType: p.posType } : { ...p }) : null));
}

/** 各方尚未翻开的棋子的平均子力（由开局 15 子减去已翻开、已被吃的种类算出，对双方公开） */
function hiddenAverages(b: Board, captured: Record<Side, PieceType[]>): Record<Side, number> {
  const out = { red: 0, black: 0 } as Record<Side, number>;
  for (const side of ['red', 'black'] as Side[]) {
    const pool = new Map<PieceType, number>();
    for (const s of START_LAYOUT) pool.set(s.type, (pool.get(s.type) ?? 0) + 1);
    for (const p of b) if (p && p.side === side && !p.hidden && p.type !== 'king') pool.set(p.type, (pool.get(p.type) ?? 0) - 1);
    for (const t of captured[side] ?? []) pool.set(t, (pool.get(t) ?? 0) - 1);
    let sum = 0, cnt = 0;
    for (const [t, c] of pool) if (c > 0) {
      sum += VALUE[t] * c;
      cnt += c;
    }
    out[side] = cnt ? sum / cnt : 30;
  }
  return out;
}

function pieceValue(p: Piece, i: number, avg: Record<Side, number>, wasHidden: Set<Piece>): number {
  if (p.hidden || wasHidden.has(p)) return avg[p.side];
  let v = VALUE[p.type];
  if (p.type === 'pawn' && (p.side === 'red' ? rowOf(i) >= 5 : rowOf(i) <= 4)) v += 10 + (Math.abs(colOf(i) - 4) <= 2 ? 2 : 0);
  if (p.type === 'horse' || p.type === 'chariot' || p.type === 'cannon') v += 2 - Math.abs(colOf(i) - 4) * 0.3;
  return v;
}

export function chooseMove(board: Board, side: Side, captured: Record<Side, PieceType[]>, opts: AiOptions = {}): Move | null {
  const rand = opts.rand ?? ((max: number) => randomInt(max));
  const nodeLimit = opts.nodeLimit ?? 20_000;
  const maxDepth = opts.maxDepth ?? 3;
  const root = publicView(board);
  const avg = hiddenAverages(board, captured);
  // 搜索中走过的暗子仍按平均子力估值（搜索不知道它会翻开成什么）
  const wasHidden = new Set<Piece>();
  const rootMoves = allLegalMoves(root, side);
  if (rootMoves.length === 0) return null;

  // 一步杀必杀
  const mates = rootMoves.filter((m) => gameStatus(applyMove(root, m.from, m.to).board, other(side)) === 'checkmate');
  if (mates.length) return pick(mates, rand);

  let nodes = 0;
  let aborted = false;

  const evaluate = (b: Board, s: Side): number => {
    let score = 0;
    for (let i = 0; i < 90; i++) {
      const p = b[i];
      if (!p) continue;
      const v = pieceValue(p, i, avg, wasHidden);
      score += p.side === s ? v : -v;
    }
    return score;
  };

  const pseudo = (b: Board, s: Side, capturesOnly: boolean): Move[] => {
    const out: Move[] = [];
    for (const m of allPseudo(b, s)) if (!capturesOnly || b[m.to]) out.push(m);
    // 吃子优先（MVV-LVA）
    out.sort((x, y) => (b[y.to] ? VALUE[moveType(b[y.to]!)] * 10 - VALUE[moveType(b[y.from]!)] : 0) - (b[x.to] ? VALUE[moveType(b[x.to]!)] * 10 - VALUE[moveType(b[x.from]!)] : 0));
    return out;
  };

  const search = (b: Board, s: Side, depth: number, alpha: number, beta: number, ply: number, qdepth: number): number => {
    nodes++;
    if (nodes > nodeLimit) {
      aborted = true;
      return 0;
    }
    const quiet = depth <= 0;
    if (quiet) {
      const stand = evaluate(b, s);
      if (stand >= beta || qdepth <= 0) return stand;
      if (stand > alpha) alpha = stand;
    }
    let any = false;
    const moves = pseudo(b, s, quiet);
    for (const m of moves) {
      const p = b[m.from]!;
      const cap = b[m.to];
      const hid = p.hidden;
      b[m.to] = p;
      b[m.from] = null;
      const k = findKing(b, s);
      if (k < 0 || attacked(b, k, other(s)) || kingsFacing(b)) {
        b[m.from] = p;
        b[m.to] = cap;
        continue;
      }
      any = true;
      if (hid) {
        p.hidden = false;
        wasHidden.add(p);
      }
      const v = -search(b, other(s), depth - 1, -beta, -alpha, ply + 1, quiet ? qdepth - 1 : 3);
      if (hid) {
        p.hidden = true;
        wasHidden.delete(p);
      }
      b[m.from] = p;
      b[m.to] = cap;
      if (aborted) return 0;
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    if (!any && !quiet) {
      // 没有合法走法：将死或困毙，都判负
      return -MATE + ply;
    }
    return alpha;
  };

  let best: Move[] = rootMoves;
  for (let depth = 1; depth <= maxDepth; depth++) {
    const scored: { m: Move; v: number }[] = [];
    let alpha = -Infinity;
    // 上一层的最好着先搜
    const ordered = [...best, ...rootMoves.filter((m) => !best.includes(m))];
    for (const m of ordered) {
      const b = root.map((p) => p) as Board;
      const p = b[m.from]!;
      const np = { ...p, hidden: false };
      if (p.hidden) wasHidden.add(np);
      b[m.to] = np;
      b[m.from] = null;
      const v = -search(b, other(side), depth - 1, -Infinity, -(alpha - 1), 1, 3);
      wasHidden.delete(np);
      if (aborted) break;
      scored.push({ m, v });
      if (v > alpha) alpha = v;
    }
    if (aborted && scored.length === 0) break;
    const top = Math.max(...scored.map((x) => x.v));
    const candidates = scored.filter((x) => x.v >= top - 0.5).map((x) => x.m);
    if (aborted) {
      // 当前层没搜完：只在已搜过且不差于上一层最好着时采用
      if (candidates.length) best = candidates;
      break;
    }
    best = candidates;
  }
  return pick(best, rand);
}

function pick<T>(arr: T[], rand: (max: number) => number): T {
  return arr[rand(arr.length)];
}

/** 伪合法着法（不检查自杀），供搜索用 */
function allPseudo(b: Board, s: Side): Move[] {
  const out: Move[] = [];
  for (let i = 0; i < 90; i++) {
    const p = b[i];
    if (!p || p.side !== s) continue;
    for (const to of targetsOf(b, i)) out.push({ from: i, to });
  }
  return out;
}
