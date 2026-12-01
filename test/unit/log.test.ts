import { describe, it, expect } from 'vitest';
import { createLogger } from '../../src/log.js';

function capture() {
  const lines: string[] = [];
  const logger = createLogger((line) => lines.push(line));
  return { lines, logger };
}

describe('日志（错误日志规则 app-error-log 依赖的字段）', () => {
  it('error 与 fatal 写成单行 JSON，含小写 level 与 msg 字段', () => {
    const { lines, logger } = capture();
    logger.error('数据库连接失败', { event: 'db_error' });
    logger.fatal('启动配置缺失', { event: 'config_missing' });
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line.includes('\n')).toBe(false);
      const obj = JSON.parse(line);
      expect(typeof obj.ts).toBe('string');
      expect(typeof obj.msg).toBe('string');
    }
    expect(JSON.parse(lines[0]).level).toBe('error');
    expect(JSON.parse(lines[1]).level).toBe('fatal');
    expect(JSON.parse(lines[0]).event).toBe('db_error');
  });

  it('不输出密码、令牌、Cookie 等敏感字段的值', () => {
    const { lines, logger } = capture();
    logger.info('请求', { password: 'hunter2xx', token: 'tok-abc', cookie: 'dg_session=zzz', authorization: 'Bearer q', confirmPassword: 'p2', userId: 7 });
    const text = lines.join('');
    expect(text).not.toContain('hunter2xx');
    expect(text).not.toContain('tok-abc');
    expect(text).not.toContain('dg_session=zzz');
    expect(text).not.toContain('Bearer q');
    expect(text).not.toContain('p2"');
    expect(JSON.parse(lines[0]).userId).toBe(7);
  });

  it('错误对象只记录名称、消息与堆栈', () => {
    const { lines, logger } = capture();
    logger.error('未预期的错误', { err: new Error('boom') });
    const obj = JSON.parse(lines[0]);
    expect(obj.err.message).toBe('boom');
    expect(obj.err.name).toBe('Error');
  });
});
