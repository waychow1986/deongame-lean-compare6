import type { AppContext } from '../app.js';
import { Errors } from '../http/errors.js';
import type { Req, Router } from '../http/router.js';
import { PokerTable } from './table.js';

function tableFor(ctx: AppContext, req: Req): PokerTable {
  const room = ctx.rooms.rooms.get(req.params.id);
  if (!room) throw Errors.roomNotFound();
  if (!room.hasMember(req.user!.id)) throw Errors.notInRoom();
  if (!(room instanceof PokerTable)) throw Errors.badRequest('这不是德扑牌桌');
  return room;
}

/** 德扑接口（计划 §4.6） */
export function registerPokerRoutes(r: Router, ctx: AppContext): void {
  r.add('POST', '/api/rooms/{id}/poker/sit', (req) => {
    const t = tableFor(ctx, req);
    t.sit(req.user!.id, req.body.seat);
    return { body: { version: t.version } };
  });
  r.add('POST', '/api/rooms/{id}/poker/bots', (req) => {
    const t = tableFor(ctx, req);
    const out = t.addBot(req.user!.id, req.body.seat);
    return { status: 201, body: { version: t.version, ...out } };
  });
  r.add('POST', '/api/rooms/{id}/poker/bots/remove', (req) => {
    const t = tableFor(ctx, req);
    const removed = t.removeBot(req.user!.id, req.body.seat);
    return { body: { version: t.version, removed } };
  });
  r.add('POST', '/api/rooms/{id}/poker/action', (req) => {
    const t = tableFor(ctx, req);
    t.action(req.user!.id, req.body.action, req.body.amount, req.body.actionSeq);
    return { body: { version: t.version } };
  });
}
