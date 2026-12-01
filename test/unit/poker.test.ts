import { describe, expect, it } from 'vitest';
import { fullDeck, isCard } from '../../src/poker/cards.js';
import { best7, evaluate5 } from '../../src/poker/evaluator.js';
import { act, displayPots, forceFold, options, startHand, type Hand, type SeatIn } from '../../src/poker/hand.js';

const c = (s: string) => s.split(' ');
function deckWith(prefix: string[]): string[] {
  const rest = fullDeck().filter((x) => !prefix.includes(x));
  return [...prefix, ...rest];
}
const seats = (...stacks: number[]): SeatIn[] => stacks.map((s, i) => ({ seat: i, userId: 100 + i, username: 'P' + i, stack: s }));
const sumDelta = (h: Hand) => h.result!.deltas.reduce((a, d) => a + d.delta, 0);

describe('牌型评估（FR-042）', () => {
  const name = (s: string) => best7(c(s)).name;
  it('识别全部 10 类牌型', () => {
    expect(name('As Ks Qs Js Ts 2d 3c')).toBe('皇家同花顺');
    expect(name('9h 8h 7h 6h 5h Ad Ac')).toBe('同花顺');
    expect(name('9h 9d 9s 9c 5h Ad Ac')).toBe('四条');
    expect(name('9h 9d 9s 5c 5h Ad 2c')).toBe('葫芦');
    expect(name('Ah Th 7h 6h 2h Kd Qc')).toBe('同花');
    expect(name('Ah 2d 3s 4c 5h Kd 9c')).toBe('顺子');
    expect(name('7h 7d 7s Kc 2h 4d 9c')).toBe('三条');
    expect(name('7h 7d Ks Kc 2h 4d 9c')).toBe('两对');
    expect(name('7h 7d Ks Qc 2h 4d 9c')).toBe('一对');
    expect(name('7h 3d Ks Qc 2h 4d 9c')).toBe('高牌');
  });
  it('踢脚与 A2345 最小顺子', () => {
    expect(evaluate5(c('Ah Ad Kc 7s 2d'))).toBeGreaterThan(evaluate5(c('Ah Ad Qc 7s 2d')));
    expect(evaluate5(c('6h 5d 4c 3s 2d'))).toBeGreaterThan(evaluate5(c('Ah 2d 3c 4s 5d')));
    expect(evaluate5(c('Ah Kd Qc Js Td'))).toBeGreaterThan(evaluate5(c('Kh Qd Jc Ts 9d')));
    expect(evaluate5(c('Kh Kd 9c 9s 2d'))).toBeGreaterThan(evaluate5(c('Kh Kd 8c 8s Ad')));
    // 七选五：两对 + 三张散牌中取最大的踢脚
    expect(best7(c('Kh Kd 9c 9s 2d 3c Ah')).score).toBe(evaluate5(c('Kh Kd 9c 9s Ah')));
  });
  it('牌的写法', () => {
    expect(fullDeck()).toHaveLength(52);
    expect(new Set(fullDeck()).size).toBe(52);
    expect(isCard('Td')).toBe(true);
    expect(isCard('1d')).toBe(false);
  });
});

describe('一手牌：盲注、发牌、行动顺序（AC10、AC19）', () => {
  it('3 人：庄家下一位小盲 5、再下一位大盲 10，翻牌前大盲下一位先行动；从小盲起每人一张发两圈', () => {
    const d = deckWith(c('2c 3c 4c 5c 6c 7c'));
    const h = startHand(seats(1000, 1000, 1000), 0, d);
    expect([h.buttonSeat, h.sbSeat, h.bbSeat]).toEqual([0, 1, 2]);
    expect(h.players.map((p) => p.bet)).toEqual([0, 5, 10]);
    expect(h.toAct).toBe(0);
    expect(h.players[1].hole).toEqual(['2c', '5c']);
    expect(h.players[2].hole).toEqual(['3c', '6c']);
    expect(h.players[0].hole).toEqual(['4c', '7c']);
    expect(h.currentBet).toBe(10);
  });
  it('单挑：庄家下小盲，翻牌前先行动，翻牌后后行动', () => {
    const h = startHand(seats(1000, 1000), 1, deckWith([]));
    expect([h.sbSeat, h.bbSeat]).toEqual([1, 0]);
    expect(h.toAct).toBe(1);
    act(h, 1, 'call');
    expect(h.toAct).toBe(0);
    act(h, 0, 'check');
    expect(h.phase).toBe('flop');
    expect(h.board).toHaveLength(3);
    expect(h.toAct).toBe(0);
  });
  it('翻牌、转牌、河牌依次发出，烧牌后发；全部过牌到摊牌', () => {
    // 发牌：小盲 1 起：1,2,0,1,2,0；烧 1 张翻 3 张；烧 1 发 1；烧 1 发 1
    const d = deckWith(c('Ah Kh Qh Ad Kd Qd 2s 3s 4s 5s 6s 7s 8s 9s'));
    const h = startHand(seats(1000, 1000, 1000), 0, d);
    act(h, 0, 'call'); act(h, 1, 'call'); act(h, 2, 'check');
    expect(h.board).toEqual(c('3s 4s 5s'));
    for (const s of [1, 2, 0]) act(h, s, 'check');
    expect(h.board).toEqual(c('3s 4s 5s 7s'));
    for (const s of [1, 2, 0]) act(h, s, 'check');
    expect(h.board).toEqual(c('3s 4s 5s 7s 9s'));
    for (const s of [1, 2, 0]) act(h, s, 'check');
    expect(h.phase).toBe('showdown');
    expect(Object.keys(h.shown).sort()).toEqual(['0', '1', '2']);
    expect(sumDelta(h)).toBe(0);
  });
});

