// 象棋房间与对局控制器（FR-020～FR-035、FR-053）
import { randomInt, randomUUID } from 'node:crypto';
import type { TimerHandle } from '../clock.js';
import { ApiError, Errors } from '../http/errors.js';
import { log } from '../log.js';
import type { RoomFactory } from '../rooms/registry.js';
import type { BalanceEntry } from '../db/users.js';
import type { GameRoom, MemberInfo, Mode, RoomHost, RoomSummary, Settlement } from '../rooms/types.js';
import { chooseMove } from './ai.js';
import { DrawTracker, type DrawReason } from './draws.js';
import { moveText } from './notation.js';
import { allLegalMoves, applyMove, checkMove, gameStatus, inCheck, legalTargets } from './rules.js';
import { newBoard } from './setup.js';
import { fromName, other, startPosType, toName, type Board, type PieceType, type Side } from './types.js';

export type EndReason = 'checkmate' | 'stalemate' | 'timeout' | 'resign' | 'leave' | 'draw_agreed' | DrawReason;
const AI = -1; // 电脑在对局中的“用户 id”

interface Player {
  userId: number;
  joinedAt: number;
  ready: boolean;
}

interface MoveRecord {
  no: number;
  side: Side;
  from: string;
  to: string;
  text: string;
  revealed: PieceType | null;
  captured: PieceType | null;
}

interface GameState {
  /** 本局对局标识（编码计划 K1）：结算去重与日志定位 */
  gameId: string;
  gameNo: number;
  board: Board;
  turn: Side;
  moveNo: number;
  sides: Record<Side, number>; // userId 或 AI
  lastMove: { from: string; to: string } | null;
  captured: Record<Side, PieceType[]>;
  moves: MoveRecord[];
  turnDeadline: number | null;
  drawOffer: { from: Side } | null;
  lastDrawDeclinedBy: Side | null;
  result: { winner: Side | null; reason: EndReason; settlement: Settlement } | null;
  tracker: DrawTracker;
}

export class XiangqiRoom implements GameRoom {
  readonly game = 'xiangqi' as const;
  readonly createdAt: number;
  version = 0;
  ownerId: number | null;
  private players: Player[] = [];
  g: GameState | null = null;
  private gameCount = 0;
  private turnTimer: TimerHandle | null = null;
  private aiTimer: TimerHandle | null = null;
  private disposed = false;

  constructor(readonly id: string, readonly name: string, readonly mode: Mode, owner: MemberInfo, private host: RoomHost) {
    this.createdAt = host.clock.now();
    this.ownerId = owner.userId;
    this.players.push({ userId: owner.userId, joinedAt: this.createdAt, ready: false });
    if (mode === 'ai') this.startGame();
  }

  // ---------- 房间 ----------
  memberIds(): number[] {
    return this.players.map((p) => p.userId);
  }
  hasMember(uid: number): boolean {
    return this.players.some((p) => p.userId === uid);
  }
  get phase(): 'waiting' | 'ready' | 'playing' | 'ended' {
    if (this.g && !this.g.result) return 'playing';
    if (this.g && this.g.result) return 'ended';
    return this.players.length >= 2 ? 'ready' : 'waiting';
  }

  summary(): RoomSummary | null {
    if (this.mode === 'ai') return null;
    const owner = this.host.userInfo(this.ownerId ?? -1);
    const n = this.players.length;
    return {
      id: this.id,
      game: 'xiangqi',
      name: this.name,
      owner: { username: owner?.username ?? '', xiangqiScore: owner?.xiangqiScore ?? null },
      players: n,
      bots: 0,
      capacity: 2,
      status: n >= 2 ? 'playing' : 'waiting',
      joinable: n < 2,
      createdAt: this.createdAt,
    };
  }

