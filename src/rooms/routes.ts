import type { AppContext } from '../app.js';
import { meOf } from '../auth/routes.js';
import { validateRoomName } from '../auth/validation.js';
import { ApiError, Errors } from '../http/errors.js';
import type { Req, Router } from '../http/router.js';
import type { GameKind, MemberInfo, Mode } from './types.js';

export function memberOf(req: Req): MemberInfo {
  const u = req.user!;
  return { userId: u.id, username: u.username, xiangqiScore: u.xiangqiScore, pokerChips: u.pokerChips };
}

function roomBrief(r: { id: string; game: GameKind; mode: Mode | null }) {
  return { id: r.id, game: r.game, mode: r.mode };
}

export function registerRoomRoutes(r: Router, ctx: AppContext): void {
  r.add('GET', '/api/rooms', (req) => {
    const game = req.query.get('game') || 'xiangqi';
    const filter = req.query.get('filter') || 'all';
    const q = req.query.get('q') || '';
    const pageRaw = req.query.get('page') || '1';
    const page = Number(pageRaw);
    if (game !== 'xiangqi' && game !== 'poker') throw Errors.badRequest('不支持的游戏');
    if (!['all', 'joinable', 'busy'].includes(filter)) throw Errors.badRequest('不支持的筛选条件');
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw Errors.badRequest('页码不正确');
    if (q.length > 40) throw Errors.badRequest('搜索内容过长');
    return { body: ctx.rooms.list(game, filter as 'all', q, page) };
  });

  r.add('POST', '/api/rooms', (req) => {
    const b = req.body;
    const game = b.game;
    if (game !== 'xiangqi' && game !== 'poker') throw Errors.badRequest('请选择游戏');
    let mode: Mode | null = null;
    if (game === 'xiangqi') {
      if (b.mode !== 'online' && b.mode !== 'ai') throw Errors.badRequest('请选择对战方式');
      mode = b.mode;
    }
    const nv = validateRoomName(b.name);
    if (!nv.ok) throw new ApiError(400, 'VALIDATION_FAILED', '房间名最多 20 个字', { fields: nv.fields });
    const me = memberOf(req);
    let name = nv.value;
    if (mode === 'ai') name = `${me.username} 的人机对局`;
    else if (!name) name = game === 'poker' ? `${me.username} 的牌桌` : `${me.username} 的房间`;
    const room = ctx.rooms.create(me, game, mode, name);
    return { status: 201, body: { room: roomBrief(room) } };
  });

  r.add('POST', '/api/rooms/{id}/join', (req) => {
    const room = ctx.rooms.join(memberOf(req), req.params.id);
    return { body: { room: roomBrief(room) } };
  });

  r.add('POST', '/api/rooms/{id}/leave', async (req) => {
    const settlement = await ctx.rooms.leave(req.user!.id, req.params.id);
    return { body: { left: true, settlement } };
  });

  r.add('GET', '/api/rooms/{id}/state', async (req) => {
    const uid = req.user!.id;
    const id = req.params.id;
    const afterRaw = req.query.get('after');
    const after = afterRaw === null || afterRaw === '' ? null : Number(afterRaw);
    if (after !== null && !Number.isFinite(after)) throw Errors.badRequest('after 参数不正确');
    const check = () => {
      const room = ctx.rooms.rooms.get(id);
      if (!room) throw Errors.roomNotFound();
      if (!room.hasMember(uid)) throw Errors.notInRoom();
      return room;
    };
    let room = check();
    if (after !== null && room.version <= after) {
      ctx.presence.pollStart(uid);
      try {
        await ctx.longpoll.wait(id, uid, ctx.timing.pollMs, req.onAbort);
      } finally {
        ctx.presence.pollEnd(uid);
      }
      if (req.aborted()) return { status: 204 };
      // 挂起期间会话可能已被替换或退出（A-02）
      const user = await ctx.auth.resolveHash(req.user!.tokenHash);
      req.user = user;
      room = check();
    }
    const me = meOf(req.user!);
    return { body: { version: room.version, serverNow: ctx.clock.now(), me, room: room.snapshot(uid) } };
  });
}
