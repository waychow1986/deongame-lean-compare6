// AC15、FR-064：电脑玩家的行动都符合规则；只用自己能看到的信息（计划 §5.3、R6）。
import { describe, expect, it } from 'vitest';
import { shuffled } from '../../src/poker/cards.js';
import { botView, decideBot, type BotView } from '../../src/poker/bot.js';
import { act, startHand, type Hand, type SeatIn } from '../../src/poker/hand.js';

/** 可复现的伪随机数 */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function botSeats(n: number, stacks: (i: number) => number): SeatIn[] {
  // 9 个座位中随机挑 n 个，模拟真实牌桌的座位号
  return Array.from({ length: n }, (_, i) => ({ seat: i * Math.floor(9 / n), userId: null, botNo: i + 1, username: `电脑 ${i + 1}`, stack: stacks(i) }));
}

function playOut(h: Hand, rnd: () => number, stopAfter = Infinity): number {
  let steps = 0;
  while (!h.result && h.toAct !== null && steps < stopAfter) {
    const seat = h.toAct;
    const d = decideBot(botView(h, seat), rnd);
    act(h, seat, d.action, d.amount); // 不合规则时 act 会抛 HandError，测试即失败
    steps++;
  }
  return steps;
}

describe('电脑玩家决策（FR-064）', () => {
  it('随机 5,000 个局面：decideBot 的输出都能被 act() 接受', () => {
    const rnd = rng(42);
    let checked = 0;
    for (let k = 0; k < 5000; k++) {
      const n = 2 + Math.floor(rnd() * 8);
      const stacks = (i: number) => (rnd() < 0.3 ? 1 + Math.floor(rnd() * 60) : 1000 + i * Math.floor(rnd() * 200));
      const h = startHand(botSeats(n, stacks), 0, shuffled());
      // 先按随机次数推进到一个中间局面，再检查下一步
      playOut(h, rnd, Math.floor(rnd() * 12));
      if (h.result || h.toAct === null) continue;
      const seat = h.toAct;
      const d = decideBot(botView(h, seat), rnd);
      expect(() => act(h, seat, d.action, d.amount)).not.toThrow();
      checked++;
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it('只有电脑玩家参与的 2～9 人局自动打 2,000 手：每手都能结束，Σdelta = 0', () => {
    const rnd = rng(7);
    for (let k = 0; k < 2000; k++) {
      const n = 2 + (k % 8);
      const ss = botSeats(n, () => 1000);
      const h = startHand(ss, ss[k % n].seat, shuffled());
      playOut(h, rnd);
      expect(h.result, `第 ${k} 手没有结束`).not.toBeNull();
      expect(h.result!.deltas.reduce((a, d) => a + d.delta, 0)).toBe(0);
      expect(h.result!.deltas.every((d) => d.userId === null && d.botNo !== null)).toBe(true);
    }
  });

  it('传给决策函数的信息只有自己的两张底牌、公共牌与下注信息，没有别人的底牌和牌堆', () => {
    const h = startHand(botSeats(4, () => 1000), 0, shuffled());
    const seat = h.toAct!;
    const v: BotView = botView(h, seat);
    expect(Object.keys(v).sort()).toEqual(['bigBlind', 'board', 'hole', 'options', 'phase', 'pot', 'stack', 'toCall'].sort());
    const mine = h.players.find((p) => p.seat === seat)!.hole;
    expect(v.hole).toEqual(mine);
    const text = JSON.stringify(v);
    for (const p of h.players) if (p.seat !== seat) for (const c of p.hole) expect(text).not.toContain(c);
    for (const c of h.deck.slice(h.deckPos)) expect(text).not.toContain(`"${c}"`);
  });

  it('强牌下注或加注、金额在允许范围内；弱牌面对大注弃牌；可以过牌时不弃牌', () => {
    const base = { phase: 'preflop' as const, pot: 15, bigBlind: 10, stack: 990, board: [] as string[] };
    const strong = decideBot({ ...base, hole: ['As', 'Ah'], toCall: 10, options: { canFold: true, canCheck: false, callAmount: 10, canBet: false, canRaise: true, minRaiseTo: 20, maxRaiseTo: 1000 } }, () => 0.5);
    expect(strong.action).toBe('raise');
    expect(strong.amount).toBeGreaterThanOrEqual(20);
    expect(strong.amount).toBeLessThanOrEqual(1000);
    const weak = decideBot({ ...base, hole: ['7c', '2d'], pot: 600, toCall: 500, options: { canFold: true, canCheck: false, callAmount: 500, canBet: false, canRaise: true, minRaiseTo: 1000, maxRaiseTo: 1000 } }, () => 0.01);
    expect(weak.action).toBe('fold');
    const free = decideBot({ ...base, hole: ['7c', '2d'], toCall: 0, options: { canFold: true, canCheck: true, callAmount: 0, canBet: false, canRaise: true, minRaiseTo: 20, maxRaiseTo: 1000 } }, () => 0.99);
    expect(free.action).not.toBe('fold');
    // 下注额达到全部筹码时用 allin
    const shove = decideBot({ ...base, hole: ['Ks', 'Kh'], stack: 15, toCall: 10, options: { canFold: true, canCheck: false, callAmount: 10, canBet: false, canRaise: true, minRaiseTo: 20, maxRaiseTo: 20 } }, () => 0.5);
    expect(shove.action).toBe('allin');
  });
});
