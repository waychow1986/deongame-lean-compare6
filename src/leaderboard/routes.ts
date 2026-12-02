// 象棋积分排行榜接口（编码计划 §4.1、§5.4；FR-001～FR-015）
import type { AppContext } from '../app.js';
import { RANK_LIMIT, xiangqiLeaderboard } from '../db/leaderboard.js';
import { Errors } from '../http/errors.js';
import type { Router } from '../http/router.js';

export function registerLeaderboardRoutes(r: Router, ctx: AppContext): void {
  // 需要登录（路由默认）；只读，不缓存（JSON 响应统一带 Cache-Control: no-store）
  r.add('GET', '/api/leaderboard/xiangqi', async (req) => {
    const generatedAt = ctx.clock.now();
    const lb = await xiangqiLeaderboard(ctx.db, req.user!.id);
    // 会话有效即账号存在；请求期间账号被删除时按会话失效处理
    if (!lb.me) throw Errors.unauthenticated();
    return { body: { generatedAt, rankLimit: RANK_LIMIT, entries: lb.entries, me: lb.me, tailTie: lb.tailTie } };
  });
}
