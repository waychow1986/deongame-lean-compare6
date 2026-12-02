import type pg from 'pg';

/** 上榜条件：名次 ≤ RANK_LIMIT（与第 100 名同分的全部上榜，编码计划 K6、K7） */
export const RANK_LIMIT = 100;

export interface LeaderboardEntry {
  rank: number;
  username: string;
  xiangqiScore: number;
  tied: boolean;
  isMe: boolean;
}

export interface Leaderboard {
  entries: LeaderboardEntry[];
  me: { rank: number; username: string; xiangqiScore: number; inList: boolean } | null;
  tailTie: { rank: number; count: number } | null;
}

/**
 * 象棋积分排行榜（FR-004～FR-011）：一条语句在同一个快照上算出名次 ≤ 100 的全部账号与请求者本人。
 * RANK() 即“积分比他高的账号数 + 1”（跳号并列）；同分按用户名码点、再按账号编号排列（K8）。
 */
export async function xiangqiLeaderboard(db: pg.Pool, viewerId: number): Promise<Leaderboard> {
  const r = await db.query(
    `WITH ranked AS (
       SELECT id, username, xiangqi_score,
              RANK()   OVER (ORDER BY xiangqi_score DESC) AS rank,
              COUNT(*) OVER (PARTITION BY xiangqi_score)  AS same
       FROM users)
     SELECT id, username, xiangqi_score, rank, same
     FROM ranked
     WHERE rank <= $2 OR id = $1
     ORDER BY rank, username COLLATE "C", id`,
    [viewerId, RANK_LIMIT],
  );
  const entries: LeaderboardEntry[] = [];
  let me: Leaderboard['me'] = null;
  let last: { rank: number; same: number } | null = null;
  for (const row of r.rows) {
    const rank = Number(row.rank);
    const same = Number(row.same);
    const isMe = Number(row.id) === viewerId;
    const xiangqiScore = Number(row.xiangqi_score);
    if (isMe) me = { rank, username: row.username, xiangqiScore, inList: rank <= RANK_LIMIT };
    if (rank > RANK_LIMIT) continue;
    entries.push({ rank, username: row.username, xiangqiScore, tied: same > 1, isMe });
    last = { rank, same };
  }
  const tailTie = entries.length > RANK_LIMIT && last ? { rank: last.rank, count: last.same } : null;
  return { entries, me, tailTie };
}
