// 启动期测试辅助（IR-363）：以子进程运行已构建的服务（node dist/main.js），
// 用本机 TCP 转发代理制造“数据库暂时不可达”与“迁移中途连接中断”，只连真实 PostgreSQL。
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../../src/config.js';
import { createPool } from '../../src/db/pool.js';

export const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 取一个本机空闲端口（listen(0) 后立即关闭）。 */
export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

/** 真实 PostgreSQL（dev 实例）的主机与端口。 */
export function realDb(): { host: string; port: number } {
  const cfg = readConfig();
  return { host: cfg.db.host, port: cfg.db.port };
}

export async function createSchema(): Promise<string> {
  const schema = 'it_' + randomBytes(6).toString('hex');
  const admin = createPool(readConfig().db);
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
  } finally {
    await admin.end();
  }
  return schema;
}

export async function dropSchema(schema: string): Promise<void> {
  const admin = createPool(readConfig().db);
  try {
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  } finally {
    await admin.end();
  }
}

export async function schemaQuery<T = any>(schema: string, sql: string): Promise<T[]> {
  const pool = createPool(readConfig().db, { schema });
  try {
    return (await pool.query(sql)).rows as T[];
  } finally {
    await pool.end();
  }
}

export interface CutRule {
  /** 客户端发出的字节流中第 occurrence 次出现 marker 时，在转发这段数据之前销毁两端套接字（只对第一个连接生效）。 */
  marker: string;
  occurrence: number;
}

/** 本机 TCP 转发代理：open() 之前端口上没有监听（连接被拒绝），open() 之后原样转发到目标。 */
export class TcpProxy {
  private server: net.Server | null = null;
  private sockets = new Set<net.Socket>();
  private connections = 0;
  cut = false;

  constructor(
    readonly port: number,
    private target: { host: string; port: number },
    private cutRule?: CutRule,
  ) {}

  async open(): Promise<void> {
    const server = net.createServer((client) => this.handle(client));
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.port, '127.0.0.1', () => resolve());
    });
  }

  private handle(client: net.Socket): void {
    const index = ++this.connections;
    const upstream = net.connect(this.target.port, this.target.host);
    this.sockets.add(client);
    this.sockets.add(upstream);
    const done = () => {
      client.destroy();
      upstream.destroy();
      this.sockets.delete(client);
      this.sockets.delete(upstream);
    };
    client.on('error', done);
    upstream.on('error', done);
    client.on('close', done);
    upstream.on('close', done);
    upstream.pipe(client);
    const rule = index === 1 ? this.cutRule : undefined;
    if (!rule) {
      client.pipe(upstream);
      return;
    }
    let seen = 0;
    let tail = '';
    client.on('data', (chunk: Buffer) => {
      if (this.cut && index === 1) return;
      const text = tail + chunk.toString('latin1');
      let from = 0;
      for (;;) {
        const i = text.indexOf(rule.marker, from);
        if (i < 0) break;
        // 只计入不在上一段尾部里已经数过的出现
        if (i + rule.marker.length > tail.length) seen++;
        from = i + 1;
      }
      tail = text.slice(-rule.marker.length);
      if (seen >= rule.occurrence) {
        this.cut = true;
        done();
        return;
      }
      upstream.write(chunk);
    });
  }

  async close(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    this.sockets.clear();
    const server = this.server;
    this.server = null;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

export interface LogRecord {
  ts?: string;
  level?: string;
  msg?: string;
  event?: string;
  [k: string]: unknown;
}

export interface ServiceProcess {
  child: ChildProcess;
  startedAt: number;
  /** 标准输出与标准错误的全部原始行 */
  lines: string[];
  /** 能解析为 JSON 的日志行 */
  records(): LogRecord[];
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null; at: number }>;
  exitInfo: { code: number | null; signal: NodeJS.Signals | null; at: number } | null;
  waitForEvent(event: string, ms: number): Promise<LogRecord>;
  /** 不含口令的最后几行（用于失败信息） */
  tail(n?: number): string;
  stop(): Promise<void>;
}

