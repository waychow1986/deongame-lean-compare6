// AC24、FR-064：电脑玩家 1～3 秒内行动、不设 30 秒限时；加入与移除时机；开局条件（计划 §8.1、K6）。假时钟 + 假 RoomHost。
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../../src/clock.js';
import { createLogger, setLogger } from '../../src/log.js';
import { PokerTable } from '../../src/poker/table.js';
import type { MemberInfo, RoomHost } from '../../src/rooms/types.js';

const flush = () => new Promise((r) => setImmediate(r));

function makeHost(clock: FakeClock) {
  const users = new Map<number, MemberInfo>();
  const settled: { handId: string; entries: { userId: number; delta: number }[] }[] = [];
  const host: RoomHost = {
    clock,
    timing: { turnMs: 60_000, actionMs: 30_000, handGapMs: 5_000, aiDelayMs: 800, botDelayMinMs: 1_000, botDelayMaxMs: 3_000, idleRemoveMs: 60_000, pollMs: 25_000 },
    bump: () => undefined,
    isOnline: () => true,
    userInfo: (id) => users.get(id),
    updateUserInfo: () => undefined,
    settleXiangqi: async () => [],
    settlePokerHand: async (input) => {
      settled.push({ handId: input.handId, entries: input.entries });
      return input.entries.map((e) => ({ userId: e.userId, username: users.get(e.userId)?.username ?? '', before: 0, after: e.delta, delta: e.delta }));
    },
    removeMember: () => undefined,
  };
  return { host, users, settled };
}

let clock: FakeClock;
let env: ReturnType<typeof makeHost>;
let t: PokerTable;
const OWNER: MemberInfo = { userId: 1, username: 'owner', xiangqiScore: 1000, pokerChips: 0 };

beforeEach(() => {
  setLogger(createLogger(() => undefined));
  clock = new FakeClock();
  env = makeHost(clock);
  env.users.set(1, { ...OWNER });
  t = new PokerTable('1234', '测试桌', OWNER, env.host);
});

const snap = () => t.snapshot(1) as any;

/** 让房主（座位 0）在轮到时跟注或过牌 */
function ownerPassive() {
  const s = snap();
  if (s.hand && !s.hand.result && s.hand.toActSeat === 0) {
    const o = s.hand.myOptions;
    t.action(1, o.canCheck ? 'check' : 'call', undefined, s.hand.actionSeq);
  }
}

describe('电脑玩家行动时机（FR-064、R7）', () => {
  it('轮到电脑时 actionDeadline 为空；999 毫秒时还没行动，3,000 毫秒时已经行动', () => {
    for (let k = 0; k < 30; k++) {
      clock = new FakeClock();
      env = makeHost(clock);
      env.users.set(1, { ...OWNER });
      t = new PokerTable('1234', '测试桌', OWNER, env.host);
      t.rigNextHand(undefined, 0); // 单挑：房主庄家/小盲先行动
      t.sit(1, 0);
      t.addBot(1, 1);
      clock.advance(5_000);
      let s = snap();
      expect(s.hand.toActSeat).toBe(0);
      expect(s.hand.actionDeadline).not.toBeNull();
      t.action(1, 'call', undefined, s.hand.actionSeq);
      s = snap();
      expect(s.hand.toActSeat).toBe(1);
      expect(s.hand.actionDeadline).toBeNull();
      const seq = s.hand.actionSeq;
      clock.advance(999);
      expect(snap().hand.actionSeq).toBe(seq);
      clock.advance(2_001);
      expect(snap().hand.actionSeq).toBeGreaterThan(seq);
    }
  });

  it('电脑回合推进 60 秒也不会超时弃牌；只有电脑参与的一手由电脑自己打完', () => {
    t.sit(1, 0);
    t.addBot(1, 1);
    t.addBot(1, 2);
    clock.advance(5_000);
    const handNo = snap().hand.handNo;
    // 本手结束后不让下一手在 60 秒推进里开始（否则房主会在后面几手超时、连续超时离桌）
    env.host.timing.handGapMs = 3_600_000;
    // 房主轮到时先在本手中主动弃牌；房主弃牌前按 1 秒推进，避免把房主的 30 秒限时一起推过去
    let ownerFolded = false;
    for (let i = 0; i < 200 && !ownerFolded; i++) {
      const s = snap();
      if (s.hand.result) break;
      if (s.hand.toActSeat === 0) {
        t.action(1, 'fold', undefined, s.hand.actionSeq);
        ownerFolded = true;
      } else clock.advance(1_000);
    }
    // 剩下两名电脑把这一手打完：每次推进 60 秒
    for (let i = 0; i < 200 && !snap().hand.result; i++) clock.advance(60_000);
    const s = snap();
    expect(s.hand.handNo).toBe(handNo);
    expect(s.hand.result).not.toBeNull();
    expect(s.seats[0].player?.kind).toBe('human');
    if (ownerFolded) expect(s.seats[0].player.lastAction).toBe('fold');
    for (const x of s.seats.filter((y: any) => y.player?.kind === 'bot')) expect(x.player.lastAction).not.toBe('timeout_fold');
  });
});

describe('开局条件与加入、移除（FR-041、FR-063、FR-067、A-12）', () => {
  it('只有电脑在座（房主未入座）时不开局；房主入座后 5 秒开局', () => {
    t.addBot(1);
    t.addBot(1);
    expect(snap().nextHandAt).toBeNull();
    clock.advance(10_000);
    expect(snap().hand).toBeNull();
    t.sit(1, 5);
    expect(snap().nextHandAt).toBe(clock.now() + 5_000);
    clock.advance(5_000);
    expect(snap().hand.players ?? snap().hand.handNo).toBeTruthy();
    expect(snap().status).toBe('playing');
  });

  it('一手中移除的电脑打完本手后离座；电脑每手按 1,000 参与；结算只含真人', async () => {
    t.rigNextHand(undefined, 0);
    t.sit(1, 0);
    t.addBot(1, 1);
    t.addBot(1, 2);
    clock.advance(5_000);
    expect(t.removeBot(1, 2)).toBe('after_hand');
    expect(snap().seats[2].player.removing).toBe(true);
    for (let i = 0; i < 300 && !snap().hand.result; i++) {
      ownerPassive();
      clock.advance(1_000);
    }
    expect(snap().hand.result).not.toBeNull();
    expect(snap().seats[2].player).toBeNull();
    expect(snap().hand.log.some((l: string) => l === '电脑 2 离座')).toBe(true);
    await flush();
    expect(env.settled).toHaveLength(1);
    expect(env.settled[0].entries.map((e) => e.userId)).toEqual([1]);
    // 下一手电脑 1 的桌上筹码重置为 1,000
    clock.advance(5_000);
    const s = snap();
    expect(s.hand.handNo).toBe(2);
    expect(s.seats[1].player.stack + s.seats[1].player.bet).toBe(1000);
    expect(s.hand.log[0]).toBe('第 2 手');
  });

  it('非房主不能加入或移除；电脑入座写进下一手的记录', () => {
    expect(() => t.addBot(2)).toThrow('只有房主可以加入或移除电脑玩家');
    t.sit(1, 0);
    t.addBot(1);
    clock.advance(5_000);
    expect(snap().hand.log.slice(0, 2)).toEqual(['第 1 手', '电脑 1 入座（电脑玩家，每手按 1,000 参与）']);
  });
});
