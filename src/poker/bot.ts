// 德扑电脑玩家的决策（计划 §5.3、R6；FR-064，一种策略水平）。
// 决策函数只接收电脑玩家自己能看到的信息：自己的底牌、已发出的公共牌、底池、需跟注额与可选动作范围。
import { rankOf } from './cards.js';
import { best7 } from './evaluator.js';
import { BIG_BLIND, options, type ActionKind, type Hand, type Options, type Phase } from './hand.js';

export interface BotView {
  hole: [string, string];
  board: string[];
  phase: Phase;
  /** 底池总额（含本轮已下的注） */
  pot: number;
  toCall: number;
  stack: number;
  bigBlind: number;
  options: Options;
}

export interface BotDecision {
  action: ActionKind;
  amount?: number;
}

/** 从一手牌中取出轮到的电脑玩家能看到的信息（只复制需要的字段，不带出牌桌、牌堆或别人的底牌） */
export function botView(h: Hand, seat: number): BotView {
  const p = h.players.find((x) => x.seat === seat);
  const o = options(h, seat);
  if (!p || !o) throw new Error('不是这名玩家行动');
  return {
    hole: [p.hole[0], p.hole[1]],
    board: [...h.board],
    phase: h.phase,
    pot: h.players.reduce((a, x) => a + x.committed, 0),
    toCall: Math.max(0, h.currentBet - p.bet),
    stack: p.stack,
    bigBlind: BIG_BLIND,
    options: { ...o },
  };
}

type Tier = 'strong' | 'medium' | 'weak';

const CATEGORY_BASE = 15 ** 5;

function tierOf(v: BotView): Tier {
  if (v.board.length === 0) {
    const [a, b] = v.hole.map(rankOf).sort((x, y) => y - x);
    const suited = v.hole[0][1] === v.hole[1][1];
    let score = a + b / 2;
    if (a === b) score += 14 + a;
    if (suited) score += 2;
    if (a - b === 1) score += 1.5;
    if (score >= 30 || (a === b && a >= 9)) return 'strong';
    if (score >= 17 || a === b || a === 14) return 'medium';
    return 'weak';
  }
  const cat = Math.floor(best7([...v.hole, ...v.board]).score / CATEGORY_BASE);
  if (cat >= 2) return 'strong';
  if (cat === 1) return 'medium';
  return 'weak';
}

/** 加注到（或下注）的总额：底池的 1/2～1 倍，限制在允许范围内；达到上限时用全下 */
function sized(v: BotView, rnd: () => number): BotDecision {
  const o = v.options;
  const want = Math.round(v.pot * (0.5 + rnd() * 0.5)) + (o.canRaise ? v.toCall : 0);
  const amount = Math.min(o.maxRaiseTo, Math.max(o.minRaiseTo, want));
  if (amount >= o.maxRaiseTo) return { action: 'allin' };
  return { action: o.canBet ? 'bet' : 'raise', amount };
}

function passive(v: BotView): BotDecision {
  const o = v.options;
  if (o.canCheck) return { action: 'check' };
  return { action: 'fold' };
}

function call(v: BotView): BotDecision {
  const o = v.options;
  if (o.canCheck) return { action: 'check' };
  return { action: 'call' };
}

export function decideBot(v: BotView, rnd: () => number = Math.random): BotDecision {
  const o = v.options;
  const tier = tierOf(v);
  const canAggress = (o.canBet || o.canRaise) && v.stack > 0;
  if (tier === 'strong') {
    if (canAggress) return sized(v, rnd);
    return call(v);
  }
  if (tier === 'medium') {
    if (o.canCheck) return { action: 'check' };
    if (v.toCall <= v.pot / 2) return call(v);
    return { action: 'fold' };
  }
  // 弱牌
  if (o.canCheck) {
    if (o.canBet && rnd() < 0.1) {
      if (o.minRaiseTo >= o.maxRaiseTo) return { action: 'allin' };
      return { action: 'bet', amount: o.minRaiseTo };
    }
    return { action: 'check' };
  }
  if (v.toCall <= 2 * v.bigBlind && rnd() < 0.3) return call(v);
  return passive(v);
}
