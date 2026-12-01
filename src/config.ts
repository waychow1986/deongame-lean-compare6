// 只从平台注入的环境变量读取依赖与机密（计划 §9.2）。缺失时由 main.ts 写 fatal 日志后退出。
export interface DbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: boolean;
}

export interface AppConfig {
  port: number;
  db: DbConfig;
  testHooksKey: string | null;
}

export class ConfigError extends Error {}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const missing: string[] = [];
  const need = (name: string): string => {
    const v = env[name];
    if (v === undefined || v === '') {
      missing.push(name);
      return '';
    }
    return v;
  };
  const address = need('AIDH_DEP_POSTGRES_ADDRESS');
  const database = need('AIDH_DEP_POSTGRES_DATABASE');
  const user = need('AIDH_DEP_POSTGRES_USER');
  const password = need('AIDH_DEP_POSTGRES_PASSWORD');
  if (missing.length) throw new ConfigError(`缺少环境变量：${missing.join('、')}`);
  const authMode = env.AIDH_DEP_POSTGRES_AUTH_MODE || 'credential';
  if (authMode !== 'credential') {
    throw new ConfigError(`不支持的数据库认证方式 AIDH_DEP_POSTGRES_AUTH_MODE=${authMode}，本应用只支持 credential`);
  }
  const sslmode = (env.AIDH_DEP_POSTGRES_SSLMODE || 'disable').toLowerCase();
  if (!['disable', 'require'].includes(sslmode)) {
    throw new ConfigError(`不支持的 AIDH_DEP_POSTGRES_SSLMODE=${sslmode}，只支持 disable 或 require`);
  }
  const idx = address.lastIndexOf(':');
  const host = idx > 0 ? address.slice(0, idx) : address;
  const port = idx > 0 ? Number(address.slice(idx + 1)) : 5432;
  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new ConfigError('AIDH_DEP_POSTGRES_ADDRESS 应为“主机名:端口”');
  }
  const appPort = env.PORT ? Number(env.PORT) : 8080;
  return {
    port: appPort,
    db: { host, port, database, user, password, ssl: sslmode === 'require' },
    testHooksKey: env.AIDH_SECRET_TEST_HOOKS_KEY ? env.AIDH_SECRET_TEST_HOOKS_KEY : null,
  };
}
