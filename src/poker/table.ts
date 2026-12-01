// 德扑牌桌控制器（计划 §5.4、FR-040～FR-047、A-06、A-07、A-10）
import { randomUUID } from 'node:crypto';
import { randomInt } from 'node:crypto';
import type { TimerHandle } from '../clock.js';
import { ApiError, Errors } from '../http/errors.js';
import { log } from '../log.js';
import type { RoomFactory } from '../rooms/registry.js';
import type { GameRoom, MemberInfo, RoomHost, RoomSummary } from '../rooms/types.js';
import { deckWithPrefix, isCard, shuffled } from './cards.js';
import { best7 } from './evaluator.js';
import { botView, decideBot } from './bot.js';
import { settleWithRetry } from './settlement.js';
import { act, BIG_BLIND, displayPots, forceFold, HandError, options, SMALL_BLIND, startHand, type ActionKind, type Hand } from './hand.js';

export const SEATS = 9;
export const BUY_IN = 1000;

export const FULL_MESSAGE = '牌桌已坐满 9 人（真人与电脑玩家合计）';

/** 座位上的玩家：真人或电脑（计划 §3.3、R5）。电脑玩家只存在于牌桌内存中，没有账户。 */
type SeatPlayer =
  | { kind: 'human'; userId: number; stack: number; waitingNextHand: boolean; timeoutStreak: number }
  | { kind: 'bot'; botNo: number; stack: number; waitingNextHand: boolean; removing: boolean };

const botName = (n: number) => `电脑 ${n}`;
const fullError = () => new ApiError(409, 'ROOM_FULL', FULL_MESSAGE);
const notOwner = () => new ApiError(403, 'NOT_OWNER', '只有房主可以加入或移除电脑玩家');

interface DeltaEntry {
  userId: number;
  username: string;
  before: number;
  after: number;
  delta: number;
  applied: boolean;
}

export class PokerTable implements GameRoom {
  readonly game = 'poker' as const;
  readonly mode = null;
  readonly createdAt: number;
  version = 0;
  ownerId: number | null;
  private members = new Map<number, number>(); // userId → 进入时间
  private seats: (SeatPlayer | null)[] = new Array(SEATS).fill(null);
  hand: Hand | null = null;
  private handNo = 0;
  private lastButton: number | null = null;
  private nextHandAt: number | null = null;
  private actionDeadline: number | null = null;
  private actionTimer: TimerHandle | null = null;
  private nextTimer: TimerHandle | null = null;
  private rig: { deck?: string[]; buttonSeat?: number } | null = null;
  private deltas: DeltaEntry[] | null = null;
  private handId = '';
  /** 当前（最近一手）的结算状态（计划 §3.3） */
  private settlement: { handId: string; attempts: number; pending: boolean } | null = null;
  /** 剩余的“确认丢失”注入次数，只由测试环境造数入口设置（计划 R11） */
  private settlementFault = 0;
  private notices = new Map<number, string>();
  private disposed = false;
  /** 下一个电脑玩家编号（从 1 起，移除后不复用） */
  private nextBotNo = 1;
  /** 没有进行中的一手时产生的牌桌记录（电脑玩家入座、离座），并入下一手的记录 */
  private pendingLog: string[] = [];

  constructor(readonly id: string, readonly name: string, owner: MemberInfo, private host: RoomHost) {
    this.createdAt = host.clock.now();
    this.ownerId = owner.userId;
    this.members.set(owner.userId, this.createdAt);
  }

  // ---------- 房间 ----------
  memberIds(): number[] {
    return [...this.members.entries()].sort((a, b) => a[1] - b[1]).map((e) => e[0]);
  }
  hasMember(uid: number): boolean {
    return this.members.has(uid);
  }
  private seated(): number {
    return this.seats.filter(Boolean).length;
  }
  private bots(): number {
    return this.seats.filter((s) => s?.kind === 'bot').length;
  }
  private humansSeated(): number {
    return this.seats.filter((s) => s?.kind === 'human').length;
  }
  /** 开新一手的条件（FR-041）：在座 ≥ 2 人，且至少 1 名真人在座 */
  private canDeal(): boolean {
    return this.seated() >= 2 && this.humansSeated() >= 1;
  }
  private seatOf(uid: number): number | null {
    const i = this.seats.findIndex((s) => s?.kind === 'human' && s.userId === uid);
    return i < 0 ? null : i;
  }
  private nameOf(sp: SeatPlayer): string {
    return sp.kind === 'bot' ? botName(sp.botNo) : this.host.userInfo(sp.userId)?.username ?? '';
  }
  /** 一手牌中的玩家是否就是这个座位上的玩家 */
  private same(sp: SeatPlayer, p: { userId: number | null; botNo: number | null }): boolean {
    return sp.kind === 'bot' ? p.botNo === sp.botNo : p.userId === sp.userId;
  }
  private tableLog(line: string): void {
    if (this.handActive()) this.hand!.log.push(line);
    else this.pendingLog.push(line);
  }
  private handActive(): boolean {
    return !!this.hand && !this.hand.result;
  }