  join(user: MemberInfo): void {
    if (this.mode === 'ai') throw new ApiError(409, 'ROOM_NOT_JOINABLE', '这是人机对局，不能加入', { reason: 'AI' });
    if (this.players.length >= 2) throw new ApiError(409, 'ROOM_NOT_JOINABLE', '房间已有两名玩家，对局进行中', { reason: 'PLAYING' });
    this.players.push({ userId: user.userId, joinedAt: this.host.clock.now(), ready: false });
    // 新对手加入：上一局的结果不再显示，双方重新准备
    if (this.g && this.g.result) this.g = null;
  }

  async leave(uid: number): Promise<Settlement | null> {
    let settlement: Settlement | null = null;
    if (this.g && !this.g.result && this.sideOf(uid)) {
      settlement = await this.endGame(other(this.sideOf(uid)!), 'leave');
    }
    this.players = this.players.filter((p) => p.userId !== uid);
    for (const p of this.players) p.ready = false;
    // 这次离开结束了对局时，保留结果，留下的一方要看到胜负与积分结算（FR-033）；
    // 新对手加入时（join）再清掉。对局早已结束后再离开的，照旧回到等待状态。
    if (this.mode === 'online' && this.g && this.g.result && !settlement) this.g = null;
    return settlement;
  }

  inGame(uid: number): boolean {
    return this.phase === 'playing' && this.sideOf(uid) !== null;
  }

  myTurnDeadline(uid: number): number | null {
    const g = this.g;
    if (!g || g.result) return null;
    return g.sides[g.turn] === uid ? g.turnDeadline : null;
  }

  dispose(): void {
    this.disposed = true;
    this.host.clock.clearTimeout(this.turnTimer);
    this.host.clock.clearTimeout(this.aiTimer);
  }

  private sideOf(uid: number): Side | null {
    const g = this.g;
    if (!g) return null;
    if (g.sides.red === uid) return 'red';
    if (g.sides.black === uid) return 'black';
    return null;
  }

  private bump(): void {
    if (!this.disposed) this.host.bump(this.id);
  }

  // ---------- 对局 ----------
  private startGame(): void {
    this.gameCount++;
    let red: number, black: number;
    if (this.mode === 'ai') {
      red = this.players[0].userId;
      black = AI;
    } else {
      const [a, b] = this.players;
      [red, black] = randomInt(2) === 0 ? [a.userId, b.userId] : [b.userId, a.userId];
    }
    for (const p of this.players) p.ready = false;
    const board = newBoard();
    const tracker = new DrawTracker();
    tracker.start(board, 'red');
    const gameId = randomUUID();
    this.g = {
      gameId,
      gameNo: this.gameCount,
      board,
      turn: 'red',
      moveNo: 0,
      sides: { red, black },
      lastMove: null,
      captured: { red: [], black: [] },
      moves: [],
      turnDeadline: null,
      drawOffer: null,
      lastDrawDeclinedBy: null,
      result: null,
      tracker,
    };
    this.startTurn();
    log.info('象棋开局', { event: 'xiangqi_start', roomId: this.id, gameId, gameNo: this.gameCount, mode: this.mode });
  }

  /** 轮到下一方：真人计时（电脑不计时），电脑延迟后走 */
  private startTurn(): void {
    const g = this.g!;
    this.host.clock.clearTimeout(this.turnTimer);
    this.host.clock.clearTimeout(this.aiTimer);
    if (g.sides[g.turn] === AI) {
      g.turnDeadline = null;
      this.aiTimer = this.host.clock.setTimeout(() => this.aiMove(), this.host.timing.aiDelayMs);
    } else {
      this.setDeadline(this.host.timing.turnMs);
    }
  }

  setDeadline(msFromNow: number): void {
    const g = this.g;
    if (!g || g.result || g.sides[g.turn] === AI) return;
    this.host.clock.clearTimeout(this.turnTimer);
    g.turnDeadline = this.host.clock.now() + msFromNow;
    const gameNo = g.gameNo;
    const moveNo = g.moveNo;
    this.turnTimer = this.host.clock.setTimeout(() => {
      const cur = this.g;
      if (!cur || cur.result || cur.gameNo !== gameNo || cur.moveNo !== moveNo) return;
      log.info('象棋超时判负', { event: 'xiangqi_timeout', roomId: this.id });
      this.endGame(other(cur.turn), 'timeout').catch((err) => log.error('超时结算出错', { event: 'timer_error', err }));
    }, msFromNow);
  }

