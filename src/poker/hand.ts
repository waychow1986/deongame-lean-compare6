// 一手德扑的纯状态机（计划 §5.3）：盲注、发牌、四轮下注、最小加注、全下、边池、退还未跟注部分、摊牌分池。
import { best7 } from './evaluator.js';

export const SMALL_BLIND = 5;
export const BIG_BLIND = 10;

export type Phase = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'complete';
export type ActionKind = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';
export type LastAction = ActionKind | 'timeout_fold' | 'sb' | 'bb' | null;

export interface SeatIn {
  seat: number;
  /** 电脑玩家为 null（计划 R5） */
  userId: number | null;
  /** 电脑玩家编号；真人为 null 或省略 */
  botNo?: number | null;
  username: string;
  stack: number;
}

export interface HPlayer {
  seat: number;
  userId: number | null;
  botNo: number | null;
  username: string;
  startStack: number;
  stack: number;
  bet: number;
  committed: number;
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  mayRaise: boolean;
  hole: [string, string];
  lastAction: LastAction;
  timedOut: boolean;
  left: boolean;
  won: number;
}

export interface PotResult {
  amount: number;
  winners: { seat: number; username: string; amount: number; handName: string | null }[];
}

export interface Hand {
  players: HPlayer[];
  buttonSeat: number;
  sbSeat: number;
  bbSeat: number;
  deck: string[];
  deckPos: number;
  board: string[];
  phase: Phase;
  currentBet: number;
  minRaise: number;
  toAct: number | null;
  actionSeq: number;
  shown: Record<string, [string, string]>;
  log: string[];
  result: null | { pots: PotResult[]; deltas: { seat: number; userId: number | null; botNo: number | null; username: string; delta: number }[] };
}

export class HandError extends Error {
  constructor(public code: string, message: string, public reason?: string, public details?: Record<string, unknown>) {
    super(message);
  }
}

const fmt = (n: number) => n.toLocaleString('en-US');

function bySeat(h: Hand, seat: number): HPlayer {
  const p = h.players.find((x) => x.seat === seat);
  if (!p) throw new HandError('NOT_IN_HAND', '你不在本手牌中');
  return p;
}

/** 从 seat 之后（顺时针 = 座位号递增并循环）依次列出参与者 */
function after(h: Hand, seat: number): HPlayer[] {
  const ps = h.players;
  const i = ps.findIndex((p) => p.seat > seat);
  const start = i < 0 ? 0 : i;
  return [...ps.slice(start), ...ps.slice(0, start)];
}

function draw(h: Hand): string {
  return h.deck[h.deckPos++];
}

function post(h: Hand, p: HPlayer, amount: number, kind: 'sb' | 'bb'): void {
  const a = Math.min(amount, p.stack);
  p.stack -= a;
  p.bet += a;
  p.committed += a;
  if (p.stack === 0) p.allIn = true;
  p.lastAction = kind;
  h.log.push(`${p.username} 下${kind === 'sb' ? '小' : '大'}盲 ${fmt(a)}`);
}

export function startHand(seats: SeatIn[], buttonSeat: number, deck: string[]): Hand {
  const players: HPlayer[] = [...seats]
    .sort((a, b) => a.seat - b.seat)
    .map((s) => ({
      seat: s.seat, userId: s.userId, botNo: s.botNo ?? null, username: s.username, startStack: s.stack, stack: s.stack, bet: 0, committed: 0,
      folded: false, allIn: false, acted: false, mayRaise: true, hole: ['', ''], lastAction: null, timedOut: false, left: false, won: 0,
    }));
  if (players.length < 2) throw new Error('至少 2 人');
  const h: Hand = {
    players, buttonSeat, sbSeat: -1, bbSeat: -1, deck, deckPos: 0, board: [], phase: 'preflop', currentBet: 0, minRaise: BIG_BLIND,
    toAct: null, actionSeq: 0, shown: {}, log: [], result: null,
  };
  let sb: HPlayer, bb: HPlayer;
  if (players.length === 2) {
    sb = bySeat(h, buttonSeat);
    bb = after(h, buttonSeat)[0];
  } else {
    [sb, bb] = after(h, buttonSeat);
  }
  h.sbSeat = sb.seat;
  h.bbSeat = bb.seat;
  // 发牌：从小盲位开始按座位顺序每人一张，发两圈
  const order = [sb, ...after(h, sb.seat).filter((p) => p !== sb)];
  for (let k = 0; k < 2; k++) for (const p of order) p.hole[k] = draw(h);
  post(h, sb, SMALL_BLIND, 'sb');
  post(h, bb, BIG_BLIND, 'bb');
  h.currentBet = BIG_BLIND;
  h.log.unshift(`庄家 ${bySeat(h, buttonSeat).username}`);
  h.toAct = nextToAct(h, bb.seat);
  if (h.toAct === null) finishRound(h);
  return h;
}