  summary(): RoomSummary {
    const owner = this.host.userInfo(this.ownerId ?? -1);
    const n = this.seated();
    return {
      id: this.id,
      game: 'poker',
      name: this.name,
      owner: { username: owner?.username ?? '', xiangqiScore: null },
      players: n,
      bots: this.bots(),
      capacity: 9,
      status: n >= SEATS ? 'full' : this.handActive() ? 'open' : 'waiting',
      joinable: n < SEATS,
      createdAt: this.createdAt,
    };
  }

  join(user: MemberInfo): void {
    if (this.seated() >= SEATS) throw fullError();
    this.members.set(user.userId, this.host.clock.now());
  }

  async leave(uid: number): Promise<null> {
    const seat = this.seatOf(uid);
    if (seat !== null) this.standUp(seat, 'leave');
    this.members.delete(uid);
    this.notices.delete(uid);
    return null;
  }

  /** 离开座位：本手中视为弃牌，已投入不退（FR-046）；座位立即释放 */
  private standUp(seat: number, kind: 'leave' | 'auto'): void {
    const sp = this.seats[seat];
    if (!sp) return;
    this.seats[seat] = null;
    if (this.handActive() && this.hand!.players.some((p) => p.seat === seat)) {
      forceFold(this.hand!, seat, 'leave');
      if (this.hand!.result) this.onHandEnd();
      else this.armActionTimer();
    }
    if (!this.canDeal() && !this.handActive()) this.cancelNextHand();
    log.info('离桌', { event: 'poker_stand', roomId: this.id, userId: sp.kind === 'human' ? sp.userId : null, kind });
  }

  inGame(uid: number): boolean {
    if (!this.handActive()) return false;
    const p = this.hand!.players.find((x) => x.userId === uid);
    return !!p && !p.folded && !p.left;
  }

  /** S1：有牌局进行（或即将开始下一手）时，在座玩家掉线不移出，按超时规则处理（A-10） */
  keepWhileOffline(uid: number): boolean {
    return this.seatOf(uid) !== null && (this.handActive() || this.nextHandAt !== null);
  }

  myTurnDeadline(uid: number): number | null {
    if (!this.handActive() || this.hand!.toAct === null) return null;
    const p = this.hand!.players.find((x) => x.seat === this.hand!.toAct);
    return p && p.userId === uid ? this.actionDeadline : null;
  }

  dispose(): void {
    this.disposed = true;
    this.host.clock.clearTimeout(this.actionTimer);
    this.host.clock.clearTimeout(this.nextTimer);
    // R4：牌桌关闭时一手还没打完（只剩电脑玩家），已离桌真人的盈亏按同一 handId 立即结算
    const h = this.hand;
    if (h && !h.result) {
      const entries = h.players.filter((p) => p.left && p.userId !== null).map((p) => ({ userId: p.userId as number, delta: -p.committed }));
      if (entries.length) this.settle(entries, null);
    }
  }

  private bump(): void {
    if (!this.disposed) this.host.bump(this.id);
  }

  // ---------- 入座与开局 ----------
  sit(uid: number, seat: unknown): void {
    if (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 0 || seat >= SEATS) throw Errors.badRequest('座位号不正确');
    if (this.seatOf(uid) !== null) throw new ApiError(409, 'ALREADY_SEATED', '你已经坐下了');
    if (this.seated() >= SEATS) throw fullError();
    if (this.seats[seat]) throw new ApiError(409, 'SEAT_TAKEN', '这个座位刚被别人坐下了，请换一个');
    this.seats[seat] = { kind: 'human', userId: uid, stack: BUY_IN, waitingNextHand: this.handActive(), timeoutStreak: 0 };
    this.notices.delete(uid);
    log.info('入座', { event: 'poker_sit', roomId: this.id, userId: uid, seat });
    this.maybeScheduleNext();
    this.bump();
  }