  private aiMove(): void {
    const g = this.g;
    if (!g || g.result || g.sides[g.turn] !== AI || this.disposed) return;
    try {
      const m = chooseMove(g.board, g.turn, g.captured);
      if (!m) return; // 不会发生：没有合法走法时对局已结束
      void this.doMove(g.turn, m.from, m.to);
    } catch (err) {
      log.error('电脑走子出错', { event: 'ai_error', roomId: this.id, err });
    }
  }

  ready(uid: number, ready: boolean): void {
    if (this.mode === 'ai') throw new ApiError(409, 'NOT_AVAILABLE_IN_AI', '人机对局不需要准备');
    if (this.phase === 'playing') throw Errors.gameNotActive('对局进行中');
    const p = this.players.find((x) => x.userId === uid)!;
    p.ready = ready;
    if (this.players.length === 2 && this.players.every((x) => x.ready)) this.startGame();
    this.bump();
  }

  rematch(uid: number): void {
    if (this.mode !== 'ai') throw new ApiError(409, 'GAME_NOT_ACTIVE', '联机对局请双方点“准备”开始新局');
    if (this.phase === 'playing') throw Errors.gameNotActive('对局还没结束');
    void uid;
    this.startGame();
    this.bump();
  }

  async move(uid: number, fromS: unknown, toS: unknown, moveNo: unknown): Promise<void> {
    const g = this.g;
    if (!g || g.result) throw Errors.gameNotActive();
    const side = this.sideOf(uid);
    if (!side) throw Errors.notInRoom();
    if (g.turn !== side) throw new ApiError(409, 'NOT_YOUR_TURN', '还没轮到你走');
    if (typeof moveNo !== 'number' || !Number.isInteger(moveNo)) throw Errors.badRequest('缺少 moveNo');
    if (moveNo !== g.moveNo) throw Errors.stale();
    const from = fromName(fromS);
    const to = fromName(toS);
    if (from === null || to === null) throw Errors.badRequest('坐标不正确');
    const chk = checkMove(g.board, side, from, to);
    if (!chk.ok) throw new ApiError(422, 'ILLEGAL_MOVE', chk.message, { reason: chk.reason });
    await this.doMove(side, from, to);
  }

  private async doMove(side: Side, from: number, to: number): Promise<void> {
    const g = this.g!;
    const before = g.board;
    const r = applyMove(before, from, to);
    const text = moveText(before, from, to, r.revealed, r.captured ? r.captured.type : null);
    g.board = r.board;
    g.moveNo++;
    g.moves.push({ no: g.moveNo, side, from: toName(from), to: toName(to), text, revealed: r.revealed, captured: r.captured ? r.captured.type : null });
    g.lastMove = { from: toName(from), to: toName(to) };
    if (r.captured) g.captured[r.captured.side].push(r.captured.type);
    // 被求和方直接走子视为拒绝（S5）
    if (g.drawOffer && g.drawOffer.from !== side) {
      g.drawOffer = null;
      g.lastDrawDeclinedBy = side;
    }
    const opp = other(side);
    const status = gameStatus(g.board, opp);
    if (status) {
      await this.endGame(side, status);
      return;
    }
    const draw = g.tracker.record(g.board, opp, side, inCheck(g.board, opp), !!(r.captured || r.revealed));
    if (draw) {
      await this.endGame(draw.winner, draw.reason);
      return;
    }
    g.turn = opp;
    this.startTurn();
    this.bump();
  }

  async resign(uid: number): Promise<void> {
    const g = this.g;
    if (!g || g.result) throw Errors.gameNotActive();
    const side = this.sideOf(uid);
    if (!side) throw Errors.notInRoom();
    await this.endGame(other(side), 'resign');
  }

