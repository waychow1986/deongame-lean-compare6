import type { Clock } from './clock.js';

/**
 * 在线判定（D5）：有挂起的长轮询，或 onlineMs（默认 8 秒）内发过任何已登录请求，就算在线。
 */
export class Presence {
  private polls = new Map<number, number>();
  private last = new Map<number, number>();
  constructor(private clock: Clock, private onlineMs = 8000) {}

  touch(userId: number): void {
    this.last.set(userId, this.clock.now());
  }
  pollStart(userId: number): void {
    this.polls.set(userId, (this.polls.get(userId) ?? 0) + 1);
    this.touch(userId);
  }
  pollEnd(userId: number): void {
    const n = (this.polls.get(userId) ?? 1) - 1;
    if (n <= 0) this.polls.delete(userId);
    else this.polls.set(userId, n);
    this.touch(userId);
  }
  /** 退出登录：立即视为离线（A-08，按掉线处理）。 */
  offline(userId: number): void {
    this.last.delete(userId);
    this.polls.delete(userId);
  }
  isOnline(userId: number): boolean {
    if ((this.polls.get(userId) ?? 0) > 0) return true;
    const t = this.last.get(userId);
    return t !== undefined && this.clock.now() - t <= this.onlineMs;
  }
}