  private maybeScheduleNext(): void {
    if (this.handActive() || this.nextHandAt !== null || !this.canDeal()) return;
    this.scheduleNext();
  }

  // ---------- 电脑玩家（FR-060～FR-068） ----------
  private assertOwner(uid: number): void {
    if (uid !== this.ownerId) throw notOwner();
  }

  addBot(uid: number, seat?: unknown): { seat: number; botNo: number; name: string } {
    this.assertOwner(uid);
    if (seat !== undefined && seat !== null && (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 0 || seat >= SEATS)) {
      throw Errors.badRequest('座位号不正确');
    }
    if (this.seated() >= SEATS) throw fullError();
    let at: number;
    if (typeof seat === 'number') {
      if (this.seats[seat]) throw new ApiError(409, 'SEAT_TAKEN', '这个座位已经有人了，请换一个');
      at = seat;
    } else at = this.seats.findIndex((s) => s === null);
    const botNo = this.nextBotNo++;
    this.seats[at] = { kind: 'bot', botNo, stack: BUY_IN, waitingNextHand: this.handActive(), removing: false };
    this.tableLog(`${botName(botNo)} 入座（电脑玩家，每手按 1,000 参与）`);
    log.info('加入电脑玩家', { event: 'poker_bot_added', roomId: this.id, seat: at, botNo });
    this.maybeScheduleNext();
    this.bump();
    return { seat: at, botNo, name: botName(botNo) };
  }

  removeBot(uid: number, seat: unknown): 'now' | 'after_hand' {
    this.assertOwner(uid);
    if (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 0 || seat >= SEATS) throw Errors.badRequest('座位号不正确');
    const sp = this.seats[seat];
    if (!sp || sp.kind !== 'bot') throw new ApiError(404, 'BOT_NOT_FOUND', '这个座位上没有电脑玩家');
    const inHand = this.handActive() && this.hand!.players.some((p) => p.seat === seat && p.botNo === sp.botNo);
    if (inHand) {
      if (!sp.removing) {
        sp.removing = true;
        this.tableLog(`${botName(sp.botNo)} 打完本手后离座`);
        log.info('移除电脑玩家（本手结束后离座）', { event: 'poker_bot_removed', roomId: this.id, seat, botNo: sp.botNo, when: 'after_hand' });
      }
      this.bump();
      return 'after_hand';
    }
    this.seats[seat] = null;
    this.tableLog(`${botName(sp.botNo)} 离座`);
    log.info('移除电脑玩家', { event: 'poker_bot_removed', roomId: this.id, seat, botNo: sp.botNo, when: 'now' });
    if (!this.canDeal() && !this.handActive()) this.cancelNextHand();
    this.bump();
    return 'now';
  }

  /** 轮到电脑玩家：1～3 秒内（计时参数可配置）决策并经与真人相同的 act() 执行（R6、R7） */
  private armBotTimer(): void {
    const h = this.hand!;
    const seq = h.actionSeq;
    const handNo = this.handNo;
    const { botDelayMinMs: lo, botDelayMaxMs: hi } = this.host.timing;
    const ms = hi > lo ? randomInt(lo, hi + 1) : lo;
    this.actionDeadline = null;
    this.actionTimer = this.host.clock.setTimeout(() => {
      try {
        const cur = this.hand;
        if (!cur || cur.result || this.handNo !== handNo || cur.actionSeq !== seq || cur.toAct === null) return;
        const seat = cur.toAct;
        try {
          const d = decideBot(botView(cur, seat));
          act(cur, seat, d.action, d.amount);
        } catch (err) {
          log.error('电脑玩家决策出错', { event: 'poker_bot_error', roomId: this.id, seat, err });
          const o = options(cur, seat);
          act(cur, seat, o?.canCheck ? 'check' : 'fold');
        }
        if (cur.result) this.onHandEnd();
        else this.armActionTimer();
        this.bump();
      } catch (err) {
        log.error('电脑玩家行动出错', { event: 'timer_error', roomId: this.id, err });
      }
    }, ms);
  }

  private scheduleNext(): void {
    this.host.clock.clearTimeout(this.nextTimer);
    this.nextHandAt = this.host.clock.now() + this.host.timing.handGapMs;
    this.nextTimer = this.host.clock.setTimeout(() => {
      try {
        this.startNextHand();
      } catch (err) {
        log.error('开始下一手出错', { event: 'timer_error', roomId: this.id, err });
      }
    }, this.host.timing.handGapMs);
  }

