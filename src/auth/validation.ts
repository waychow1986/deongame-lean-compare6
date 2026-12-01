import { Errors } from '../http/errors.js';

export type Validation<T> = { ok: true; value: T } | { ok: false; fields: Record<string, string> };

const USERNAME_RE = /^[\p{Script=Han}A-Za-z0-9_]+$/u;
const len = (s: string) => [...s].length;

function str(v: unknown, name: string): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw Errors.badRequest(`字段 ${name} 类型不正确`);
  return v;
}

export function checkUsername(raw: string): string | null {
  const u = raw.trim();
  if (!u) return 'REQUIRED';
  if (len(u) < 3 || len(u) > 16 || !USERNAME_RE.test(u)) return 'USERNAME_FORMAT';
  return null;
}

export function validateRegister(body: any): Validation<{ username: string; password: string }> {
  body = body ?? {};
  const username = str(body.username, 'username').trim();
  const password = str(body.password, 'password');
  const confirm = str(body.confirmPassword, 'confirmPassword');
  const fields: Record<string, string> = {};
  const u = checkUsername(username);
  if (u) fields.username = u;
  if (!password) fields.password = 'REQUIRED';
  else if (len(password) < 6 || len(password) > 32) fields.password = 'PASSWORD_FORMAT';
  if (!confirm) fields.confirmPassword = 'REQUIRED';
  else if (password && confirm !== password) fields.confirmPassword = 'PASSWORD_MISMATCH';
  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, value: { username, password } };
}

export function validateLogin(body: any): Validation<{ username: string; password: string }> {
  body = body ?? {};
  const username = str(body.username, 'username').trim();
  const password = str(body.password, 'password');
  const fields: Record<string, string> = {};
  if (!username) fields.username = 'REQUIRED';
  if (!password) fields.password = 'REQUIRED';
  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, value: { username, password } };
}

export function validateRoomName(v: unknown): Validation<string> {
  const s = str(v, 'name').trim();
  if (len(s) > 20) return { ok: false, fields: { name: 'ROOM_NAME_TOO_LONG' } };
  return { ok: true, value: s };
}
