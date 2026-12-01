import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import { toUser, type UserRow } from './users.js';

export const SESSION_DAYS = 30;

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/** 创建会话并删除该账号的其他会话（D8、A-02）。返回令牌原文（只放进 Cookie）与被替换的会话哈希。 */
export async function createSession(db: pg.Pool, userId: number): Promise<{ token: string; hash: Buffer; replaced: Buffer[] }> {
  const token = randomBytes(32).toString('base64url');
  const hash = hashToken(token);
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const del = await c.query('DELETE FROM sessions WHERE user_id = $1 RETURNING token_hash', [userId]);
    await c.query(
      `INSERT INTO sessions(token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`,
      [hash, userId],
    );
    await c.query('COMMIT');
    return { token, hash, replaced: del.rows.map((r) => r.token_hash as Buffer) };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

export async function findSessionUser(db: pg.Pool, hash: Buffer): Promise<UserRow | null> {
  const r = await db.query(
    `SELECT u.id, u.username, u.xiangqi_score, u.poker_chips, u.created_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hash],
  );
  return r.rowCount ? toUser(r.rows[0]) : null;
}

export async function deleteSession(db: pg.Pool, hash: Buffer): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hash]);
}

export async function deleteUserSessions(db: pg.Pool, userId: number): Promise<void> {
  await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}