  drawOffer(uid: number): void {
    if (this.mode === 'ai') throw new ApiError(409, 'NOT_AVAILABLE_IN_AI', '人机对局不能求和');
    const g = this.g;
    if (!g || g.result) throw Errors.gameNotActive();
    const side = this.sideOf(uid);
    if (!side) throw Errors.notInRoom();
    if (g.drawOffer) throw new ApiError(409, 'DRAW_OFFER_PENDING', '已有一个求和在等待答复');
    g.drawOffer = { from: side };
    g.lastDrawDeclinedBy = null;
    this.bump();
  }

  async drawResponse(uid: number, accept: unknown): Promise<void> {
    const g = this.g;
    if (this.mode === 'ai') throw new ApiError(409, 'NOT_AVAILABLE_IN_AI', '人机对局不能求和');
    if (!g || g.result) throw Errors.gameNotActive();
    if (typeof accept !== 'boolean') throw Errors.badRequest('accept 须为 true 或 false');
    const side = this.sideOf(uid);
    if (!side) throw Errors.notInRoom();
    if (!g.drawOffer || g.drawOffer.from === side) throw new ApiError(409, 'NO_DRAW_OFFER', '没有需要答复的求和');
    if (accept) {
      g.drawOffer = null;
      await this.endGame(null, 'draw_agreed');
      return;
    }
    g.drawOffer = null;
    g.lastDrawDeclinedBy = side;
    this.bump();
  }

  /**
   * 结束对局并结算（FR-033、FR-016～FR-020）。winner 为 null 表示和棋。
   * 联机分出胜负：第一次写库在本次请求内完成；失败时保持“结算中”，由后台持续重试，计入后自动推送（编码计划 K3、§5.2）。
   */
  private async endGame(winner: Side | null, reason: EndReason): Promise<Settlement> {
    const g = this.g!;
    this.host.clock.clearTimeout(this.turnTimer);
    this.host.clock.clearTimeout(this.aiTimer);
    g.turnDeadline = null;
    g.drawOffer = null;
    const humans = (['red', 'black'] as Side[]).map((s) => g.sides[s]).filter((u) => u !== AI);
    const current = (u: number) => this.host.userInfo(u)?.xiangqiScore ?? 0;
    const name = (u: number) => this.host.userInfo(u)?.username ?? '';
    const rated = this.mode === 'online';
    const flat = () => humans.map((u) => ({ userId: u, username: name(u), before: current(u), after: current(u), delta: 0 }));
    const settlement: Settlement = { rated, applied: false, pending: false, attempts: 0, entries: flat() };
    g.result = { winner, reason, settlement };
    if (!rated || winner === null) {
      settlement.applied = true;
      this.bump();
      log.info('象棋结束', { event: 'xiangqi_end', roomId: this.id, gameId: g.gameId, reason, rated });
      return settlement;
    }
    settlement.pending = true;
    const apply = (entries: BalanceEntry[]) => {
      settlement.entries = entries;
      settlement.applied = true;
      settlement.pending = false;
      this.host.updateUserInfo(entries.map((e) => ({ userId: e.userId, xiangqiScore: e.after })));
    };
    // 正常情况下不先推送“结算中”，避免页面闪一下（编码计划 §5.2）
    const entries = await this.host.settleXiangqi(
      { gameId: g.gameId, roomId: this.id, gameNo: g.gameNo, winnerId: g.sides[winner], loserId: g.sides[other(winner)] },
      {
        onAttempt: (n) => {
          settlement.attempts = n;
        },
        onApplied: (rows) => {
          apply(rows);
          this.bump();
        },
      },
    );
    if (entries) apply(entries);
    this.bump();
    log.info('象棋结束', { event: 'xiangqi_end', roomId: this.id, gameId: g.gameId, reason, rated, applied: settlement.applied });
    return settlement;
  }

