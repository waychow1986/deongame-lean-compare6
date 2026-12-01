import { describe, it, expect } from 'vitest';
import { validateRegister, validateLogin, validateRoomName } from '../../src/auth/validation.js';
import { hashPassword, verifyPassword } from '../../src/auth/passwords.js';

describe('注册校验（FR-001、AC15）', () => {
  const ok = (u: string, p = 'secret1', c = p) => validateRegister({ username: u, password: p, confirmPassword: c });
  it('接受 3～16 位中文、字母、数字、下划线', () => {
    expect(ok('abc').ok).toBe(true);
    expect(ok('张三丰').ok).toBe(true);
    expect(ok('a'.repeat(16)).ok).toBe(true);
    expect(ok('Ab_9中文').ok).toBe(true);
  });
  it('去掉首尾空白后再判断', () => {
    const r = ok('  abc  ');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.username).toBe('abc');
  });
  it('拒绝长度不符或含非法字符的用户名', () => {
    for (const u of ['ab', 'a'.repeat(17), 'a b c', 'abc!', 'ab-c', '😀😀😀']) {
      const r = ok(u);
      expect(r.ok, u).toBe(false);
      if (!r.ok) expect(r.fields.username).toBe('USERNAME_FORMAT');
    }
  });
  it('密码按码点计 6～32 位', () => {
    expect(ok('abc', '123456').ok).toBe(true);
    expect(ok('abc', 'x'.repeat(32)).ok).toBe(true);
    const short = ok('abc', '12345');
    expect(short.ok).toBe(false);
    if (!short.ok) expect(short.fields.password).toBe('PASSWORD_FORMAT');
    const long = ok('abc', 'x'.repeat(33));
    expect(long.ok).toBe(false);
  });
  it('两次密码不一致', () => {
    const r = ok('abc', '123456', '1234567');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fields.confirmPassword).toBe('PASSWORD_MISMATCH');
  });
  it('必填项没填时全部列出', () => {
    const r = validateRegister({ username: '', password: '', confirmPassword: '' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fields).toEqual({ username: 'REQUIRED', password: 'REQUIRED', confirmPassword: 'REQUIRED' });
  });
  it('类型不对视为请求格式错误', () => {
    expect(() => validateRegister({ username: 1, password: 'x', confirmPassword: 'x' })).toThrow();
  });
});

describe('登录校验', () => {
  it('缺项时 REQUIRED', () => {
    const r = validateLogin({ username: ' ', password: '' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fields).toEqual({ username: 'REQUIRED', password: 'REQUIRED' });
  });
});

describe('房间名', () => {
  it('最多 20 个码点，去首尾空白', () => {
    expect(validateRoomName('  我的房间 ')).toEqual({ ok: true, value: '我的房间' });
    expect(validateRoomName('房'.repeat(20)).ok).toBe(true);
    expect(validateRoomName('房'.repeat(21)).ok).toBe(false);
    expect(validateRoomName(undefined)).toEqual({ ok: true, value: '' });
  });
});

describe('密码哈希（D9）', () => {
  it('同一密码两次哈希不同，校验正确', async () => {
    const a = await hashPassword('secret12');
    const b = await hashPassword('secret12');
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(await verifyPassword('secret12', a)).toBe(true);
    expect(await verifyPassword('secret13', a)).toBe(false);
  });
  it('格式不对的哈希返回 false', async () => {
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
});