describe('下注规则（FR-042）', () => {
  it('最小加注、不能过牌、超过筹码', () => {
    const h = startHand(seats(1000, 1000, 1000), 0, deckWith([]));
    expect(() => act(h, 0, 'check')).toThrow(expect.objectContaining({ code: 'INVALID_ACTION', reason: 'CANNOT_CHECK' }));
    expect(() => act(h, 0, 'raise', 19)).toThrow(expect.objectContaining({ code: 'AMOUNT_OUT_OF_RANGE' }));
    expect(() => act(h, 0, 'raise', 1001)).toThrow(expect.objectContaining({ code: 'AMOUNT_OUT_OF_RANGE' }));
    expect(() => act(h, 0, 'bet', 50)).toThrow(expect.objectContaining({ reason: 'CANNOT_BET' }));
    expect(() => act(h, 1, 'call')).toThrow(expect.objectContaining({ code: 'NOT_YOUR_TURN' }));
    act(h, 0, 'raise', 30);
    expect(options(h, 1)).toMatchObject({ canCheck: false, callAmount: 25, canRaise: true, minRaiseTo: 50, maxRaiseTo: 1000 });
    act(h, 1, 'raise', 50);
    expect(options(h, 2)!.minRaiseTo).toBe(70);
  });
  it('不足一次完整加注的全下不重新开放已行动玩家的加注权', () => {
    const s = seats(1000, 1000, 1000);
    s[2].stack = 130;
    const h = startHand(s, 0, deckWith([]));
    act(h, 0, 'raise', 100); // 加注额 90
    act(h, 1, 'call');
    act(h, 2, 'allin'); // 全下到 130，只多 30
    const o = options(h, 0)!;
    expect(o.callAmount).toBe(30);
    expect(o.canRaise).toBe(false);
    expect(() => act(h, 0, 'raise', 230)).toThrow(expect.objectContaining({ reason: 'CANNOT_RAISE' }));
    act(h, 0, 'call');
    act(h, 1, 'call');
    expect(h.phase).toBe('flop');
  });
  it('只剩一人未弃牌时直接赢得底池，不亮牌；没有被跟注的部分退回', () => {
    const h = startHand(seats(1000, 1000, 1000), 0, deckWith([]));
    act(h, 0, 'raise', 300);
    act(h, 1, 'fold');
    act(h, 2, 'fold');
    expect(h.phase).toBe('complete');
    expect(h.shown).toEqual({});
    expect(h.result!.pots).toEqual([{ amount: 25, winners: [{ seat: 0, username: 'P0', amount: 25, handName: null }] }]);
    expect(h.result!.deltas.map((d) => d.delta)).toEqual([15, -5, -10]);
  });
});

