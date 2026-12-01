import type { AppContext } from '../app.js';
import { Errors } from '../http/errors.js';
import type { Req, Router } from '../http/router.js';
import { XiangqiRoom } from './game.js';

function roomFor(ctx: AppContext, req: Req): XiangqiRoom {
  const room = ctx.rooms.rooms.get(req.params.id);
  if (!room) throw Errors.roomNotFound();
  if (!room.hasMember(req.user!.id)) throw Errors.notInRoom();
  if (!(room instanceof XiangqiRoom)) throw Errors.badRequest('这不是象棋房间');
  return room;
}

/** 象棋接口（计划 §4.5） */
export function registerXiangqiRoutes(r: Router, ctx: AppContext): void {
  r.add('POST', '/api/rooms/{id}/xiangqi/ready', (req) => {
    const room = roomFor(ctx, req);
    if (typeof req.body.ready !== 'boolean') throw Errors.badRequest('ready 须为 true 或 false');
    room.ready(req.user!.id, req.body.ready);
    return { body: { version: room.version } };
  });
  r.add('POST', '/api/rooms/{id}/xiangqi/move', async (req) => {
    const room = roomFor(ctx, req);
    await room.move(req.user!.id, req.body.from, req.body.to, req.body.moveNo);
    return { body: { version: room.version } };
  });
  r.add('POST', '/api/rooms/{id}/xiangqi/resign', async (req) => {
    const room = roomFor(ctx, req);
    await room.resign(req.user!.id);
    return { body: { version: room.version } };
  });
  r.add('POST', '/api/rooms/{id}/xiangqi/draw-offer', (req) => {
    const room = roomFor(ctx, req);
    room.drawOffer(req.user!.id);
    return { body: { version: room.version } };
  });
  r.add('POST', '/api/rooms/{id}/xiangqi/draw-response', async (req) => {
    const room = roomFor(ctx, req);
    await room.drawResponse(req.user!.id, req.body.accept);
    return { body: { version: room.version } };
  });
  r.add('POST', '/api/rooms/{id}/xiangqi/rematch', (req) => {
    const room = roomFor(ctx, req);
    room.rematch(req.user!.id);
    return { body: { version: room.version } };
  });
}
