import type pg from 'pg';

export interface UserRow {
  id: number;
  username: string;
  xiangqiScore: number;
  pokerChips: number;
  createdAt: string;
}

export interface BalanceEntry {
  userId: number;
  username: string;
  before: number;
  after: number;
  delta: number;
}

export function toUser(r: any): UserRow {
  return {
    id: Number(r.id),
    username: r.username,
    xiangqiScore: Number(r.xiangqi_score),
    pokerChips: Number(r.poker_chips),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

const COLS = 'id, username, xiangqi_score, poker_chips, created_at';

export async function createUser(db: pg.Pool, username: string, passwordHash: string): Promise<UserRow | 'taken'> {
  try {
    const r = await db.query(`INSERT INTO users(username, password_hash) VALUES ($1, $2) RETURNING ${COLS}`, [username, passwordHash]);
    return toUser(r.rows[0]);
  } catch (e: any) {
    if (e && e.code === '23505') return 'taken';
    throw e;
  }
}

export async function findByUsername(db: pg.Pool, username: string): Promise<{ user: UserRow; hash: string } | null> {
  const r = await db.query(`SELECT ${COLS}, password_hash FROM users WHERE username = $1`, [username]);
  if (!r.rowCount) return null;
  return { user: toUser(r.rows[0]), hash: r.rows[0].password_hash };
}

export async function getUser(db: pg.Pool, id: number): Promise<UserRow | null> {
  const r = await db.query(`SELECT ${COLS} FROM users WHERE id = $1`, [id]);
  return r.rowCount ? toUser(r.rows[0]) : null;
}

async function tx<T>(db: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>, afterCommit?: () => void): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    // 只供测试环境的故障注入使用（计划 R11）：模拟“已提交但调用方收到失败”
    afterCommit?.();
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

/** 象棋积分结算（FR-033）：赢家 +10，输家 −10 但不低于 0。 */
export async function settleXiangqi(db: pg.Pool, winnerId: number, loserId: number): Promise<BalanceEntry[]> {
  return tx(db, async (c) => {
    const ids = [winnerId, loserId].sort((a, b) => a - b);
    const r = await c.query(`SELECT id, username, xiangqi_score FROM users WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE`, [ids]);
    const before = new Map<number, { username: string; score: number }>();
    for (const row of r.rows) before.set(Number(row.id), { username: row.username, score: Number(row.xiangqi_score) });
    const out: BalanceEntry[] = [];
    for (const [id, delta] of [[winnerId, 10], [loserId, -10]] as const) {
      const b = before.get(id);
      if (!b) continue;
      const after = Math.max(0, b.score + delta);
      await c.query('UPDATE users SET xiangqi_score = $2 WHERE id = $1', [id, after]);
      out.push({ userId: id, username: b.username, before: b.score, after, delta: after - b.score });
    }
    return out;
  });
}

export interface PokerHandSettlement {
  /** 每手开始时生成的随机标识，同一手的所有重试共用（计划 R1） */
  handId: string;
  roomId: string;
  handNo: number;
  /** 只含真人玩家 */
  entries: { userId: number; delta: number }[];
}

/**
 * 德扑每手结算（FR-044、FR-048）：把本手盈亏计入账户筹码，没有下限；同一 handId 对每名玩家只计入一次。
 * 先写结算记录（主键冲突时不写），只有记录是本次新写入的才改账户筹码；已记过的返回当时记下的前后数值。
 */
export async function settlePokerHand(db: pg.Pool, input: PokerHandSettlement, opts: { afterCommit?: () => void } = {}): Promise<BalanceEntry[]> {
  return tx(
    db,
    async (c) => {
      const out: BalanceEntry[] = [];
      const sorted = [...input.entries].sort((a, b) => a.userId - b.userId);
      for (const d of sorted) {
        const u = await c.query('SELECT username, poker_chips FROM users WHERE id = $1 FOR UPDATE', [d.userId]);
        if (!u.rowCount) continue;
        const username: string = u.rows[0].username;
        const before = Number(u.rows[0].poker_chips);
        const ins = await c.query(
          `INSERT INTO poker_hand_settlements(hand_id, user_id, room_id, hand_no, delta, chips_before, chips_after)
           VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (hand_id, user_id) DO NOTHING`,
          [input.handId, d.userId, input.roomId, input.handNo, d.delta, before, before + d.delta],
        );
        if (ins.rowCount === 1) {
          await c.query('UPDATE users SET poker_chips = $2 WHERE id = $1', [d.userId, before + d.delta]);
          out.push({ userId: d.userId, username, before, after: before + d.delta, delta: d.delta });
        } else {
          const prev = await c.query('SELECT delta, chips_before, chips_after FROM poker_hand_settlements WHERE hand_id = $1 AND user_id = $2', [input.handId, d.userId]);
          const r = prev.rows[0];
          out.push({ userId: d.userId, username, before: Number(r.chips_before), after: Number(r.chips_after), delta: Number(r.delta) });
        }
      }
      return out;
    },
    opts.afterCommit,
  );
}

export async function setBalances(db: pg.Pool, username: string, v: { xiangqiScore?: number; pokerChips?: number }): Promise<UserRow | null> {
  const r = await db.query(
    `UPDATE users SET xiangqi_score = COALESCE($2, xiangqi_score), poker_chips = COALESCE($3, poker_chips)
     WHERE username = $1 RETURNING ${COLS}`,
    [username, v.xiangqiScore ?? null, v.pokerChips ?? null],
  );
  return r.rowCount ? toUser(r.rows[0]) : null;
}

export async function deleteUserByName(db: pg.Pool, username: string): Promise<boolean> {
  const r = await db.query('DELETE FROM users WHERE username = $1', [username]);
  return (r.rowCount ?? 0) > 0;
}