  private cancelNextHand(): void {
    this.host.clock.clearTimeout(this.nextTimer);
    this.nextHandAt = null;
  }

  private startNextHand(): void {
    this.nextHandAt = null;
    if (this.disposed) return;
    const seatsIn = this.seats.flatMap((s, i) => (s ? [{ i, s }] : []));
    if (!this.canDeal()) {
      this.hand = null;
      this.deltas = null;
      this.bump();
      return;
    }
    // 桌上筹码为 0 的玩家自动再带入 1,000（FR-045；账户筹码不变，A-07）
    const rebuys: string[] = [];
    for (const { s } of seatsIn) {
      if (s.kind === 'bot') s.stack = BUY_IN; // 电脑玩家每手按 1,000 参与（FR-065）
      else if (s.stack <= 0) {
        s.stack = BUY_IN;
        rebuys.push(`${this.nameOf(s)} 自动再带入 1,000`);
      }
      s.waitingNextHand = false;
    }
    const seatNos = seatsIn.map((x) => x.i);
    let button: number;
    if (this.rig?.buttonSeat !== undefined && seatNos.includes(this.rig.buttonSeat)) button = this.rig.buttonSeat;
    else if (this.lastButton === null) button = seatNos[0];
    else button = seatNos.find((n) => n > this.lastButton!) ?? seatNos[0];
    const deck = this.rig?.deck ? deckWithPrefix(this.rig.deck) : shuffled();
    this.rig = null;
    this.lastButton = button;
    this.handNo++;
    this.handId = randomUUID();
    this.deltas = null;
    this.hand = startHand(
      seatsIn.map(({ i, s }) => ({
        seat: i,
        userId: s.kind === 'human' ? s.userId : null,
        botNo: s.kind === 'bot' ? s.botNo : null,
        username: this.nameOf(s),
        stack: s.stack,
      })),
      button,
      deck,
    );
    this.hand.log.unshift(`第 ${this.handNo} 手`, ...this.pendingLog, ...rebuys);
    this.pendingLog = [];
    log.info('德扑开局', { event: 'poker_hand_start', roomId: this.id, handNo: this.handNo, players: seatsIn.length });
    if (this.hand.result) this.onHandEnd();
    else this.armActionTimer();
    this.bump();
  }

  // ---------- 行动与限时 ----------
  private armActionTimer(ms = this.host.timing.actionMs): void {
    this.host.clock.clearTimeout(this.actionTimer);
    const h = this.hand;
    if (!h || h.result || h.toAct === null) {
      this.actionDeadline = null;
      return;
    }
    // 电脑玩家的回合不设 30 秒限时（R7）
    if (this.seats[h.toAct]?.kind === 'bot') {
      this.armBotTimer();
      return;
    }
    this.actionDeadline = this.host.clock.now() + ms;
    const seq = h.actionSeq;
    const handNo = this.handNo;
    this.actionTimer = this.host.clock.setTimeout(() => {
      try {
        const cur = this.hand;
        if (!cur || cur.result || this.handNo !== handNo || cur.actionSeq !== seq || cur.toAct === null) return;
        const seat = cur.toAct;
        const sp = this.seats[seat];
        const hp = cur.players.find((p) => p.seat === seat)!;
        if (sp?.kind === 'human' && !hp.timedOut) sp.timeoutStreak++;
        forceFold(cur, seat, 'timeout');
        log.info('德扑超时自动弃牌', { event: 'poker_timeout', roomId: this.id, seat });
        if (cur.result) this.onHandEnd();
        else this.armActionTimer();
        this.bump();
      } catch (err) {
        log.error('德扑超时处理出错', { event: 'timer_error', roomId: this.id, err });
      }
    }, ms);
  }

  setActionDeadline(ms: number): void {
    if (this.handActive()) this.armActionTimer(ms);
  }

