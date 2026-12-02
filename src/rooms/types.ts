import type { Clock } from '../clock.js';
import type { BalanceEntry, PokerHandSettlement, XiangqiGameSettlement } from '../db/users.js';
import type { SettleCallbacks } from '../xiangqi/settlement.js';

export type GameKind = 'xiangqi' | 'poker';
export type Mode = 'online' | 'ai';

export interface MemberInfo {
  userId: number;
  username: string;
  xiangqiScore: number;
  pokerChips: number;
}

export interface RoomSummary {
  id: string;
  game: GameKind;
  name: string;
  owner: { username: string; xiangqiScore: number | null };
  players: number;
  /** 德扑为在座电脑玩家数，象棋恒为 0 */
  bots: number;
  capacity: 2 | 9;
  status: 'waiting' | 'playing' | 'open' | 'full';
  joinable: boolean;
  createdAt: number;
}

export interface ActiveRoom {
  roomId: string;
  game: GameKind;
  mode: Mode | null;
  name: string;
  inGame: boolean;
  myTurnDeadline: number | null;
}

export interface Settlement {
  rated: boolean;
  applied: boolean;
  /** 已分出胜负、积分尚未确认计入期间一直为 true（编码计划 K5）；计入后为 false */
  pending: boolean;
  /** 已尝试写库次数：不结算的局为 0，联机分出胜负的局 ≥ 1（编码计划 K5） */
  attempts: number;
  entries: BalanceEntry[];
}

export interface Timing {
  turnMs: number;
  actionMs: number;
  handGapMs: number;
  aiDelayMs: number;
  /** 德扑电脑玩家行动延时范围（计划 R7，正式值 1,000～3,000） */
  botDelayMinMs: number;
  botDelayMaxMs: number;
  idleRemoveMs: number;
  pollMs: number;
}

/** 房间实现访问外部的接口（由注册表提供）。 */
export interface RoomHost {
  clock: Clock;
  timing: Timing;
  bump(roomId: string): void;
  isOnline(userId: number): boolean;
  userInfo(userId: number): MemberInfo | undefined;
  updateUserInfo(entries: { userId: number; xiangqiScore?: number; pokerChips?: number }[]): void;
  /** 联机象棋一局的结算：返回第一次尝试的确认值；失败时返回 null 并在后台持续重试，计入后调用 cb.onApplied（编码计划 K3） */
  settleXiangqi(input: XiangqiGameSettlement, cb: SettleCallbacks): Promise<BalanceEntry[] | null>;
  /** 德扑一手的结算（一次写库尝试，幂等；重试由 poker/settlement.ts 负责） */
  settlePokerHand(input: PokerHandSettlement, opts?: { afterCommit?: () => void }): Promise<BalanceEntry[]>;
  /** 房间主动移出一名成员（例如德扑连续超时离桌）；房间空了会被关闭。 */
  removeMember(roomId: string, userId: number): void;
}

export interface GameRoom {
  readonly id: string;
  readonly game: GameKind;
  readonly mode: Mode | null;
  readonly name: string;
  readonly createdAt: number;
  ownerId: number | null;
  version: number;
  memberIds(): number[];
  hasMember(userId: number): boolean;
  /** 列表中显示的摘要；不出现在列表中的（人机对局）返回 null */
  summary(): RoomSummary | null;
  snapshot(viewerId: number): unknown;
  /** 加入为成员；不可加入时抛 ApiError */
  join(user: MemberInfo): void;
  /** 成员离开；返回离开产生的结算（象棋对局中离开按认输） */
  leave(userId: number): Promise<Settlement | null>;
  /** 是否在进行中的对局里（不在对局中的成员掉线超时会被移出） */
  inGame(userId: number): boolean;
  myTurnDeadline(userId: number): number | null;
  /** 掉线时是否免于被移出（S1）；未实现时按 inGame 判断 */
  keepWhileOffline?(userId: number): boolean;
  dispose(): void;
}
