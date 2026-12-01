import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { ApiError, Errors } from './errors.js';
import type { Req, Res, Router } from './router.js';
import { checkMutation, readBody } from './security.js';
import type { AuthService, AuthedUser } from '../auth/session-context.js';
import { log } from '../log.js';

export interface ServerDeps {
  router: Router;
  auth: AuthService;
  onAuthed?: (user: AuthedUser) => void;
  serveStatic: (req: IncomingMessage, res: ServerResponse, path: string) => Promise<void>;
  health: () => Promise<boolean>;
}

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}): void {
  if (res.headersSent || res.destroyed) return;
  const data = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(data);
}

const MUTATING = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);

export function createHttpServer(deps: ServerDeps): Server {
  return createServer((raw, res) => {
    handle(deps, raw, res).catch((err) => {
      log.error('未预期的错误', { event: 'unhandled_request_error', err });
      sendJson(res, 500, { error: { code: 'INTERNAL', message: '服务器出错了，请稍后再试' } });
    });
  });
}

async function handle(deps: ServerDeps, raw: IncomingMessage, res: ServerResponse): Promise<void> {
  const started = Date.now();
  const url = new URL(raw.url || '/', 'http://localhost');
  const path = url.pathname;
  const method = (raw.method || 'GET').toUpperCase();

  if (path === '/healthz') {
    const ok = await deps.health();
    sendJson(res, ok ? 200 : 503, { status: ok ? 'ok' : 'unavailable' });
    return;
  }
  if (!path.startsWith('/api/')) {
    await deps.serveStatic(raw, res, path);
    return;
  }

  let routeName = 'unmatched';
  let userId: number | undefined;
  let status = 200;
  try {
    const m = deps.router.match(method, path);
    if (!m || m === 'method') throw Errors.notFound();
    routeName = m.route.template;
    let body: any = undefined;
    if (MUTATING.has(method)) {
      checkMutation(raw);
      const text = await readBody(raw);
      if (text.trim()) {
        try {
          body = JSON.parse(text);
        } catch {
          throw Errors.badRequest('请求内容不是有效的 JSON');
        }
      } else body = {};
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw Errors.badRequest();
    }
    let user: AuthedUser | null = null;
    if (m.route.auth) {
      user = await deps.auth.resolve(raw);
      userId = user.id;
      deps.onAuthed?.(user);
    }
    let abortedFlag = false;
    const abortFns: (() => void)[] = [];
    res.on('close', () => {
      if (!res.writableFinished) {
        abortedFlag = true;
        for (const f of abortFns) f();
      }
    });
    const req: Req = {
      method,
      path,
      route: m.route.template,
      query: url.searchParams,
      params: m.params,
      body,
      raw,
      res,
      user,
      aborted: () => abortedFlag,
      onAbort: (fn) => {
        if (abortedFlag) fn();
        else abortFns.push(fn);
      },
    };
    const out: Res = (await m.route.handler(req)) || {};
    status = out.status ?? (out.body === undefined ? 204 : 200);
    if (status === 204) {
      if (!res.headersSent) {
        res.writeHead(204, { 'Cache-Control': 'no-store', ...(out.headers || {}) });
        res.end();
      }
    } else sendJson(res, status, out.body, out.headers);
  } catch (err) {
    if (err instanceof ApiError) {
      status = err.status;
      sendJson(res, err.status, err.toBody());
    } else {
      status = 500;
      log.error('未预期的错误', { event: 'request_error', route: routeName, err });
      sendJson(res, 500, { error: { code: 'INTERNAL', message: '服务器出错了，请稍后再试' } });
    }
  } finally {
    if (!routeName.endsWith('/state') || status >= 400) {
      log.debug('请求', { event: 'access', method, route: routeName, status, ms: Date.now() - started, userId });
    }
  }
}