  action(uid: number, action: unknown, amount: unknown, actionSeq: unknown): void {
    const h = this.hand;
    if (!h || h.result) throw Errors.gameNotActive('现在没有进行中的牌局');
    const seat = this.seatOf(uid);
    const hp = seat === null ? undefined : h.players.find((p) => p.seat === seat);
    if (seat === null || !hp) throw Errors.gameNotActive('你不在本手牌中，下一手开始参与');
    if (h.toAct !== seat) throw new ApiError(409, 'NOT_YOUR_TURN', '还没轮到你行动');
    if (typeof actionSeq !== 'number' || actionSeq !== h.actionSeq) throw Errors.stale();
    if (!['fold', 'check', 'call', 'bet', 'raise', 'allin'].includes(action as string)) throw Errors.badRequest('未知的动作');
    try {
      act(h, seat, action as ActionKind, amount as number | undefined);
    } catch (e) {
      if (e instanceof HandError) {
        const status = e.code === 'NOT_YOUR_TURN' ? 409 : e.code === 'BAD_REQUEST' ? 400 : 422;
        throw new ApiError(status, e.code, e.message, { reason: e.reason, details: e.details });
      }
      throw e;
    }
    const me = this.seats[seat];
    if (me?.kind === 'human') me.timeoutStreak = 0;
    if (h.result) this.onHandEnd();
    else this.armActionTimer();
    this.bump();
  }

  // ---------- 每手结算（FR-044） ----------
  private onHandEnd(): void {
    const h = this.hand!;
    this.host.clock.clearTimeout(this.actionTimer);
    this.actionDeadline = null;
    // 桌上筹码回写到座位
    for (const p of h.players) {
      const sp = this.seats[p.seat];
      if (sp && this.same(sp, p)) sp.stack = p.stack;
    }
    // 只结算真人（电脑玩家没有账户，FR-065）
    const ds = h.result!.deltas.flatMap((d) => (d.userId === null ? [] : [{ ...d, userId: d.userId }]));
    this.deltas = ds.map((d) => {
      const cur = this.host.userInfo(d.userId)?.pokerChips ?? 0;
      return { userId: d.userId, username: d.username, before: cur, after: cur + d.delta, delta: d.delta, applied: false };
    });
    this.settle(ds.map((d) => ({ userId: d.userId, delta: d.delta })), this.deltas);
    // 被移除的电脑玩家打完本手后离座（FR-067）
    for (let i = 0; i < SEATS; i++) {
      const sp = this.seats[i];
      if (sp?.kind === 'bot' && sp.removing) {
        this.seats[i] = null;
        h.log.push(`${botName(sp.botNo)} 离座`);
      }
    }
    // 连续 2 手超时自动离桌（FR-047）
    for (let i = 0; i < SEATS; i++) {
      const sp = this.seats[i];
      if (sp?.kind === 'human' && sp.timeoutStreak >= 2) {
        this.seats[i] = null;
        this.notices.set(sp.userId, 'auto_left');
        log.info('连续超时自动离桌', { event: 'poker_auto_leave', roomId: this.id, userId: sp.userId });
      }
    }
    log.info('德扑一手结束', { event: 'poker_hand_end', roomId: this.id, handNo: this.handNo });
    this.scheduleNext();
  }

  /** 按本手 handId 结算并持续重试，直到确认计入（计划 R1、R2、§5.1） */
  private settle(entries: { userId: number; delta: number }[], view: DeltaEntry[] | null): void {
    const handId = this.handId;
    const handNo = this.handNo;
    const st = { handId, attempts: 0, pending: true };
    this.settlement = st;
    settleWithRetry(
      () => {
        let afterCommit: (() => void) | undefined;
        if (this.settlementFault > 0) {
          this.settlementFault--;
          afterCommit = () => {
            throw new Error('simulated ack loss');
          };
        }
        return this.host.settlePokerHand({ handId, roomId: this.id, handNo, entries }, afterCommit ? { afterCommit } : undefined);
      },
      this.host.clock,
      {
        roomId: this.id,
        handNo,
        onAttempt: (n) => {
          st.attempts = n;
          if (n > 1) this.bump();
        },
      },
    )
      .then((rows) => {
        for (const e of view ?? []) {
          const r = rows.find((x) => x.userId === e.userId);
          if (r) Object.assign(e, { before: r.before, after: r.after, applied: true });
        }
        this.host.updateUserInfo(rows.map((r) => ({ userId: r.userId, pokerChips: r.after })));
      })
      .catch((err) => log.error('德扑结算出错', { event: 'settlement_error', roomId: this.id, handNo, err }))
      .finally(() => {
        st.pending = false;
        this.bump();
      });
  }