function canAct(p: HPlayer): boolean {
  return !p.folded && !p.allIn;
}

function nextToAct(h: Hand, fromSeat: number): number | null {
  for (const p of after(h, fromSeat)) {
    if (canAct(p) && (!p.acted || p.bet < h.currentBet)) return p.seat;
  }
  return null;
}

export interface Options {
  canFold: true;
  canCheck: boolean;
  callAmount: number;
  canBet: boolean;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
}

export function options(h: Hand, seat: number): Options | null {
  if (h.result || h.toAct !== seat) return null;
  const p = bySeat(h, seat);
  const toCall = h.currentBet - p.bet;
  const max = p.bet + p.stack;
  const canBet = h.currentBet === 0 && p.stack > 0;
  const canRaise = h.currentBet > 0 && p.mayRaise && p.stack > toCall;
  const min = canBet ? Math.min(BIG_BLIND, p.stack) : Math.min(h.currentBet + h.minRaise, max);
  return { canFold: true, canCheck: toCall <= 0, callAmount: Math.max(0, Math.min(toCall, p.stack)), canBet, canRaise, minRaiseTo: min, maxRaiseTo: max };
}

/** 把本轮下注额提升到 total（含已下的部分） */
function putTo(h: Hand, p: HPlayer, total: number): void {
  const add = total - p.bet;
  p.stack -= add;
  p.bet = total;
  p.committed += add;
  if (p.stack === 0) p.allIn = true;
}

function raiseTo(h: Hand, p: HPlayer, total: number): void {
  const inc = total - h.currentBet;
  putTo(h, p, total);
  if (inc >= h.minRaise) {
    h.minRaise = inc;
    for (const q of h.players) if (q !== p && canAct(q)) q.mayRaise = true;
  }
  h.currentBet = total;
  for (const q of h.players) if (q !== p) q.acted = false;
}

export function act(h: Hand, seat: number, action: ActionKind, amount?: number): void {
  if (h.result) throw new HandError('GAME_NOT_ACTIVE', '本手牌已经结束');
  if (h.toAct !== seat) throw new HandError('NOT_YOUR_TURN', '还没轮到你行动');
  const p = bySeat(h, seat);
  const o = options(h, seat)!;
  const toCall = h.currentBet - p.bet;
  switch (action) {
    case 'fold':
      p.folded = true;
      h.log.push(`${p.username} 弃牌`);
      break;
    case 'check':
      if (toCall > 0) throw new HandError('INVALID_ACTION', '有人下注时不能过牌', 'CANNOT_CHECK');
      h.log.push(`${p.username} 过牌`);
      break;
    case 'call': {
      if (toCall <= 0) throw new HandError('INVALID_ACTION', '现在没有需要跟的注，可以过牌', 'NOTHING_TO_CALL');
      putTo(h, p, p.bet + Math.min(toCall, p.stack));
      h.log.push(`${p.username} 跟注 ${fmt(p.bet)}${p.allIn ? '（全下）' : ''}`);
      break;
    }
    case 'bet':
    case 'raise': {
      if (action === 'bet' && h.currentBet > 0) throw new HandError('INVALID_ACTION', '已经有人下注，请选择加注', 'CANNOT_BET');
      if (action === 'raise' && (h.currentBet === 0 || !o.canRaise)) throw new HandError('INVALID_ACTION', h.currentBet === 0 ? '现在没有人下注，请选择下注' : '现在不能加注', 'CANNOT_RAISE');
      if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < o.minRaiseTo || amount > o.maxRaiseTo) {
        throw new HandError('AMOUNT_OUT_OF_RANGE', `${action === 'bet' ? '下注' : '加注'}额须在 ${fmt(o.minRaiseTo)}～${fmt(o.maxRaiseTo)} 之间`, undefined, { min: o.minRaiseTo, max: o.maxRaiseTo });
      }
      raiseTo(h, p, amount);
      h.log.push(`${p.username} ${action === 'bet' ? '下注' : '加注到'} ${fmt(amount)}${p.allIn ? '（全下）' : ''}`);
      break;
    }
    case 'allin': {
      if (p.stack <= 0) throw new HandError('INVALID_ACTION', '没有可下的筹码', 'CANNOT_BET');
      const total = p.bet + p.stack;
      if (total > h.currentBet && h.currentBet > 0 && !p.mayRaise) throw new HandError('INVALID_ACTION', '现在不能加注，只能跟注或弃牌', 'CANNOT_RAISE');
      if (total > h.currentBet) raiseTo(h, p, total);
      else putTo(h, p, total);
      h.log.push(`${p.username} 全下 ${fmt(total)}`);
      break;
    }
    default:
      throw new HandError('BAD_REQUEST', '未知的动作');
  }
  p.acted = true;
  p.mayRaise = false;
  p.lastAction = action;
  advance(h, seat);
}

