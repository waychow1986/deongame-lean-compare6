// 只在测试环境开放的造数入口（D11、计划 §7.2）：注入了 TEST_HOOKS_KEY 且请求头 X-Test-Hooks-Key 相同时才存在，否则一律 404。
import { timingSafeEqual } from 'node:crypto';
import type { AppContext } from '../app.js';
import { deleteUserByName, findByUsername, setBalances } from '../db/users.js';
import { deleteUserSessions } from '../db/sessions.js';
import { Errors } from '../http/errors.js';
import type { Handler, Req, Router } from '../http/router.js';
import { log } from '../log.js';
import { XiangqiRoom } from '../xiangqi/game.js';
import { PokerTable } from '../poker/table.js';

function keyOk(ctx: AppContext, req: Req): boolean {
  if (!ctx.testHooksKey) return false;
  const got = req.raw.headers['x-test-hooks-key'];
  const v = Array.isArray(got) ? got[0] : got;
  if (!v) return false;
  const a = Buffer.from(v);
  const b = Buffer.from(ctx.testHooksKey);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function registerTestHooks(r: Router, ctx: AppContext): void {
  const add = (method: string, path: string, h: Handler) =>
    r.add(
      method,
      path,
      (req) => {
        if (!keyOk(ctx, req)) throw Errors.notFound();
        return h(req);
      },
      { auth: false },
    );
  const room = (req: Req) => {
    const x = ctx.rooms.rooms.get(req.params.roomId);
    if (!x) throw Errors.roomNotFound();
    return x;
  };

  add('GET', '/api/test/xiangqi/{roomId}/layout', (req) => {
    const x = room(req);
    if (!(x instanceof XiangqiRoom)) throw Errors.badRequest('不是象棋房间');
    return { body: x.layout() };
  });

  add('POST', '/api/test/xiangqi/{roomId}/position', (req) => {
    const x = room(req);
    if (!(x instanceof XiangqiRoom)) throw Errors.badRequest('不是象棋房间');
    x.setPosition(req.body.pieces, req.body.turn);
    return { body: { version: x.version } };
  });

  add('POST', '/api/test/rooms/{roomId}/deadline', (req) => {
    const x = room(req);
    const ms = req.body.msFromNow;
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) throw Errors.badRequest('msFromNow 须为非负数');
    if (x instanceof XiangqiRoom) x.setDeadline(ms);
    else if (x instanceof PokerTable) x.setActionDeadline(ms);
    ctx.rooms.bump(x.id);
    return { body: { version: x.version } };
  });

  add('POST', '/api/test/poker/{roomId}/next-hand', (req) => {
    const x = room(req);
    if (!(x instanceof PokerTable)) throw Errors.badRequest('不是德扑牌桌');
    x.rigNextHand(req.body.deck, req.body.buttonSeat);
    return { body: { ok: true } };
  });

  add('POST', '/api/test/poker/{roomId}/settlement-fault', (req) => {
    const x = room(req);
    if (!(x instanceof PokerTable)) throw Errors.badRequest('不是德扑牌桌');
    const n = req.body.ackLoss;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 5) throw Errors.badRequest('ackLoss 须为 1～5 的整数');
    x.setSettlementFault(n);
    log.info('设定结算确认丢失注入', { event: 'test_settlement_fault', roomId: x.id, ackLoss: n });
    return { body: { ok: true, ackLoss: n } };
  });

  // 联机象棋结算故障注入（编码计划 K9、§7.2）：outage 模拟数据库不可用，ackLoss 模拟提交成功但确认丢失。
  add('POST', '/api/test/xiangqi/{roomId}/settlement-fault', (req) => {
    const roomId = req.params.roomId;
    const settler = ctx.rooms.settler;
    const x = ctx.rooms.rooms.get(roomId);
    if (!x && settler.pendingCount(roomId) === 0) throw Errors.roomNotFound();
    if (x && !(x instanceof XiangqiRoom)) throw Errors.badRequest('不是象棋房间');
    const body = req.body ?? {};
    const hasOutage = body.outage !== undefined;
    const hasAck = body.ackLoss !== undefined;
    if (hasOutage === hasAck) throw Errors.badRequest('outage 与 ackLoss 须恰好给出一个');
    if (hasOutage && typeof body.outage !== 'boolean') throw Errors.badRequest('outage 须为布尔值');
    const n = body.ackLoss;
    if (hasAck && (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 5)) throw Errors.badRequest('ackLoss 须为 1～5 的整数');
    const f = settler.setFault(roomId, hasOutage ? { outage: body.outage } : { ackLoss: n });
    const pending = settler.pendingCount(roomId);
    log.info('设定象棋结算故障注入', { event: 'test_xiangqi_settlement_fault', roomId, outage: f.outage, ackLoss: f.ackLoss, pending });
    return { body: { ok: true, roomId, outage: f.outage, ackLoss: f.ackLoss, pending } };
  });

  add('PUT', '/api/test/users/{username}/balances', async (req) => {
    const { xiangqiScore, pokerChips } = req.body;
    if (xiangqiScore !== undefined && (!Number.isInteger(xiangqiScore) || xiangqiScore < 0)) throw Errors.badRequest('xiangqiScore 不正确');
    if (pokerChips !== undefined && !Number.isInteger(pokerChips)) throw Errors.badRequest('pokerChips 不正确');
    const u = await setBalances(ctx.db, req.params.username, { xiangqiScore, pokerChips });
    if (!u) throw Errors.notFound();
    ctx.rooms.host.updateUserInfo([{ userId: u.id, xiangqiScore: u.xiangqiScore, pokerChips: u.pokerChips }]);
    const room = ctx.rooms.roomOf(u.id);
    if (room) ctx.rooms.bump(room.id);
    return { body: { user: { id: u.id, username: u.username, xiangqiScore: u.xiangqiScore, pokerChips: u.pokerChips } } };
  });

  add('DELETE', '/api/test/users/{username}', async (req) => {
    const name = req.params.username;
    if (!name.startsWith('t_')) throw Errors.badRequest('只能删除 t_ 开头的测试账号');
    const found = await findByUsername(ctx.db, name);
    if (!found) return { status: 204 };
    if (ctx.rooms.roomOf(found.user.id)) await ctx.rooms.leave(found.user.id).catch(() => null);
    await deleteUserSessions(ctx.db, found.user.id);
    await deleteUserByName(ctx.db, name);
    ctx.presence.offline(found.user.id);
    ctx.longpoll.wakeUser(found.user.id);
    log.info('删除测试账号', { event: 'test_user_deleted', userId: found.user.id });
    return { status: 204 };
  });
}