  // ---------- 快照（FR-043：他人底牌只在摊牌亮出后出现） ----------
  snapshot(viewer: number) {
    const h = this.hand;
    const mySeat = this.seatOf(viewer);
    const myHandP = h ? h.players.find((p) => p.userId === viewer && !p.left) : undefined;
    const seats = this.seats.map((sp, i) => {
      if (!sp) return { seat: i, player: null };
      const hp = h ? h.players.find((p) => p.seat === i && this.same(sp, p)) : undefined;
      const human = sp.kind === 'human';
      return {
        seat: i,
        player: {
          kind: sp.kind,
          userId: human ? sp.userId : null,
          botNo: human ? null : sp.botNo,
          username: this.nameOf(sp),
          removing: human ? false : sp.removing,
          isOwner: human && sp.userId === this.ownerId,
          stack: hp ? hp.stack : sp.stack,
          connected: human ? this.host.isOnline(sp.userId) : true,
          inHand: !!hp && !h!.result,
          folded: hp ? hp.folded : false,
          allIn: hp ? hp.allIn : false,
          bet: hp ? hp.bet : 0,
          lastAction: hp ? hp.lastAction : null,
          waitingNextHand: sp.waitingNextHand,
          timeoutStreak: human ? sp.timeoutStreak : 0,
        },
      };
    });
    let hand = null;
    if (h) {
      hand = {
        handNo: this.handNo,
        phase: h.phase,
        buttonSeat: h.buttonSeat,
        sbSeat: h.sbSeat,
        bbSeat: h.bbSeat,
        board: h.board,
        pots: displayPots(h),
        currentBet: h.currentBet,
        withBots: h.players.some((p) => p.botNo !== null),
        toActSeat: h.toAct,
        actionDeadline: h.result ? null : this.actionDeadline,
        actionSeq: h.actionSeq,
        myHole: myHandP ? myHandP.hole : null,
        myOptions: myHandP && !h.result && h.toAct === myHandP.seat && mySeat === myHandP.seat ? options(h, myHandP.seat) : null,
        shown: h.shown,
        // 摊牌亮出的每手牌的牌型名（只读展示字段，实现中自定的事项）
        handNames: Object.fromEntries(Object.entries(h.shown).map(([seat, hole]) => [seat, best7([...hole, ...h.board]).name])),
        result: h.result
          ? {
              pots: h.result.pots,
              deltas: this.deltas ?? [],
              settlementPending: this.settlement?.handId === this.handId ? this.settlement.pending : false,
              settlementAttempts: this.settlement?.handId === this.handId ? Math.max(1, this.settlement.attempts) : 1,
            }
          : null,
        log: h.log,
      };
    }
    return {
      roomId: this.id,
      game: 'poker' as const,
      kind: 'poker' as const,
      name: this.name,
      version: this.version,
      serverNow: this.host.clock.now(),
      config: { seats: SEATS, smallBlind: SMALL_BLIND, bigBlind: BIG_BLIND, buyIn: BUY_IN, actionSeconds: Math.round(this.host.timing.actionMs / 1000), minPlayers: 2 },
      status: this.handActive() ? 'playing' : 'waiting',
      nextHandAt: this.nextHandAt,
      me: {
        userId: viewer,
        seat: mySeat,
        isOwner: viewer === this.ownerId,
        accountChips: this.host.userInfo(viewer)?.pokerChips ?? 0,
        notice: this.notices.get(viewer) ?? null,
      },
      counts: { seated: this.seated(), bots: this.bots(), humanMembers: this.members.size },
      seats,
      hand,
    };
  }

  // ---------- 造数入口 ----------
  setSettlementFault(n: number): void {
    this.settlementFault = n;
  }

  rigNextHand(deck: unknown, buttonSeat: unknown): void {
    const rig: { deck?: string[]; buttonSeat?: number } = {};
    if (deck !== undefined) {
      if (!Array.isArray(deck) || !deck.every(isCard) || new Set(deck).size !== deck.length || deck.length > 52) throw Errors.badRequest('deck 不正确');
      rig.deck = deck as string[];
    }
    if (buttonSeat !== undefined) {
      if (typeof buttonSeat !== 'number' || !Number.isInteger(buttonSeat) || buttonSeat < 0 || buttonSeat >= SEATS) throw Errors.badRequest('buttonSeat 不正确');
      rig.buttonSeat = buttonSeat;
    }
    this.rig = rig;
  }
}

export const createPokerRoom: RoomFactory = ({ id, name, owner, host }) => new PokerTable(id, name, owner, host);
