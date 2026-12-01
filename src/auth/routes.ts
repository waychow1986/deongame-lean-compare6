import type { AppContext } from '../app.js';
import { createSession, deleteSession } from '../db/sessions.js';
import { createUser, findByUsername, type UserRow } from '../db/users.js';
import { ApiError } from '../http/errors.js';
import type { Router } from '../http/router.js';
import { clearSessionCookie, sessionCookie } from '../http/security.js';
import { log } from '../log.js';
import { dummyVerify, hashPassword, verifyPassword } from './passwords.js';
import { validateLogin, validateRegister } from './validation.js';

export function meOf(u: UserRow) {
  return { id: u.id, username: u.username, xiangqiScore: u.xiangqiScore, pokerChips: u.pokerChips, createdAt: u.createdAt };
}

function validationError(fields: Record<string, string>): ApiError {
  return new ApiError(400, 'VALIDATION_FAILED', '填写的内容不符合要求', { fields });
}

export function registerAuthRoutes(r: Router, ctx: AppContext): void {
  r.add(
    'POST',
    '/api/auth/register',
    async (req) => {
      const v = validateRegister(req.body);
      if (!v.ok) throw validationError(v.fields);
      const hash = await hashPassword(v.value.password);
      const user = await createUser(ctx.db, v.value.username, hash);
      if (user === 'taken') {
        throw new ApiError(409, 'USERNAME_TAKEN', '这个用户名已被占用，请换一个', { fields: { username: 'USERNAME_TAKEN' } });
      }
      const s = await createSession(ctx.db, user.id);
      ctx.rooms.rememberUser({ userId: user.id, username: user.username, xiangqiScore: user.xiangqiScore, pokerChips: user.pokerChips });
      ctx.presence.touch(user.id);
      log.info('注册', { event: 'register', userId: user.id });
      return { status: 201, body: { user: meOf(user) }, headers: { 'Set-Cookie': sessionCookie(s.token, req.raw) } };
    },
    { auth: false },
  );

  r.add(
    'POST',
    '/api/auth/login',
    async (req) => {
      const v = validateLogin(req.body);
      if (!v.ok) throw validationError(v.fields);
      const found = await findByUsername(ctx.db, v.value.username);
      let ok = false;
      if (found) ok = await verifyPassword(v.value.password, found.hash);
      else await dummyVerify(v.value.password);
      if (!found || !ok) {
        log.info('登录失败', { event: 'login_failed' });
        throw new ApiError(401, 'INVALID_CREDENTIALS', '用户名或密码错误，请重新输入。');
      }
      const user = found.user;
      const s = await createSession(ctx.db, user.id);
      if (s.replaced.length) {
        ctx.auth.markReplaced(s.replaced);
        ctx.longpoll.wakeUser(user.id);
      }
      ctx.rooms.rememberUser({ userId: user.id, username: user.username, xiangqiScore: user.xiangqiScore, pokerChips: user.pokerChips });
      ctx.presence.touch(user.id);
      log.info('登录', { event: 'login', userId: user.id });
      return {
        body: { user: meOf(user), activeRoom: ctx.rooms.activeRoom(user.id) },
        headers: { 'Set-Cookie': sessionCookie(s.token, req.raw) },
      };
    },
    { auth: false },
  );

  r.add(
    'POST',
    '/api/auth/logout',
    async (req) => {
      const hash = ctx.auth.tokenHashOf(req.raw);
      if (hash) {
        const user = await ctx.auth.tryResolve(req.raw);
        await deleteSession(ctx.db, hash);
        if (user) {
          // 主动退出登录按掉线处理，房间成员关系保留（A-08）
          ctx.presence.offline(user.id);
          ctx.longpoll.wakeUser(user.id);
          log.info('退出登录', { event: 'logout', userId: user.id });
        }
      }
      return { status: 204, headers: { 'Set-Cookie': clearSessionCookie(req.raw) } };
    },
    { auth: false },
  );

  r.add('GET', '/api/me', async (req) => {
    const u = req.user!;
    return { body: { user: meOf(u), activeRoom: ctx.rooms.activeRoom(u.id), serverNow: ctx.clock.now() } };
  });
}
