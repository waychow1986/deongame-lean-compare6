import { randomInt } from 'node:crypto';

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

export function fullDeck(): string[] {
  const out: string[] = [];
  for (const r of RANKS) for (const s of SUITS) out.push(r + s);
  return out;
}

export function isCard(x: unknown): x is string {
  return typeof x === 'string' && x.length === 2 && RANKS.includes(x[0]) && SUITS.includes(x[1]);
}

export function rankOf(c: string): number {
  return RANKS.indexOf(c[0]) + 2;
}

/** 洗牌（crypto.randomInt + Fisher-Yates） */
export function shuffled(): string[] {
  const d = fullDeck();
  for (let i = d.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

/** 指定牌堆前缀，其余随机（造数入口用） */
export function deckWithPrefix(prefix: string[]): string[] {
  const rest = shuffled().filter((c) => !prefix.includes(c));
  return [...prefix, ...rest];
}

const SUIT_CN: Record<string, string> = { s: '黑桃', h: '红桃', d: '方块', c: '梅花' };
const RANK_CN: Record<string, string> = { T: '10' };
export function cardName(c: string): string {
  return SUIT_CN[c[1]] + ' ' + (RANK_CN[c[0]] ?? c[0]);
}
