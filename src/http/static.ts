import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import type { AuthService } from '../auth/session-context.js';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

/** 页面路由（计划 §4.4）：需要登录的页面未登录时 302 到 /login。 */
const PAGES: Record<string, { file: string; auth: boolean }> = {
  '/login': { file: 'login.html', auth: false },
  '/register': { file: 'register.html', auth: false },
  '/lobby': { file: 'lobby.html', auth: true },
  '/xiangqi': { file: 'xiangqi.html', auth: true },
  '/poker': { file: 'poker.html', auth: true },
};

export function createStatic(webDir: string, auth: AuthService) {
  return async function serveStatic(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const method = (req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    if (path === '/') {
      const user = await auth.tryResolve(req);
      redirect(res, user ? '/lobby' : '/login');
      return;
    }
    const page = PAGES[path.replace(/\/$/, '')];
    let file: string;
    if (page) {
      if (page.auth && !(await auth.tryResolve(req))) {
        redirect(res, '/login');
        return;
      }
      file = page.file;
    } else {
      file = path.slice(1);
    }
    const full = normalize(join(webDir, file));
    if (!full.startsWith(normalize(webDir)) || file.includes('..') || !TYPES[extname(full)]) {
      notFound(res);
      return;
    }
    try {
      const s = await stat(full);
      if (!s.isFile()) return notFound(res);
      const data = await readFile(full);
      res.writeHead(200, {
        'Content-Type': TYPES[extname(full)],
        'Cache-Control': extname(full) === '.html' ? 'no-store' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'same-origin',
      });
      res.end(method === 'HEAD' ? undefined : data);
    } catch {
      notFound(res);
    }
  };
}

function redirect(res: ServerResponse, to: string): void {
  res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
  res.end();
}

function notFound(res: ServerResponse): void {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('页面不存在');
}