describe('全下、边池与分池（FR-042）', () => {
  it('三人不同筹码全下：主池与边池分别比牌，盈亏合计为 0', () => {
    // 座位 0 带 100，座位 1 带 300，座位 2 带 1000；庄家 2，小盲 0，大盲 1
    // 发牌从小盲（0）起：0,1,2,0,1,2 → 0: As Ad；1: Ks Kd；2: Qs Qd；公共牌 2c 7h 9d Jc 3h（烧牌插在中间）
    const d = deckWith(c('As Ks Qs Ad Kd Qd 4c 2c 7h 9d 5c Jc 6c 3h'));
    const s = seats(100, 300, 1000);
    const h = startHand(s, 2, d);
    expect(h.toAct).toBe(2);
    act(h, 2, 'raise', 1000);
    act(h, 0, 'allin');
    act(h, 1, 'allin');
    expect(h.phase).toBe('showdown');
    expect(h.board).toEqual(c('2c 7h 9d Jc 3h'));
    const pots = h.result!.pots;
    expect(pots.map((p) => p.amount)).toEqual([300, 400]);
    expect(pots[0].winners).toEqual([{ seat: 0, username: 'P0', amount: 300, handName: '一对' }]);
    expect(pots[1].winners).toEqual([{ seat: 1, username: 'P1', amount: 400, handName: '一对' }]);
    // 座位 2 的 1000 中没有被跟注的 700 退回
    expect(h.result!.deltas.map((x) => x.delta)).toEqual([200, 100, -300]);
    expect(sumDelta(h)).toBe(0);
    expect(displayPots(h)).toEqual([{ amount: 300, eligibleSeats: [0, 1, 2] }, { amount: 400, eligibleSeats: [1, 2] }]);
  });
  it('牌力相同平分，零头按庄家左侧起顺序给第一位赢家', () => {
    // 公共牌为皇家同花顺，未弃牌的两人平分 25（小盲弃牌留下 5）
    const d = deckWith(c('2c 3c 4c 2d 3d 4d 8h Ts Js Qs 5h Ks 6h As'));
    const h = startHand(seats(1000, 1000, 1000), 0, d);
    act(h, 0, 'call'); act(h, 1, 'fold'); act(h, 2, 'check');
    for (let k = 0; k < 3; k++) { act(h, 2, 'check'); act(h, 0, 'check'); }
    const pot = h.result!.pots[0];
    expect(pot.amount).toBe(25);
    expect(pot.winners.map((w) => [w.seat, w.amount, w.handName])).toEqual([[2, 13, '皇家同花顺'], [0, 12, '皇家同花顺']]);
    expect(sumDelta(h)).toBe(0);
  });
  it('输光整个带入时桌上筹码为 0', () => {
    const d = deckWith(c('As 2c Ad 7d Kc Kh Qd 4h 8s 3c'));
    const h = startHand(seats(1000, 1000), 0, d);
    act(h, 0, 'allin');
    act(h, 1, 'call');
    expect(h.phase).toBe('showdown');
    const loser = h.players.find((p) => p.stack === 0)!;
    expect(loser).toBeDefined();
    expect(h.result!.deltas.find((x) => x.seat === loser.seat)!.delta).toBe(-1000);
  });
});

describe('超时与离桌（FR-046、FR-047、A-06）', () => {
  it('超时一律弃牌，即使可以过牌', () => {
    const h = startHand(seats(1000, 1000), 0, deckWith([]));
    act(h, 0, 'call');
    expect(options(h, 1)!.canCheck).toBe(true);
    forceFold(h, 1, 'timeout');
    expect(h.players[1].lastAction).toBe('timeout_fold');
    expect(h.phase).toBe('complete');
  });
  it('本手中离桌视为弃牌，已下注不退回，盈亏为已投入的负数', () => {
    const h = startHand(seats(1000, 1000, 1000), 0, deckWith([]));
    act(h, 0, 'raise', 40);
    forceFold(h, 2, 'leave'); // 大盲不在行动位置时离桌
    expect(h.players[2].folded).toBe(true);
    expect(h.toAct).toBe(1);
    act(h, 1, 'fold');
    expect(h.result!.deltas.map((d) => d.delta)).toEqual([15, -5, -10]);
  });
});

describe('含电脑座位的手（AC10、AC15）', () => {
  it('盲注、发牌顺序、分池与只有真人时相同；Σdelta = 0；电脑的 delta 带 botNo、不带 userId', () => {
    const humans = seats(1000, 1000, 1000);
    const mixed: SeatIn[] = humans.map((s, i) => (i === 1 ? { ...s, userId: null, botNo: 1, username: '电脑 1' } : s));
    const d = deckWithPrefix14();
    const a = startHand(humans, 0, [...d]);
    const b = startHand(mixed, 0, [...d]);
    expect([b.sbSeat, b.bbSeat, b.toAct]).toEqual([a.sbSeat, a.bbSeat, a.toAct]);
    expect(b.players.map((p) => p.hole)).toEqual(a.players.map((p) => p.hole));
    for (const h of [a, b]) {
      act(h, 0, 'call');
      act(h, 1, 'raise', 100);
      act(h, 2, 'call');
      act(h, 0, 'fold');
      while (!h.result) act(h, h.toAct!, 'check');
    }
    expect(b.result!.pots).toEqual(a.result!.pots.map((p) => ({ ...p, winners: p.winners.map((w) => ({ ...w, username: w.seat === 1 ? '电脑 1' : w.username })) })));
    expect(sumDelta(b)).toBe(0);
    const bot = b.result!.deltas.find((x) => x.seat === 1)!;
    expect(bot).toMatchObject({ userId: null, botNo: 1 });
    expect(b.result!.deltas.filter((x) => x.userId !== null).every((x) => x.botNo === null)).toBe(true);
  });
});

function deckWithPrefix14(): string[] {
  return deckWith(c('Ah Kh Qh Ad Kd Qd 4c 2c 7s 9d 5c Jc 6c 3h'));
}
