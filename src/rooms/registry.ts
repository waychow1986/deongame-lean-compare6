import { randomInt } from 'node:crypto';
import type pg from 'pg';
import type { Clock, TimerHandle } from '../clock.js';
import { settlePokerHand, settleXiangqiGame } from '../db/users.js';
import { ApiError, Errors } from '../http/errors.js';
import { log } from '../log.js';
import type { Presence } from '../presence.js';
import { XiangqiSettler } from '../xiangqi/settlement.js';
import type { LongPoll } from './longpoll.js';
import type { ActiveRoom, GameKind, GameRoom, MemberInfo, Mode, RoomHost, RoomSummary, Settlement, Timing } from './types.js';

export type RoomFactory = (args: { id: string; name: string; mode: Mode | null; owner: MemberInfo; host: RoomHost }) => GameRoom;

export const PAGE_SIZE = 12;

/**
 * 房间注册表（计划 §4.4）：房间号分配、一人一房（A-01）、列表、空房关闭与房主移交（FR-015）、
 * 在线状态巡检（D5）与不在对局中的掉线成员移出（S1）。
 */
export class RoomRegistry {
  rooms = new Map<string, GameRoom>();
  private userRoom = new Map<number, string>();
  private users = new Map<number, MemberInfo>();
  private connected = new Map<string, Map<number, boolean>>();
  private offlineSince = new Map<number, number>();
  private sweepTimer: TimerHandle | null = null;
  private factories: Partial<Record<GameKind, RoomFactory>> = {};
  readonly host: RoomHost;
  /** 联机象棋结算：登记未计入对局并持续重试（编码计划 K3、K4） */
  readonly settler: XiangqiSettler;

  constructor(
    private db: pg.Pool,
    private clock: Clock,
    private presence: Presence,
    private longpoll: LongPoll,
    readonly timing: Timing,
  ) {
    const self = this;
    this.settler = new XiangqiSettler((input, o) => settleXiangqiGame(db, input, o), clock);
    this.host = {
      clock,
      timing,
      bump: (roomId) => self.bump(roomId),
      isOnline: (uid) => presence.isOnline(uid),
      userInfo: (uid) => self.users.get(uid),
      updateUserInfo: (entries) => {
        for (const e of entries) {
          const u = self.users.get(e.userId);
          if (!u) continue;
          if (e.xiangqiScore !== undefined) u.xiangqiScore = e.xiangqiScore;
          if (e.pokerChips !== undefined) u.pokerChips = e.pokerChips;
        }
      },
      settleXiangqi: (input, cb) => self.settler.settle(input, cb),
      settlePokerHand: (input, opts) => settlePokerHand(db, input, opts),
      removeMember: (roomId, uid) => {
        const room = self.rooms.get(roomId);
        if (!room) return;
        self.detach(room, uid);
      },
    };
  }

  register(kind: GameKind, f: RoomFactory): void {
    this.factories[kind] = f;
  }

  start(): void {
    const loop = () => {
      try {
        this.sweep();
      } catch (err) {
        log.error('房间巡检出错', { event: 'sweep_error', err });
      }
      this.sweepTimer = this.clock.setTimeout(loop, 1000);
    };
    this.sweepTimer = this.clock.setTimeout(loop, 1000);
  }

  stop(): void {
    this.settler.reportUnsettled('shutdown');
    this.clock.clearTimeout(this.sweepTimer);
    for (const r of this.rooms.values()) r.dispose();
    this.rooms.clear();
    this.userRoom.clear();
  }

  /** 每次已登录请求刷新缓存的用户名、积分、筹码。 */
  rememberUser(u: MemberInfo): void {
    const cur = this.users.get(u.userId);
    if (cur) {
      cur.username = u.username;
      cur.xiangqiScore = u.xiangqiScore;
      cur.pokerChips = u.pokerChips;
    } else this.users.set(u.userId, { ...u });
  }

  userInfo(uid: number): MemberInfo | undefined {
    return this.users.get(uid);
  }

  bump(roomId: string): void {
    const r = this.rooms.get(roomId);
    if (!r) return;
    r.version++;
    this.longpoll.wakeRoom(roomId);
  }

  roomOf(userId: number): GameRoom | null {
    const id = this.userRoom.get(userId);
    return id ? this.rooms.get(id) ?? null : null;
  }

  private newId(): string {
    for (let i = 0; i < 10000; i++) {
      const id = String(randomInt(1000, 10000));
      if (!this.rooms.has(id)) return id;
    }
    throw new ApiError(503, 'TOO_MANY_ROOMS', '房间太多了，请稍后再试');
  }

  private assertFree(userId: number): void {
    const r = this.roomOf(userId);
    if (r) {
      throw new ApiError(409, 'ALREADY_IN_ROOM', '你已经在另一个房间里了，请先离开那个房间', {
        details: { roomId: r.id, game: r.game },
      });
    }
  }

