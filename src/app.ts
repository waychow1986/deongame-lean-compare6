import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { registerAuthRoutes } from './auth/routes.js';
import { AuthService } from './auth/session-context.js';
import { systemClock, type Clock } from './clock.js';
import { dbHealthy } from './db/pool.js';
import { Router } from './http/router.js';
import { createHttpServer } from './http/server.js';
import { registerLeaderboardRoutes } from './leaderboard/routes.js';
import { createStatic } from './http/static.js';
import { Presence } from './presence.js';
import { LongPoll } from './rooms/longpoll.js';
import { RoomRegistry } from './rooms/registry.js';
import { registerRoomRoutes } from './rooms/routes.js';
import type { Timing } from './rooms/types.js';
import { registerTestHooks } from './testhooks/routes.js';
import { createXiangqiRoom } from './xiangqi/game.js';
import { registerXiangqiRoutes } from './xiangqi/routes.js';
import { createPokerRoom } from './poker/table.js';
import { registerPokerRoutes } from './poker/routes.js';

const here = dirname(fileURLToPath(import.meta.url));

export interface AppOptions {
  db: pg.Pool;
  clock?: Clock;
  testHooksKey?: string | null;
  /** 以下计时参数只在测试代码中传入；main.ts 使用默认的正式值（计划 §8.3） */
  turnMs?: number;
  actionMs?: number;
  handGapMs?: number;
  aiDelayMs?: number;
  botDelayMinMs?: number;
  botDelayMaxMs?: number;
  idleRemoveMs?: number;
  pollMs?: number;
  onlineMs?: number;
  webDir?: string;
}

export interface AppContext {
  db: pg.Pool;
  clock: Clock;
  timing: Timing;
  presence: Presence;
  longpoll: LongPoll;
  auth: AuthService;
  rooms: RoomRegistry;
  testHooksKey: string | null;
}

export interface App {
  ctx: AppContext;
  server: Server;
  listen(port: number, host?: string): Promise<number>;
  close(): Promise<void>;
}

export function createApp(opts: AppOptions): App {
  const clock = opts.clock ?? systemClock();
  const timing: Timing = {
    turnMs: opts.turnMs ?? 60_000,
    actionMs: opts.actionMs ?? 30_000,
    handGapMs: opts.handGapMs ?? 5_000,
    aiDelayMs: opts.aiDelayMs ?? 800,
    botDelayMinMs: opts.botDelayMinMs ?? 1_000,
    botDelayMaxMs: opts.botDelayMaxMs ?? 3_000,
    idleRemoveMs: opts.idleRemoveMs ?? 60_000,
    pollMs: opts.pollMs ?? 25_000,
  };
  const presence = new Presence(clock, opts.onlineMs ?? 8000);
  const longpoll = new LongPoll(clock);
  const auth = new AuthService(opts.db, clock);
  const rooms = new RoomRegistry(opts.db, clock, presence, longpoll, timing);
  rooms.register('xiangqi', createXiangqiRoom);
  rooms.register('poker', createPokerRoom);
  const ctx: AppContext = { db: opts.db, clock, timing, presence, longpoll, auth, rooms, testHooksKey: opts.testHooksKey ?? null };

  const router = new Router();
  registerAuthRoutes(router, ctx);
  registerRoomRoutes(router, ctx);
  registerXiangqiRoutes(router, ctx);
  registerPokerRoutes(router, ctx);
  registerLeaderboardRoutes(router, ctx);
  registerTestHooks(router, ctx);

  const webDir = opts.webDir ?? join(here, '..', 'web');
  const server = createHttpServer({
    router,
    auth,
    onAuthed: (u) => {
      presence.touch(u.id);
      rooms.rememberUser({ userId: u.id, username: u.username, xiangqiScore: u.xiangqiScore, pokerChips: u.pokerChips });
    },
    serveStatic: createStatic(webDir, auth),
    health: () => dbHealthy(opts.db),
  });
  rooms.start();

  return {
    ctx,
    server,
    listen(port, host) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => resolve((server.address() as AddressInfo).port));
      });
    },
    async close() {
      rooms.stop();
      longpoll.wakeAll();
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
