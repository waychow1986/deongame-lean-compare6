// 德扑牌桌控制器（计划 §5.4、FR-040～FR-047、A-06、A-07、A-10）
import type { TimerHandle } from '../clock.js';
import { ApiError, Errors } from '../http/errors.js';
import { log } from '../log.js';
import type { RoomFactory } from '../rooms/registry.js';
import type { GameRoom, MemberInfo, RoomHost, RoomSummary } from '../rooms/types.js';
import { deckWithPrefix, isCard, shuffled } from './cards.js';
import { best7 } from './evaluator.js';
import { act, BIG_BLIND, displayPots, forceFold, HandError, options, SMALL_BLIND, startHand, type ActionKind, type Hand } from './hand.js';

export const SEATS = 9;
export const BUY_IN = 1000;

interface SeatPlayer {
  userId: number;
  stack: number;
  waitingNextHand: boolean;
  timeoutStreak: number;
}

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
  private settling = false;
  private notices = new Map<number, string>();
  private disposed = false;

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
  private seatOf(uid: number): number | null {
    const i = this.seats.findIndex((s) => s?.userId === uid);
    return i < 0 ? null : i;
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
      capacity: 9,
      status: n >= SEATS ? 'full' : this.handActive() ? 'open' : 'waiting',
      joinable: n < SEATS,
      createdAt: this.createdAt,
    };
  }

  join(user: MemberInfo): void {
    if (this.seated() >= SEATS) throw new ApiError(409, 'ROOM_FULL', '牌桌已满');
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
    if (this.seated() < 2 && !this.handActive()) this.cancelNextHand();
    log.info('离桌', { event: 'poker_stand', roomId: this.id, userId: sp.userId, kind });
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
  }

  private bump(): void {
    if (!this.disposed) this.host.bump(this.id);
  }

  // ---------- 入座与开局 ----------
  sit(uid: number, seat: unknown): void {
    if (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 0 || seat >= SEATS) throw Errors.badRequest('座位号不正确');
    if (this.seatOf(uid) !== null) throw new ApiError(409, 'ALREADY_SEATED', '你已经坐下了');
    if (this.seated() >= SEATS) throw new ApiError(409, 'ROOM_FULL', '牌桌已满');
    if (this.seats[seat]) throw new ApiError(409, 'SEAT_TAKEN', '这个座位刚被别人坐下了，请换一个');
    this.seats[seat] = { userId: uid, stack: BUY_IN, waitingNextHand: this.handActive(), timeoutStreak: 0 };
    this.notices.delete(uid);
    log.info('入座', { event: 'poker_sit', roomId: this.id, userId: uid, seat });
    this.maybeScheduleNext();
    this.bump();
  }

  private maybeScheduleNext(): void {
    if (this.handActive() || this.nextHandAt !== null || this.seated() < 2) return;
    this.scheduleNext();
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
    if (seatsIn.length < 2) {
      this.hand = null;
      this.deltas = null;
      this.bump();
      return;
    }
    // 桌上筹码为 0 的玩家自动再带入 1,000（FR-045；账户筹码不变，A-07）
    const rebuys: string[] = [];
    for (const { s } of seatsIn) {
      if (s.stack <= 0) {
        s.stack = BUY_IN;
        rebuys.push(`${this.host.userInfo(s.userId)?.username ?? ''} 自动再带入 1,000`);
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
    this.deltas = null;
    this.hand = startHand(
      seatsIn.map(({ i, s }) => ({ seat: i, userId: s.userId, username: this.host.userInfo(s.userId)?.username ?? '', stack: s.stack })),
      button,
      deck,
    );
    this.hand.log.unshift(`第 ${this.handNo} 手`, ...rebuys);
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
        if (sp && !hp.timedOut) sp.timeoutStreak++;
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
    this.seats[seat]!.timeoutStreak = 0;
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
      if (sp && sp.userId === p.userId) sp.stack = p.stack;
    }
    const ds = h.result!.deltas;
    this.deltas = ds.map((d) => {
      const cur = this.host.userInfo(d.userId)?.pokerChips ?? 0;
      return { userId: d.userId, username: d.username, before: cur, after: cur + d.delta, delta: d.delta, applied: false };
    });
    this.settling = true;
    const entries = this.deltas;
    this.host
      .applyPokerDeltas(ds.map((d) => ({ userId: d.userId, delta: d.delta })))
      .then((rows) => {
        for (const e of entries) {
          const r = rows.find((x) => x.userId === e.userId);
          if (r) Object.assign(e, { before: r.before, after: r.after, applied: true });
        }
        this.host.updateUserInfo(rows.map((r) => ({ userId: r.userId, pokerChips: r.after })));
      })
      .catch((err) => log.error('德扑筹码结算写库失败', { event: 'settlement_failed', roomId: this.id, err }))
      .finally(() => {
        this.settling = false;
        this.bump();
      });
    // 连续 2 手超时自动离桌（FR-047）
    for (let i = 0; i < SEATS; i++) {
      const sp = this.seats[i];
      if (sp && sp.timeoutStreak >= 2) {
        this.seats[i] = null;
        this.notices.set(sp.userId, 'auto_left');
        log.info('连续超时自动离桌', { event: 'poker_auto_leave', roomId: this.id, userId: sp.userId });
      }
    }
    log.info('德扑一手结束', { event: 'poker_hand_end', roomId: this.id, handNo: this.handNo });
    this.scheduleNext();
  }

  // ---------- 快照（FR-043：他人底牌只在摊牌亮出后出现） ----------
  snapshot(viewer: number) {
    const h = this.hand;
    const mySeat = this.seatOf(viewer);
    const myHandP = h ? h.players.find((p) => p.userId === viewer && !p.left) : undefined;
    const seats = this.seats.map((sp, i) => {
      if (!sp) return { seat: i, player: null };
      const hp = h ? h.players.find((p) => p.seat === i && p.userId === sp.userId) : undefined;
      const info = this.host.userInfo(sp.userId);
      return {
        seat: i,
        player: {
          userId: sp.userId,
          username: info?.username ?? '',
          isOwner: sp.userId === this.ownerId,
          stack: hp ? hp.stack : sp.stack,
          connected: this.host.isOnline(sp.userId),
          inHand: !!hp && !h!.result,
          folded: hp ? hp.folded : false,
          allIn: hp ? hp.allIn : false,
          bet: hp ? hp.bet : 0,
          lastAction: hp ? hp.lastAction : null,
          waitingNextHand: sp.waitingNextHand,
          timeoutStreak: sp.timeoutStreak,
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
        toActSeat: h.toAct,
        actionDeadline: h.result ? null : this.actionDeadline,
        actionSeq: h.actionSeq,
        myHole: myHandP ? myHandP.hole : null,
        myOptions: myHandP && !h.result && h.toAct === myHandP.seat && mySeat === myHandP.seat ? options(h, myHandP.seat) : null,
        shown: h.shown,
        // 摊牌亮出的每手牌的牌型名（只读展示字段，实现中自定的事项）
        handNames: Object.fromEntries(Object.entries(h.shown).map(([seat, hole]) => [seat, best7([...hole, ...h.board]).name])),
        result: h.result
          ? { pots: h.result.pots, deltas: this.deltas ?? [], settlementPending: this.settling }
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
      me: { userId: viewer, seat: mySeat, accountChips: this.host.userInfo(viewer)?.pokerChips ?? 0, notice: this.notices.get(viewer) ?? null },
      seats,
      hand,
    };
  }

  // ---------- 造数入口 ----------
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