/** 超时自动弃牌（只在轮到时）或离桌（任何时候，视为弃牌） */
export function forceFold(h: Hand, seat: number, kind: 'timeout' | 'leave'): void {
  if (h.result) return;
  const p = h.players.find((x) => x.seat === seat);
  if (!p) return;
  if (kind === 'leave') p.left = true;
  if (p.folded) return;
  if (kind === 'timeout' && h.toAct !== seat) return;
  p.folded = true;
  p.acted = true;
  p.lastAction = kind === 'timeout' ? 'timeout_fold' : 'fold';
  if (kind === 'timeout') p.timedOut = true;
  h.log.push(kind === 'timeout' ? `${p.username} 超时，自动弃牌` : `${p.username} 离桌（视为弃牌）`);
  if (h.toAct === seat) advance(h, seat);
  else {
    h.actionSeq++;
    if (h.players.filter((x) => !x.folded).length === 1) winByFold(h);
    else if (h.toAct === null) finishRound(h);
  }
}

function advance(h: Hand, fromSeat: number): void {
  h.actionSeq++;
  if (h.players.filter((x) => !x.folded).length === 1) {
    winByFold(h);
    return;
  }
  const next = nextToAct(h, fromSeat);
  if (next !== null) {
    h.toAct = next;
    return;
  }
  finishRound(h);
}

/** 本轮结束：退回没有被跟注的部分，进入下一轮或摊牌 */
function finishRound(h: Hand): void {
  refundUncalled(h);
  for (const p of h.players) {
    p.bet = 0;
    p.acted = false;
    p.mayRaise = true;
  }
  h.currentBet = 0;
  h.minRaise = BIG_BLIND;
  h.toAct = null;
  const live = h.players.filter((p) => !p.folded);
  const actors = live.filter((p) => !p.allIn);
  while (h.phase !== 'river') {
    dealNext(h);
    if (actors.length >= 2) {
      h.toAct = nextToAct(h, h.buttonSeat);
      if (h.toAct !== null) return;
    }
  }
  showdown(h);
}

function dealNext(h: Hand): void {
  draw(h); // 烧牌
  if (h.phase === 'preflop') {
    h.board.push(draw(h), draw(h), draw(h));
    h.phase = 'flop';
    h.log.push(`翻牌：${h.board.join(' ')}`);
  } else if (h.phase === 'flop') {
    h.board.push(draw(h));
    h.phase = 'turn';
    h.log.push(`转牌：${h.board[3]}`);
  } else {
    h.board.push(draw(h));
    h.phase = 'river';
    h.log.push(`河牌：${h.board[4]}`);
  }
}

