// JSON 行日志。字段名与取值必须与 docs/deployment.json 的错误日志规则一致：level（小写）、msg。
// 不记录密码、令牌、Cookie、请求体等敏感内容。
export type Level = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

const SENSITIVE = /pass(word)?|token|cookie|secret|authorization|key|credential/i;

export interface Logger {
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  fatal(msg: string, fields?: Record<string, unknown>): void;
}

function clean(fields: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    if (SENSITIVE.test(k)) continue;
    if (v instanceof Error) {
      out[k] = { name: v.name, message: v.message, stack: v.stack };
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function createLogger(write: (line: string) => void, minLevel: Level = 'debug'): Logger {
  const order: Level[] = ['debug', 'info', 'warn', 'error', 'fatal'];
  const min = order.indexOf(minLevel);
  const emit = (level: Level, msg: string, fields?: Record<string, unknown>) => {
    if (order.indexOf(level) < min) return;
    const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...clean(fields) });
    write(line);
  };
  return {
    debug: (m, f) => emit('debug', m, f),
    info: (m, f) => emit('info', m, f),
    warn: (m, f) => emit('warn', m, f),
    error: (m, f) => emit('error', m, f),
    fatal: (m, f) => emit('fatal', m, f),
  };
}

let current: Logger = createLogger((line) => process.stdout.write(line + '\n'), (process.env.LOG_LEVEL as Level) || 'info');

export const log: Logger = {
  debug: (m, f) => current.debug(m, f),
  info: (m, f) => current.info(m, f),
  warn: (m, f) => current.warn(m, f),
  error: (m, f) => current.error(m, f),
  fatal: (m, f) => current.fatal(m, f),
};

export function setLogger(l: Logger): void {
  current = l;
}
