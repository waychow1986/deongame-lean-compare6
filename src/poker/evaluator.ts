// 七选五牌型评估（FR-042）：分数越大牌力越强；类别 × 15^5 + 依次的比较点数
import { rankOf } from './cards.js';

export const HAND_NAMES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺'];

function encode(cat: number, ranks: number[]): number {
  let v = cat;
  for (let i = 0; i < 5; i++) v = v * 15 + (ranks[i] ?? 0);
  return v;
}

export function evaluate5(cards: string[]): number {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const uniq = [...new Set(ranks)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks[0] === 14 && ranks[1] === 5) straightHigh = 5; // A2345
  }
  if (straightHigh && flush) return encode(8, [straightHigh]);
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const order = groups.map((g) => g[0]);
  if (groups[0][1] === 4) return encode(7, order);
  if (groups[0][1] === 3 && groups[1][1] === 2) return encode(6, order);
  if (flush) return encode(5, ranks);
  if (straightHigh) return encode(4, [straightHigh]);
  if (groups[0][1] === 3) return encode(3, order);
  if (groups[0][1] === 2 && groups[1][1] === 2) return encode(2, order);
  if (groups[0][1] === 2) return encode(1, order);
  return encode(0, ranks);
}

export function category(score: number): number {
  return Math.floor(score / 15 ** 5);
}

export function handName(score: number): string {
  const cat = category(score);
  if (cat === 8 && Math.floor(score / 15 ** 4) % 15 === 14) return '皇家同花顺';
  return HAND_NAMES[cat];
}

export function best7(cards: string[]): { score: number; name: string; best: string[] } {
  let best = -1;
  let bestCards: string[] = [];
  const n = cards.length;
  const idx = [0, 1, 2, 3, 4];
  const walk = (start: number, depth: number) => {
    if (depth === 5) {
      const pick = idx.map((i) => cards[i]);
      const s = evaluate5(pick);
      if (s > best) {
        best = s;
        bestCards = pick;
      }
      return;
    }
    for (let i = start; i <= n - (5 - depth); i++) {
      idx[depth] = i;
      walk(i + 1, depth + 1);
    }
  };
  walk(0, 0);
  return { score: best, name: handName(best), best: bestCards };
}
