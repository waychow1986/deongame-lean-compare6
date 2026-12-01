import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AuthedUser } from '../auth/session-context.js';

export interface Req {
  method: string;
  path: string;
  route: string;
  query: URLSearchParams;
  params: Record<string, string>;
  body: any;
  raw: IncomingMessage;
  res: ServerResponse;
  user: AuthedUser | null;
  /** 请求被客户端中止时触发（长轮询用） */
  aborted: () => boolean;
  onAbort: (fn: () => void) => void;
}

export interface Res {
  status?: number;
  body?: unknown;
  headers?: Record<string, string | string[]>;
}

export type Handler = (req: Req) => Promise<Res | void> | Res | void;

export interface Route {
  method: string;
  template: string;
  regex: RegExp;
  keys: string[];
  auth: boolean;
  handler: Handler;
}

export class Router {
  routes: Route[] = [];
  add(method: string, template: string, handler: Handler, opts: { auth?: boolean } = {}): void {
    const keys: string[] = [];
    const src = template.replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === '{' || c === '}' ? c : '\\' + c));
    const pattern = src.replace(/\{(\w+)\}/g, (_, k) => {
      keys.push(k);
      return '([^/]+)';
    });
    this.routes.push({ method, template, regex: new RegExp('^' + pattern + '$'), keys, auth: opts.auth ?? true, handler });
  }
  match(method: string, path: string): { route: Route; params: Record<string, string> } | 'method' | null {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.regex.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return { route: r, params };
    }
    return pathMatched ? 'method' : null;
  }
}