  create(user: MemberInfo, game: GameKind, mode: Mode | null, name: string): GameRoom {
    this.assertFree(user.userId);
    this.rememberUser(user);
    const f = this.factories[game];
    if (!f) throw Errors.badRequest('不支持的游戏');
    const id = this.newId();
    // 房间号复用时清除上一个同号房间残留的测试故障注入（编码计划 §3.4）
    this.settler.clearFault(id);
    const room = f({ id, name, mode, owner: { ...user }, host: this.host });
    this.rooms.set(id, room);
    this.userRoom.set(user.userId, id);
    this.offlineSince.delete(user.userId);
    log.info('开房间', { event: 'room_created', roomId: id, game, mode, userId: user.userId });
    return room;
  }

  join(user: MemberInfo, roomId: string): GameRoom {
    const room = this.rooms.get(roomId);
    if (room && room.hasMember(user.userId)) return room;
    this.assertFree(user.userId);
    if (!room) throw Errors.roomNotFound();
    this.rememberUser(user);
    room.join({ ...user });
    this.userRoom.set(user.userId, roomId);
    this.offlineSince.delete(user.userId);
    this.bump(roomId);
    return room;
  }

  async leave(userId: number, roomId?: string): Promise<Settlement | null> {
    const room = this.roomOf(userId);
    if (!room || (roomId !== undefined && room.id !== roomId)) throw Errors.notInRoom();
    const settlement = await room.leave(userId);
    this.detach(room, userId);
    return settlement;
  }

  /** 从房间成员关系中移除（房间实现已处理过离开），处理房主移交与空房关闭。 */
  private detach(room: GameRoom, userId: number): void {
    if (this.userRoom.get(userId) === room.id) this.userRoom.delete(userId);
    const remaining = room.memberIds();
    if (remaining.length === 0) {
      room.dispose();
      this.rooms.delete(room.id);
      this.connected.delete(room.id);
      this.longpoll.wakeRoom(room.id);
      log.info('房间关闭', { event: 'room_closed', roomId: room.id });
      return;
    }
    if (room.ownerId === userId || (room.ownerId !== null && !remaining.includes(room.ownerId))) {
      room.ownerId = remaining[0];
    }
    this.bump(room.id);
  }

  activeRoom(userId: number): ActiveRoom | null {
    const r = this.roomOf(userId);
    if (!r) return null;
    return {
      roomId: r.id,
      game: r.game,
      mode: r.mode,
      name: r.name,
      inGame: r.inGame(userId),
      myTurnDeadline: r.myTurnDeadline(userId),
    };
  }

  list(game: GameKind, filter: 'all' | 'joinable' | 'busy', q: string, page: number): { rooms: RoomSummary[]; page: number; pageSize: number; total: number } {
    const query = q.trim().toLowerCase();
    let items = [...this.rooms.values()]
      .filter((r) => r.game === game)
      .map((r) => r.summary())
      .filter((s): s is RoomSummary => s !== null);
    if (filter === 'joinable') items = items.filter((s) => s.joinable);
    if (filter === 'busy') items = items.filter((s) => !s.joinable);
    if (query) items = items.filter((s) => s.id.startsWith(query) || s.owner.username.toLowerCase().includes(query));
    items.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
    const total = items.length;
    const p = Math.max(1, page);
    return { rooms: items.slice((p - 1) * PAGE_SIZE, p * PAGE_SIZE), page: p, pageSize: PAGE_SIZE, total };
  }

  /** 每秒巡检：在线状态变化时推送；不在对局中的成员掉线超过 idleRemoveMs 移出（S1）。 */
  sweep(): void {
    const now = this.clock.now();
    for (const room of [...this.rooms.values()]) {
      let changed = false;
      let map = this.connected.get(room.id);
      if (!map) this.connected.set(room.id, (map = new Map()));
      for (const uid of room.memberIds()) {
        const online = this.presence.isOnline(uid);
        if (online) this.offlineSince.delete(uid);
        else if (!this.offlineSince.has(uid)) this.offlineSince.set(uid, now);
        if (map.get(uid) !== online) {
          if (map.has(uid)) changed = true;
          map.set(uid, online);
        }
        const keep = room.keepWhileOffline ? room.keepWhileOffline(uid) : room.inGame(uid);
        if (!online && !keep && now - (this.offlineSince.get(uid) ?? now) >= this.timing.idleRemoveMs) {
          log.info('掉线成员移出房间', { event: 'idle_removed', roomId: room.id, userId: uid });
          this.leave(uid, room.id).catch((err) => log.error('移出掉线成员失败', { event: 'idle_remove_error', err }));
        }
      }
      for (const uid of [...map.keys()]) if (!room.hasMember(uid)) map.delete(uid);
      if (changed && this.rooms.has(room.id)) this.bump(room.id);
    }
  }

  /** 掉线开始时间（给对手显示剩余重连时间用） */
  offlineSinceOf(uid: number): number | null {
    return this.offlineSince.get(uid) ?? null;
  }
}
