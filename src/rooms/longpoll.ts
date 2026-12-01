import type { Clock } from '../clock.js';

interface Waiter {
  roomId: string;
  userId: number;
  done: () => void;
}

/** 长轮询的挂起与唤醒（D4）：房间版本变化时唤醒该房间的等待者；会话被替换时唤醒该用户的等待者。 */
export class LongPoll {
  private waiters = new Set<Waiter>();
  constructor(private clock: Clock) {}

  wait(roomId: string, userId: number, ms: number, onAbort: (fn: () => void) => void): Promise<void> {
    return new Promise((resolve) => {
      let finished = false;
      const w: Waiter = {
        roomId,
        userId,
        done: () => {
          if (finished) return;
          finished = true;
          this.waiters.delete(w);
          this.clock.clearTimeout(timer);
          resolve();
        },
      };
      const timer = this.clock.setTimeout(() => w.done(), ms);
      this.waiters.add(w);
      onAbort(() => w.done());
    });
  }

  wakeRoom(roomId: string): void {
    for (const w of [...this.waiters]) if (w.roomId === roomId) w.done();
  }

  wakeUser(userId: number): void {
    for (const w of [...this.waiters]) if (w.userId === userId) w.done();
  }

  wakeAll(): void {
    for (const w of [...this.waiters]) w.done();
  }
}