/** 以子进程启动 node dist/main.js；环境只传 PATH、AIDH_DEP_POSTGRES_*（ADDRESS 指向代理）、PORT、PGOPTIONS、LOG_LEVEL。 */
export function startService(opts: { dbPort: number; appPort: number; schema: string; password?: string }): ServiceProcess {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, LOG_LEVEL: 'info', PORT: String(opts.appPort), PGOPTIONS: `-c search_path=${opts.schema}` };
  for (const [k, v] of Object.entries(process.env)) if (k.startsWith('AIDH_DEP_POSTGRES_')) env[k] = v;
  env.AIDH_DEP_POSTGRES_ADDRESS = `127.0.0.1:${opts.dbPort}`;
  if (opts.password !== undefined) env.AIDH_DEP_POSTGRES_PASSWORD = opts.password;
  const startedAt = Date.now();
  const child = spawn(process.execPath, ['dist/main.js'], { cwd: REPO_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const lines: string[] = [];
  const listeners = new Set<() => void>();
  const collect = (stream: NodeJS.ReadableStream) => {
    let buf = '';
    stream.setEncoding('utf8');
    stream.on('data', (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        lines.push(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
      for (const l of listeners) l();
    });
    stream.on('end', () => {
      if (buf) lines.push(buf);
      buf = '';
      for (const l of listeners) l();
    });
  };
  collect(child.stdout!);
  collect(child.stderr!);
  const svc: ServiceProcess = {
    child,
    startedAt,
    lines,
    exitInfo: null,
    exited: new Promise((resolve) => {
      child.on('exit', (code, signal) => {
        svc.exitInfo = { code, signal, at: Date.now() };
        // 等输出读完再通知
        setTimeout(() => {
          resolve(svc.exitInfo!);
          for (const l of listeners) l();
        }, 100);
      });
    }),
    records() {
      const out: LogRecord[] = [];
      for (const l of lines) {
        try {
          const r = JSON.parse(l);
          if (r && typeof r === 'object') out.push(r as LogRecord);
        } catch {
          // 非 JSON 行忽略
        }
      }
      return out;
    },
    waitForEvent(event, ms) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const r = svc.records().find((x) => x.event === event);
          if (r) {
            finish();
            resolve(r);
          } else if (svc.exitInfo) {
            finish();
            reject(new Error(`服务在出现 ${event} 之前已退出（退出码 ${svc.exitInfo.code}）；最后几行日志：\n${svc.tail()}`));
          }
        };
        const timer = setTimeout(() => {
          finish();
          reject(new Error(`等待 ${event} 超时（${ms} 毫秒）；最后几行日志：\n${svc.tail()}`));
        }, ms);
        const finish = () => {
          clearTimeout(timer);
          listeners.delete(check);
        };
        listeners.add(check);
        check();
      });
    },
    tail(n = 8) {
      const pw = process.env.AIDH_DEP_POSTGRES_PASSWORD;
      return lines
        .slice(-n)
        .map((l) => (pw ? l.split(pw).join('***') : l))
        .map((l) => (l.length > 400 ? l.slice(0, 400) + '…' : l))
        .join('\n');
    },
    async stop() {
      if (svc.exitInfo) return;
      child.kill('SIGTERM');
      const t = setTimeout(() => child.kill('SIGKILL'), 5000);
      await svc.exited;
      clearTimeout(t);
    },
  };
  return svc;
}

/** 输出中是否出现给定机密（只返回布尔值，失败信息里不打印机密）。 */
export function containsSecret(lines: string[], secret: string | undefined): boolean {
  if (!secret) return false;
  return lines.some((l) => l.includes(secret));
}

/** 尝试连接本机端口：能连上返回 true。 */
export function canConnect(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => {
      s.destroy();
      resolve(true);
    });
    s.once('error', () => resolve(false));
  });
}
