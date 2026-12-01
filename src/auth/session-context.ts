import type { IncomingMessage } from 'node:http';
import type pg from 'pg';
import { findSessionUser, hashToken } from '../db/sessions.js';
import type { UserRow } from '../db/users.js';
import { Errors } from '../http/errors.js';
import { parseCookies, SESSION_COOKIE } from '../http/security.js';
import type { Clock } from '../clock.js';

export interface AuthedUser extends UserRow {
  tokenHash: Buffer;
}

const REPLACED_KEEP_MS = 24 * 3600 * 1000;
const REPLACED_MAX = 10000;

/** 解析登录态；记住被新登录替换掉的会话，以便返回 SESSION_REPLACED（A-02）。 */
export class AuthService {
  private replaced = new Map<string, number>();
  constructor(private db: pg.Pool, private clock: Clock) {}

  tokenHashOf(req: IncomingMessage): Buffer | null {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token || token.length > 200) return null;
    return hashToken(token);
  }

  async resolve(req: IncomingMessage): Promise<AuthedUser> {
    const hash = this.tokenHashOf(req);
    if (!hash) throw Errors.unauthenticated();
    return this.resolveHash(hash);
  }

  async resolveHash(hash: Buffer): Promise<AuthedUser> {
    const user = await findSessionUser(this.db, hash);
    if (!user) {
      if (this.replaced.has(hash.toString('hex'))) throw Errors.sessionReplaced();
      throw Errors.unauthenticated();
    }
    return { ...user, tokenHash: hash };
  }

  async tryResolve(req: IncomingMessage): Promise<AuthedUser | null> {
    try {
      return await this.resolve(req);
    } catch {
      return null;
    }
  }

  markReplaced(hashes: Buffer[]): void {
    const now = this.clock.now();
    for (const h of hashes) this.replaced.set(h.toString('hex'), now);
    if (this.replaced.size > REPLACED_MAX) {
      for (const [k, t] of this.replaced) {
        if (now - t > REPLACED_KEEP_MS || this.replaced.size > REPLACED_MAX) this.replaced.delete(k);
        else break;
      }
    }
  }

  isReplaced(hash: Buffer): boolean {
    return this.replaced.has(hash.toString('hex'));
  }
}
