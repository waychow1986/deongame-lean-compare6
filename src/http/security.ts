import type { IncomingMessage } from 'node:http';
import { ApiError } from './errors.js';

export const SESSION_COOKIE = 'dg_session';
export const MAX_BODY = 16 * 1024;

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function isHttps(req: IncomingMessage): boolean {
  const p = req.headers['x-forwarded-proto'];
  const v = Array.isArray(p) ? p[0] : p;
  return (v || '').split(',')[0].trim() === 'https';
}

export function sessionCookie(token: string, req: IncomingMessage): string {
  const parts = [`${SESSION_COOKIE}=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${30 * 24 * 3600}`];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(req: IncomingMessage): string {
  const parts = [`${SESSION_COOKIE}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

/** 改变状态的请求：必须是 JSON；带 Origin 时其主机必须与请求主机一致（计划 §4.1）。 */
export function checkMutation(req: IncomingMessage): void {
  const ct = (req.headers['content-type'] || '').toLowerCase();
  if (!ct.startsWith('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求须为 JSON');
  }
  const origin = req.headers.origin;
  if (origin) {
    const fwd = req.headers['x-forwarded-host'];
    const host = ((Array.isArray(fwd) ? fwd[0] : fwd) || req.headers.host || '').split(',')[0].trim().toLowerCase();
    let originHost = '';
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      originHost = '';
    }
    if (!originHost || originHost !== host) throw new ApiError(403, 'FORBIDDEN_ORIGIN', '请求来源不被允许');
  }
}

export function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    req.on('data', (c: Buffer) => {
      if (done) return;
      size += c.length;
      if (size > MAX_BODY) {
        done = true;
        reject(new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求内容过大'));
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!done) {
        done = true;
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });
    req.on('error', (e) => {
      if (!done) {
        done = true;
        reject(e);
      }
    });
  });
}