  // ---------- 快照（FR-023：暗子不含种类） ----------
  snapshot(viewer: number) {
    const g = this.g;
    const mySide = this.sideOf(viewer);
    const players = this.players.map((p) => {
      const info = this.host.userInfo(p.userId);
      return {
        userId: p.userId,
        username: info?.username ?? '',
        xiangqiScore: info?.xiangqiScore ?? null,
        isAi: false,
        isOwner: p.userId === this.ownerId,
        side: this.sideOf(p.userId),
        ready: p.ready,
        connected: this.host.isOnline(p.userId),
      };
    });
    if (this.mode === 'ai') {
      players.push({ userId: null as unknown as number, username: '电脑', xiangqiScore: null, isAi: true, isOwner: false, side: g ? 'black' : null, ready: true, connected: true });
    }
    let game = null;
    if (g && (this.phase === 'playing' || this.phase === 'ended')) {
      const myTurn = !g.result && mySide !== null && g.turn === mySide;
      const legal: Record<string, string[]> = {};
      if (myTurn) {
        for (let i = 0; i < 90; i++) {
          const p = g.board[i];
          if (!p || p.side !== mySide) continue;
          const ts = legalTargets(g.board, i);
          if (ts.length) legal[toName(i)] = ts.map(toName);
        }
      }
      game = {
        gameId: g.gameId,
        gameNo: g.gameNo,
        turn: g.turn,
        moveNo: g.moveNo,
        board: g.board.flatMap((p, i) =>
          p ? [p.hidden ? { sq: toName(i), side: p.side, hidden: true } : { sq: toName(i), side: p.side, hidden: false, type: p.type }] : [],
        ),
        lastMove: g.lastMove,
        inCheck: g.result ? null : inCheck(g.board, g.turn) ? g.turn : null,
        captured: g.captured,
        moves: g.moves,
        turnDeadline: g.turnDeadline,
        legalMoves: legal,
        drawOffer: g.drawOffer,
        lastDrawDeclinedBy: g.lastDrawDeclinedBy,
        result: g.result,
      };
    }
    // 计划 §4.5 的快照里 "game" 写了两次（"xiangqi" 与对局对象），按 JSON 后者生效；
    // 游戏种类另由只读字段 kind 给出（实现中自定的事项）。
    return {
      roomId: this.id,
      kind: 'xiangqi' as const,
      mode: this.mode,
      name: this.name,
      version: this.version,
      serverNow: this.host.clock.now(),
      phase: this.phase,
      players,
      mySide,
      game,
    };
  }

  // ---------- 造数入口（D11） ----------
  layout() {
    const g = this.g;
    if (!g) return { pieces: [] };
    return { pieces: g.board.flatMap((p, i) => (p ? [{ sq: toName(i), side: p.side, type: p.type, hidden: p.hidden }] : [])) };
  }

  setPosition(pieces: unknown, turn: unknown): void {
    const g = this.g;
    if (!g || g.result) throw Errors.gameNotActive();
    if (!Array.isArray(pieces) || (turn !== 'red' && turn !== 'black')) throw Errors.badRequest('pieces 与 turn 不正确');
    const TYPES = ['king', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'pawn'];
    const b: Board = new Array(90).fill(null);
    for (const x of pieces as any[]) {
      const i = fromName(x?.sq);
      if (i === null || (x.side !== 'red' && x.side !== 'black') || !TYPES.includes(x.type) || b[i]) throw Errors.badRequest('棋子不正确');
      let posType = x.type as PieceType;
      if (x.hidden) {
        const st = startPosType(x.side, i);
        if (!st || st === 'king') throw Errors.badRequest('暗子必须位于该方的开局位置');
        posType = st;
      }
      b[i] = { side: x.side, type: x.type, hidden: !!x.hidden, posType };
    }
    if (!b.some((p) => p?.type === 'king' && p.side === 'red') || !b.some((p) => p?.type === 'king' && p.side === 'black')) {
      throw Errors.badRequest('双方都必须有将帅');
    }
    g.board = b;
    g.turn = turn;
    g.drawOffer = null;
    g.tracker.start(b, turn);
    if (allLegalMoves(b, turn).length === 0) throw Errors.badRequest('该局面轮走方无棋可走');
    this.startTurn();
    this.bump();
  }
}

export const createXiangqiRoom: RoomFactory = ({ id, name, mode, owner, host }) => new XiangqiRoom(id, name, mode ?? 'online', owner, host);