function refundUncalled(h: Hand): void {
  const sorted = [...h.players].sort((a, b) => b.bet - a.bet);
  if (sorted.length < 2) return;
  const top = sorted[0];
  const excess = top.bet - sorted[1].bet;
  // 弃牌（含离桌）者的下注不退回（FR-046）
  if (excess > 0 && !top.folded) {
    top.bet -= excess;
    top.committed -= excess;
    top.stack += excess;
    if (top.stack > 0) top.allIn = false;
    h.log.push(`没有被跟注的 ${fmt(excess)} 退回 ${top.username}`);
  }
}

/** 按投入额分层得到主池与边池；committed 取各人已投入（不含本轮 bets 时传入 base） */
function layers(h: Hand, amountOf: (p: HPlayer) => number): { amount: number; eligible: HPlayer[] }[] {
  const live = h.players.filter((p) => !p.folded);
  const levels = [...new Set(live.map(amountOf))].filter((x) => x > 0).sort((a, b) => a - b);
  const out: { amount: number; eligible: HPlayer[] }[] = [];
  let prev = 0;
  for (const L of levels) {
    let amount = 0;
    for (const p of h.players) amount += Math.max(0, Math.min(amountOf(p), L) - prev);
    out.push({ amount, eligible: live.filter((p) => amountOf(p) >= L) });
    prev = L;
  }
  // 弃牌者投入超过所有未弃牌者的部分并入最后一个池
  let extra = 0;
  for (const p of h.players) extra += Math.max(0, amountOf(p) - prev);
  if (extra > 0) {
    if (out.length) out[out.length - 1].amount += extra;
    else out.push({ amount: extra, eligible: live });
  }
  return out.filter((x) => x.amount > 0);
}

/** 展示用的底池（不含本轮尚未收进池的下注） */
export function displayPots(h: Hand): { amount: number; eligibleSeats: number[] }[] {
  return layers(h, (p) => p.committed - p.bet).map((x) => ({ amount: x.amount, eligibleSeats: x.eligible.map((p) => p.seat) }));
}

function winByFold(h: Hand): void {
  refundUncalled(h);
  const w = h.players.find((p) => !p.folded)!;
  const total = h.players.reduce((a, p) => a + p.committed, 0);
  w.stack += total;
  w.won += total;
  for (const p of h.players) p.bet = 0;
  h.toAct = null;
  h.phase = 'complete';
  h.log.push(`${w.username} 赢得底池 ${fmt(total)}`);
  h.result = { pots: [{ amount: total, winners: [{ seat: w.seat, username: w.username, amount: total, handName: null }] }], deltas: deltas(h) };
}

function showdown(h: Hand): void {
  h.phase = 'showdown';
  h.toAct = null;
  const live = h.players.filter((p) => !p.folded);
  const score = new Map<HPlayer, { score: number; name: string }>();
  for (const p of live) {
    h.shown[String(p.seat)] = p.hole;
    score.set(p, best7([...p.hole, ...h.board]));
  }
  const order = after(h, h.buttonSeat); // 零头从庄家左侧起
  const pots: PotResult[] = [];
  for (const pot of layers(h, (p) => p.committed)) {
    const best = Math.max(...pot.eligible.map((p) => score.get(p)!.score));
    const winners = order.filter((p) => pot.eligible.includes(p) && score.get(p)!.score === best);
    const share = Math.floor(pot.amount / winners.length);
    let rem = pot.amount - share * winners.length;
    const ws = winners.map((p) => {
      const amt = share + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      p.stack += amt;
      p.won += amt;
      return { seat: p.seat, username: p.username, amount: amt, handName: score.get(p)!.name };
    });
    pots.push({ amount: pot.amount, winners: ws });
    h.log.push(`${pots.length === 1 ? '主池' : '边池'} ${fmt(pot.amount)}：${ws.map((w) => `${w.username}（${w.handName}）`).join('、')}`);
  }
  h.result = { pots, deltas: deltas(h) };
}

function deltas(h: Hand) {
  return h.players.map((p) => ({ seat: p.seat, userId: p.userId, botNo: p.botNo, username: p.username, delta: p.won - p.committed }));
}
