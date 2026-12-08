# 修复：服务启动时数据库短暂不可达导致启动失败 编码计划

依据：已确认意图第 2 版（AC1～AC8、意图假设 1～6、Q1～Q4 的答案均为“本次不纳入”）、规格 `spec.md`（FR-001～FR-017、A-1～A-4）、系统现状 `.ai-delivery/system-current.md`（下称“现状”）、项目宪章。本次没有原型（无界面变化）。

**现状沿用，不在本计划中重写**：单进程 Node.js + PostgreSQL、`pg` 8.23.1 连接池（5 秒连接超时）、迁移执行器 `src/db/migrate.ts`（文件名顺序、`schema_migrations`、咨询锁、每个文件一个事务）、JSON 行日志与敏感字段过滤、`/healthz`、测试分层与命令（现状第 1～11 节；接口契约 `docs/api.md`）。本计划只写这次改什么。

本次一件事（缺陷修复 IR-363）：

| # | 改动 | 规格 | 验收标准 |
|---|---|---|---|
| A | 先补复现测试：真实启动服务进程，经测试内的 TCP 代理连真实 PostgreSQL，代理在启动后前若干秒“连接超时 / 拒绝连接”，之后转发。在旧代码上失败（服务以“数据库迁移失败”退出） | FR-017 | AC6 |
| B | 启动阶段对连接类错误做有限重试：1、2、4、8、15、15… 秒递增间隔，总时限 120 秒；每次重试前写一条 warn；超时限仍连不上才写原来的 fatal 并以 1 退出；迁移 SQL 出错、口令错误等立即失败；重试期间收到 SIGTERM/SIGINT 立即退出 | FR-001～FR-016 | AC1～AC5、AC7、AC8 |

本计划随附写出的非生产文件：

- `.ai-delivery/features/003-v1/runtime/deployment.json`：开发者命令（§7.2）。
- `docs/dependencies.json`、`docs/deployment.json`、`scripts/probe/postgres.sh`：**不改**（理由见 §8）。

## 1. 关键决定

| # | 决定 | 理由（指回） |
|---|---|---|
| K1 | **新增模块 `src/db/startup.ts`，在现有 `migrate()` 外面包一层重试** `migrateWithRetry()`；`src/main.ts` 用它替换对 `migrate()` 的直接调用。`migrate.ts`、`pool.ts`、`config.ts`、`log.ts` 都不改。 | FR-001、FR-012、FR-013。“一次尝试”= 一次完整的 `migrate(pool)`（规格“领域术语”），重新调用即从取连接开始；已提交的迁移由 `schema_migrations` 跳过、未提交的事务随连接断开回滚，都是 `migrate.ts` 现有行为，不需要改它。连接池与 5 秒超时不变（Q2）。 |
| K2 | **连接类错误按白名单判定**（`isConnectionError(err)`，详见 §4.2）：Node 网络错误码（`ECONNREFUSED`、`ECONNRESET`、`ETIMEDOUT`、`EHOSTUNREACH`、`ENETUNREACH`、`EAI_AGAIN`、`ENOTFOUND`、`EPIPE`、`ECONNABORTED`）；PostgreSQL SQLSTATE `08` 类（连接异常）与 `57P01`、`57P02`、`57P03`（正在关闭 / 崩溃重启 / 正在启动）；`pg` 8.23.1 不带错误码的连接错误消息（连接超时、连接意外断开、客户端已不可查询、连接池取连接超时）。**其余一律不可重试**（含 `28P01` 口令错误、`28000`、`3D000` 库不存在、`42501` 权限不足、迁移 SQL 的任何错误）。 | 规格“领域术语”的连接类 / 配置类错误、FR-008、FR-009、A-4（不认识的错误按不可重试）。错误形状已在本会话用 `pg@8.23.1` 实测（拒绝连接 → `code=ECONNREFUSED`；对端接受连接但不应答 → 无 `code`、消息 `Connection terminated due to connection timeout`，正是 IR-363 的错误；对端收到启动包即断开 → `Connection terminated unexpectedly`；主机名解析不到 → `code=ENOTFOUND`）。其余消息取自 `pg`/`pg-pool` 8.23.1 源码（`client.js:204,767,774`、`pg-pool/index.js:224,276`），版本已在 `package-lock.json` 锁定。 |
| K3 | **间隔与总时限为固定常量**：第 n 次重试前等待 `min(1000 × 2^(n−1), 15000)` 毫秒；总时限 120,000 毫秒，从第一次尝试开始计时；某次尝试失败后，若 `失败时刻 + 下一次等待 − 开始时刻 > 120,000` 就不再重试、直接按 FR-006 失败。不提供环境变量。 | FR-002、FR-003、A-1；Q2“连接超时不做成可配置”同理不为间隔加配置。按此规则，连接被立即拒绝时在第 0、1、3、7、15、30、45、60、75、90、105、120 秒尝试（11 次重试），第 120 秒那次失败后放弃；每次都等满 5 秒超时时在第 0、6、13、22、35、55、75、95、115 秒尝试，第 120 秒放弃。两种情况放弃时刻都在 [105 秒, 120 秒 + 5 秒] 内（AC4）。 |
| K4 | **等待用“会阻止进程退出”的定时器**（`node:timers/promises` 的 `setTimeout`），不用现状的 `systemClock()`。 | `systemClock()` 的定时器调用了 `unref()`（`src/clock.ts:22`）。重试等待期间连接池里没有任何连接，若定时器也 `unref`，Node 进程会因事件循环为空而以退出码 0 静默退出——既不监听也不写 fatal，违反 FR-006、FR-014。现状约定“计时经 `Clock`”是为测试可替换；这里改为把 `now()` 与 `sleep()` 作为可选参数注入（单元测试传假实现），达到同样目的。 |
| K5 | **SIGTERM/SIGINT 处理提前到迁移之前注册**：服务还没创建应用（迁移阶段，含重试等待与进行中的连接尝试）时收到信号，写 info“正在退出”（`event=shutdown`，现有写法）并立即以退出码 0 退出；应用已创建后仍走现有的关闭流程，不变。 | FR-015、A-3（“与现状收到停止信号时一致：info‘正在退出’、退出码 0”）。迁移阶段还没有应用与房间需要关闭；进行中的迁移事务随连接断开由 PostgreSQL 回滚（FR-012）。不用 `AbortSignal` 把信号传进重试循环：直接退出更简单，且不必等最长 5 秒的连接超时。 |
| K6 | **日志**：每次决定重试时写一条 warn `数据库暂时无法连接，第 N 次重试`（`event=migrate_retry`，字段 `retry`、`delayMs`、`err`）；最终放弃与不可重试错误仍写**与现状逐字相同**的 fatal `数据库迁移失败`（`event=migrate_failed`，字段只有 `err`），不加重试次数、耗时或地址。成功后的 info `数据库迁移完成`、`服务已启动` 不变。 | FR-004、FR-005、FR-006、A-2；Q1“fatal 不加字段”。`err` 经现有 `clean()` 只输出 `name/message/stack`，`pg` 的这些错误消息最多含“主机:端口”，不含口令（FR-016、AC8，§9）。不新增错误日志规则：warn 不在 `app-error-log` 的取值中，这正是 FR-005 想要的（Q3：规则不改）。 |
| K7 | **复现与过程测试真实启动服务进程**（`node dist/main.js`，与镜像中 `CMD` 相同），在测试进程里起一个 TCP 代理站在服务与真实 PostgreSQL（`AIDH_DEP_POSTGRES_ADDRESS` 的 dev 实例）之间，按测试需要切换“拒绝连接 / 接受但不应答 / 转发”。服务子进程用 `PGOPTIONS=-c search_path=it_<随机>` 落到临时模式，测完删除。 | FR-017、AC6、宪章“Mock 不能替代验收证据”：数据库是真实的，代理只制造网络层的不可达，正是 IR-363 的情形。必须是真进程：退出码、fatal、`process.exit` 与信号行为都只能在进程级观察。`PGOPTIONS` 是 `pg` 读取的标准环境变量（`pg/lib/connection-parameters.js:9-23,83`，`createPool` 不传 `options` 时生效），不需要为测试改产品代码（H1）。 |
| K8 | **不新增端到端用例**；`functionalTests` 运行现有的全部端到端用例。 | 本次没有界面与接口变化；“数据库在服务启动时不可达”在测试环境中无法从公开入口制造（不能停共享的依赖实例、不能由用例重启服务、读不到服务日志），AC1～AC6、AC8 由集成测试证明（§6.4、§7.1）。AC7 要求“已有的端到端测试全部通过”，所以跑全量。 |

## 2. 改哪些文件与顺序

### 2.1 文件清单

| 文件 | 新增/修改 | 内容 |
|---|---|---|
| `test/integration/startup-support.ts` | 新增 | 测试辅助：`DbProxy`（TCP 代理，模式 `refuse` / `stall` / `forward`）、`startService()`（构建产物子进程、逐行收集 JSON 日志、等待事件、读退出码与信号）、临时模式的建删。§5.3 |
| `test/integration/startup-retry.test.ts` | 新增 | 进程级测试 ①～⑧（§7.1），含复现测试 ① |
| `test/unit/startup-retry.test.ts` | 新增 | `retryDelayMs`、`isConnectionError`、`migrateWithRetry`（注入假 `now`/`sleep`/`migrate`/日志器）的单元测试（§7.1） |
| `src/db/startup.ts` | 新增 | `STARTUP_RETRY` 常量、`retryDelayMs()`、`isConnectionError()`、`migrateWithRetry()`（§4.2、§5.1） |
| `src/main.ts` | 修改 | 迁移前注册信号处理（K5）；`migrate(pool)` 改为 `migrateWithRetry(pool)`；其余不变（§5.2） |
| `.ai-delivery/features/003-v1/runtime/deployment.json` | 新增 | 开发者命令（§7.2） |
| `.ai-delivery/features/003-v1/reports/implementation.md` | 新增（实现时） | 进度、复现测试修改前后两次的输出摘要、实现中自定的事项（§10.4）、冒烟用例更新（无） |

不改：`src/db/migrate.ts`、`src/db/pool.ts`、`src/config.ts`、`src/log.ts`、`src/app.ts`、迁移文件、`web/`、`e2e/`、`docs/*`、`scripts/*`、`Dockerfile`、`package.json`、`package-lock.json`、`vitest.config.ts`（长用例在测试文件内单独给超时）。

### 2.2 实现顺序（测试先行；每步完成后在本地提交一次）

1. **复现测试先行**：写 `test/integration/startup-support.ts` 与 `test/integration/startup-retry.test.ts`（全部 ①～⑧）。在**未修改的代码**上执行 `npm run build && npx vitest run test/integration/startup-retry.test.ts`，记录复现测试 ①、② 的失败输出（期望：子进程在约 5 秒时写 fatal `数据库迁移失败`、`err.message` 为 `Connection terminated due to connection timeout` / `connect ECONNREFUSED …`、退出码 1）。其余用例在旧代码上的结果一并记录（⑤⑥ 预计通过——它们是不变行为的护栏）。提交测试。
2. **单元测试先行**：写 `test/unit/startup-retry.test.ts`，确认因 `src/db/startup.ts` 不存在而失败。
3. 实现 `src/db/startup.ts`，单元测试通过。
4. 修改 `src/main.ts`；`npm run build` 后重跑 `startup-retry.test.ts`，①～⑧ 全部通过（这是复现测试修改后的第二次运行，记录输出）。
5. 全量：`npm run lint`、`npm run build`、`npm run test:unit`、`npm run test:integration`；写实现报告。端到端用例不在本地跑（未改动的既有端到端用例不运行，见技能“测试先行”；由平台在测试环境执行 `functionalTests`）。

## 3. 数据模型

不变。不新增、不修改任何表、索引或迁移文件（意图不做的事第 7 条）。`schema_migrations` 的写入仍只由 `migrate.ts` 在每个迁移文件的事务内完成；重试只是重新调用它（FR-012）。

测试只在临时模式 `it_<12 位十六进制>` 中建表（由被测服务自己迁移），测完 `DROP SCHEMA … CASCADE`；⑤ 另外在临时模式里预先建一张冲突的 `users(id int)` 表，用来制造真实的迁移 SQL 错误。

## 4. 接口契约

### 4.1 对外接口

HTTP 接口、页面、`/healthz` 的判断方式与返回都不变（`docs/api.md` 不改）。唯一可观察的变化在**启动阶段的日志与退出行为**，见 4.3。

### 4.2 模块契约：`src/db/startup.ts`

```ts
import type pg from 'pg';
import type { Logger } from '../log.js';

export const STARTUP_RETRY = { firstDelayMs: 1000, maxDelayMs: 15000, totalMs: 120000 } as const;

/** 第 retry 次重试（从 1 开始）前的等待毫秒数：1000、2000、4000、8000、15000、15000… */
export function retryDelayMs(retry: number): number;

/** 是否连接类错误（可重试）。不认识的一律 false。 */
export function isConnectionError(err: unknown): boolean;

export interface RetryDeps {
  migrate?: (pool: pg.Pool) => Promise<string[]>; // 缺省为 ./migrate.js 的 migrate
  now?: () => number;                              // 缺省 Date.now
  sleep?: (ms: number) => Promise<void>;           // 缺省 node:timers/promises 的 setTimeout（ref 的，K4）
  log?: Logger;                                    // 缺省 ../log.js 的 log
}

/** 执行迁移；连接类错误在总时限内按递增间隔重试。成功返回本次新执行的迁移文件名；
 *  不可重试的错误或时限到期时抛出最后一次的原始错误（由 main.ts 写 fatal）。 */
export function migrateWithRetry(pool: pg.Pool, deps?: RetryDeps): Promise<string[]>;
```

`isConnectionError(err)` 的判定（`err` 不是对象时为 false）：

| 依据 | 取值 | 对应 |
|---|---|---|
| `err.code`（Node 网络错误） | `ECONNREFUSED`、`ECONNRESET`、`ETIMEDOUT`、`EHOSTUNREACH`、`ENETUNREACH`、`EAI_AGAIN`、`ENOTFOUND`、`EPIPE`、`ECONNABORTED` | 连接被拒绝、连接被断开、超时、主机名暂时解析不到 |
| `err.code`（PostgreSQL SQLSTATE，5 位） | 以 `08` 开头；`57P01`（admin_shutdown）、`57P02`（crash_shutdown）、`57P03`（cannot_connect_now） | 连接异常；数据库正在关闭 / 正在启动 |
| `err.message`（`pg` 8.23.1 无错误码的连接错误，全文相等） | `Connection terminated due to connection timeout`、`Connection terminated unexpectedly`、`Connection terminated`、`timeout exceeded when trying to connect`、`Client has encountered a connection error and is not queryable`、`Client was closed and is not queryable` | 5 秒取连接超时（IR-363）；执行 SQL 前或执行中连接断开；断开后 `ROLLBACK` 报的错 |
| 其余 | 一律 false | `28P01`、`28000`、`3D000`、`42501`、迁移 SQL 错误（`42P07` 等）、TLS 协商失败等，按 A-4 不重试 |

最后一行的“断开后 `ROLLBACK` 报的错”：迁移文件执行中连接断开时，`migrate.ts` 的 `catch` 里 `ROLLBACK` 会以“客户端已不可查询”替换原错误抛出（`src/db/migrate.ts:28-32`），因此这两条消息也算连接类，`migrate.ts` 不需要改。

### 4.3 启动阶段的日志契约（公开观察点，服务标准输出的 JSON 行）

| 时机 | `level` | `msg` | `event` | 其他字段 | 变化 |
|---|---|---|---|---|---|
| 配置缺失 / 非法 | fatal | （现状的配置错误消息） | `config_error` | — | 不变，立即退出码 1（FR-010） |
| 连接类错误、将再次尝试 | **warn** | `数据库暂时无法连接，第 N 次重试`（N 为阿拉伯数字） | **`migrate_retry`** | `retry`（整数，从 1 起）、`delayMs`（本次等待毫秒数）、`err`（`name`/`message`/`stack`） | **新增**（FR-004） |
| 迁移成功 | info | `数据库迁移完成` | `migrated` | `applied`（本次新执行的文件名数组） | 不变（FR-007） |
| 开始监听 | info | `服务已启动` | `started` | `port`、`testHooks` | 不变 |
| 时限到期 / 不可重试错误 | fatal | `数据库迁移失败` | `migrate_failed` | `err` | 不变，退出码 1（FR-006、FR-008、FR-009；Q1 不加字段） |
| 迁移阶段收到 SIGTERM/SIGINT | info | `正在退出` | `shutdown` | `signal` | **新时机**（原来迁移阶段的信号会直接终止进程、不写日志），退出码 0（FR-015、A-3） |

“第几次重试”既在 `msg` 中也在 `retry` 字段中；测试按 `event`/`retry`/`delayMs` 断言，不依赖消息全文。数据库一开始就可用时不出现任何 `migrate_retry`（FR-011）。

## 5. 实现要点

### 5.1 `migrateWithRetry()`（`src/db/startup.ts`）

```ts
export async function migrateWithRetry(pool, deps = {}) {
  const run = deps.migrate ?? migrate, now = deps.now ?? Date.now,
        sleep = deps.sleep ?? ((ms) => delay(ms)), logger = deps.log ?? log; // delay = timers/promises.setTimeout
  const start = now();
  for (let retry = 1; ; retry++) {
    try {
      return await run(pool);
    } catch (err) {
      if (!isConnectionError(err)) throw err;                         // FR-008、FR-009、A-4
      const wait = retryDelayMs(retry);
      if (now() + wait - start > STARTUP_RETRY.totalMs) throw err;    // FR-003：下一次开始会晚于总时限
      logger.warn(`数据库暂时无法连接，第 ${retry} 次重试`, { event: 'migrate_retry', retry, delayMs: wait, err });
      await sleep(wait);
    }
  }
}
```

- 不在这里写 fatal、不调用 `process.exit`：抛出的错误交给 `main.ts` 现有的 `catch`，fatal 的写法与退出码因此与现状逐字相同（FR-006、K6）。
- `retryDelayMs(n) = Math.min(1000 * 2 ** (n - 1), 15000)`，`n ≥ 1`。
- 每次尝试共用同一个连接池：失败的连接不会留在池中（取连接超时的连接由 `pg-pool` 销毁；断开的客户端 `_queryable=false`，`release()` 时被移除，`pg-pool/index.js:392`）。本会话实测这几种失败都不会触发连接池的 `error` 事件，所以 `pool.ts` 中 error 级的 `数据库连接异常` 不会在重试期间出现（FR-005）；集成测试仍断言“连上之前没有 error/fatal”作为证据。

### 5.2 `src/main.ts`

```ts
async function main() {
  // 读取配置：不变（失败写 fatal config_error，退出 1）
  const pool = createPool(cfg.db);
  let shutdown = (signal: string) => {                 // 迁移阶段：还没有应用要关
    log.info('正在退出', { event: 'shutdown', signal });
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  try {
    const applied = await migrateWithRetry(pool);      // 原来是 migrate(pool)
    log.info('数据库迁移完成', { event: 'migrated', applied });
  } catch (err) {
    log.fatal('数据库迁移失败', { event: 'migrate_failed', err });
    process.exit(1);
  }
  // 创建应用、监听、写“服务已启动”：不变
  shutdown = async (signal) => { /* 现有的关闭流程，逐行不变 */ };
}
```

- 信号处理只注册一次，处理函数通过变量 `shutdown` 在“迁移阶段”与“已监听”之间切换；已监听后的关闭流程（5 秒兜底、`app.close()`、`pool.end()`、退出码 0）与现状相同。
- `uncaughtException` / `unhandledRejection` 处理不变。

### 5.3 测试辅助（`test/integration/startup-support.ts`）

- `DbProxy`：`node:net` 实现。`listen()` 先在 `127.0.0.1:0` 上取得端口；三种模式：
  - `refuse`：关闭监听，端口上没有进程，连接得到 `ECONNREFUSED`；切到其他模式时在同一端口重新监听。
  - `stall`：接受连接、不读不写，客户端 5 秒后得到 `Connection terminated due to connection timeout`（IR-363 原样）。
  - `forward`：每个新连接对 `AIDH_DEP_POSTGRES_ADDRESS` 建一条连接并双向转发（TLS 由 `pg` 与数据库端到端协商，代理只转发字节，`SSLMODE=require` 时同样适用）。
  - `close()` 销毁全部连接并停止监听。
- `startService({ proxyPort, schema, env? })`：以 `process.execPath dist/main.js` 启动子进程；环境变量取当前进程的 `AIDH_DEP_POSTGRES_*`，把 `AIDH_DEP_POSTGRES_ADDRESS` 改为 `127.0.0.1:<代理端口>`，`PGOPTIONS=-c search_path=<schema>`，`PORT=0`（随机端口，从 `started` 日志的 `port` 字段取得），不设 `AIDH_SECRET_TEST_HOOKS_KEY`；允许测试覆盖个别变量（⑥ 的错误口令）。逐行解析标准输出的 JSON（非 JSON 行原样保留），提供 `waitFor(pred, timeoutMs)`、`exit`（`{ code, signal }` 的 Promise）、`lines`、`kill(signal)`。子进程在 `afterEach` 中一律 `SIGKILL` 兜底，代理关闭、临时模式删除。
- 文件开头 `beforeAll` 执行一次 `npm run build`（保证测的是当前源码；`tsc` 7 约数秒）。
- 测试只读取口令所在的环境变量用于传给子进程与“不出现在日志中”的比较，断言失败信息中不打印口令（只报告“日志中出现了口令”与行号）。

## 6. 可测性约定

### 6.1 接口契约位置

- HTTP 接口仍以 `docs/api.md` 为准，本次不变。
- 启动阶段的日志与退出码契约以本计划 §4.3 为准（第 12 步更新系统现状时并入现状）。

### 6.2 关键控件的无障碍角色与可见名称

本次没有界面变化，不涉及；现有页面的约定不变。

### 6.3 造数与清理

- 不新增任何造数入口，不为测试增加产品能力（K7：子进程落到临时模式用的是 `pg` 现成的 `PGOPTIONS`）。
- 集成测试自建临时模式 `it_<随机>`、自起代理与子进程，测完 `SIGKILL` 子进程、关代理、`DROP SCHEMA … CASCADE`；与现有集成测试的隔离做法一致（现状第 10 节）。
- “数据库不可达”由测试进程内的 TCP 代理制造（§5.3）：只影响被测子进程到代理这一段，真实数据库实例不受影响。
- ⑧ 用测试自己的连接对咨询锁 7310042 加锁几秒，制造“迁移执行中连接断开”的确定时机，测完释放（§7.1、§10.1 R6）。

### 6.4 测试身份

无。部署声明的 `testIdentities` 仍为空：本次新增的测试都是集成测试，只用依赖 dev 实例的 `AIDH_DEP_POSTGRES_*`；现有端到端用例自建自删账号。

### 6.5 公开观察点（本次新增或含义改变的）

| 观察点 | 从哪里读 | 取值 |
|---|---|---|
| 启动重试日志 | 服务标准输出的 JSON 行，`event=migrate_retry` | `level=warn`；`retry` 为 1、2、3…；`delayMs` 为 1000、2000、4000、8000、15000、15000… |
| 迁移阶段的停止 | 同上，`event=shutdown` | `level=info`，`signal` 为 `SIGTERM` 或 `SIGINT`；进程退出码 0 |
| 最终失败 | 同上，`event=migrate_failed` | `level=fatal`，`msg=数据库迁移失败`；进程退出码 1（与现状相同） |
| 服务是否已进入可用状态 | `GET /healthz`；`event=started` 日志 | 重试期间端口未监听（连接被拒绝）；监听后与现状相同 |

### 6.6 端到端用例怎么运行

沿用现状：Playwright 1.65.1，`baseURL` 取 `AIDH_SERVICE_DEONGAME_URL`，造数口令取 `AIDH_SECRET_TEST_HOOKS_KEY`；本次不新增、不修改端到端用例（K8）。全量：`npx playwright test -c e2e/playwright.config.ts`。

第 9 步核验说明：测试环境中无法从公开入口让数据库在服务启动时不可达，也读不到服务日志、不能重启服务，因此 AC1～AC6、AC8 只能以集成测试为证据（`test-gap`）；AC7 可以在测试环境直接核验（服务已部署健康、`/healthz` 返回 200、全量端到端通过）。

## 7. 怎么证明做对

### 7.1 验收标准与测试对照（只列本次新增的测试；现有测试全部保留并继续通过）

集成测试 `test/integration/startup-retry.test.ts` 全部是**进程级**测试：`node dist/main.js` 子进程 + 测试内 TCP 代理 + 真实 PostgreSQL dev 实例（临时模式）。①～⑦ 放在一个 `describe.concurrent` 中并行执行；⑧ 要持有全库的咨询锁，放在其后单独的 `describe` 中串行执行。单个用例超时：③ 180 秒，其余 60 秒；`beforeAll`（构建）120 秒。

| 编号 | 场景 | 断言 | 验收标准 / 规格 |
|---|---|---|---|
| **①（复现测试 1，IR-363 原样）** | 代理 `stall` 12 秒（每次连接都在 5 秒后超时）→ 切到 `forward` | 60 秒内出现 `started`；`GET /healthz` 为 200 `{"status":"ok"}`；`migrate_retry` 至少 1 条，`retry` 从 1 连续递增，条数等于代理在 `stall` 期间接受的连接数（每次连接类失败恰好一条 warn）；`migrated` 之前没有 `level` 为 error/fatal 的行，全部输出中没有“数据库迁移失败”；`migrated` 之后才有 `started`。**在旧代码上失败**：约 5 秒时出现 fatal `migrate_failed`、退出码 1 | AC1、AC2、AC6；FR-001、FR-004、FR-005、FR-007、FR-014、FR-017 |
| **②（复现测试 2，拒绝连接）** | 代理 `refuse` 8 秒 → `forward` | 同 ① 的前四项；`delayMs` 依次为 1000、2000、4000（不减、至少一次严格变长）；全部输出不含 `AIDH_DEP_POSTGRES_PASSWORD` 的值。**在旧代码上失败**：立即 fatal、退出码 1 | AC1、AC2、AC3、AC6、AC8；FR-002 |
| ③ 一直不可达 | 代理始终 `refuse`；口令用测试生成的哨兵串 | 退出码 1；从启动到退出 105～130 秒（120 秒 + 一次连接超时 5 秒 + 进程启动余量）；最后一行 JSON 是唯一一条 fatal `数据库迁移失败`、`event=migrate_failed`；之前有 10 或 11 条 `migrate_retry`（第 11 次重试按计划恰在第 120 秒开始，毫秒级的累积耗时会让它越过总时限而不再进行，两种都符合 FR-003），`retry` 从 1 连续递增，`delayMs` 依次为 1000、2000、4000、8000、15000、15000…；相邻两条 warn 的 `ts` 间隔不小于前一条的 `delayMs`（容差 50 毫秒）；没有 `migrated`、`started`；距启动 105 秒之前没有 fatal、进程未退出；全部输出不含哨兵口令 | AC3、AC4、AC8；FR-003、FR-006、FR-014、FR-016 |
| ④ 重试期间停止 | 代理 `refuse`；等到第 1 条 `migrate_retry` 后发 `SIGTERM` | 3 秒内退出、退出码 0；有 info `正在退出`、`event=shutdown`、`signal=SIGTERM`；没有 fatal，没有“数据库迁移失败” | FR-015、A-3 |
| ⑤ 迁移 SQL 出错 | 临时模式里先建冲突表 `users(id int)`；代理 `forward` | 15 秒内退出、退出码 1；唯一 fatal `数据库迁移失败`、`event=migrate_failed`，`err.message` 含 `already exists`；没有 `migrate_retry`；临时模式的 `schema_migrations` 中没有 `001_init.sql`（且 `sessions` 表不存在，说明该迁移已回滚） | AC5；FR-008、FR-012 |
| ⑥ 口令错误 | 代理 `forward`；口令用哨兵串 | 15 秒内退出码 1、fatal `migrate_failed`；没有 `migrate_retry`；全部输出不含哨兵口令 | AC8；FR-009、FR-016 |
| ⑦ 一开始就可用 | 代理一直 `forward` | `migrated` 的 `applied` 为 3 个迁移文件；`started`；`/healthz` 200 `{"status":"ok"}`；没有任何 `level=warn` 的 `migrate_retry`，没有 error/fatal；之后发 `SIGTERM`：`正在退出`、退出码 0（现有关闭流程不变） | AC7；FR-007、FR-011、FR-013 |
| ⑧ 迁移执行中连接断开 | 测试连接先持有咨询锁 7310042；代理 `forward`；子进程迁移阻塞在 `pg_advisory_lock` 后，代理切断全部连接；随后测试释放锁 | 恰好 1 条 `migrate_retry`，其 `err.message` 为连接断开类消息（§4.2）；随后 `migrated`、`started`、`/healthz` 200；`schema_migrations` 中 3 个文件各 1 行 | FR-001（“执行中被断开”）、FR-012 |

单元测试 `test/unit/startup-retry.test.ts`（不需要数据库；注入假 `now`、立即返回的 `sleep`、脚本化的 `migrate` 与收集日志的日志器）：

| 场景 | 断言 | 对应 |
|---|---|---|
| `retryDelayMs(1..8)` | 1000、2000、4000、8000、15000、15000、15000、15000 | FR-002、AC3 |
| `isConnectionError` | §4.2 表中每个错误码与消息为 true（含本会话实测到的 4 种 `pg` 错误形状）；`28P01`、`28000`、`3D000`、`42501`、`42P07`、`53300`、`new Error('boom')`、`undefined`、字符串为 false | 规格“领域术语”、FR-009、A-4 |
| 每次尝试立即被拒绝 | 共 12 次尝试、11 条 warn（`retry` 1…11），抛出的是最后一次的原始错误，抛出时假时钟为 120,000 | FR-003、AC4 |
| 每次尝试耗时 5 秒后超时 | 尝试开始时刻 0、6、13、22、35、55、75、95、115 秒；抛出时刻 120 秒（在 [105, 125] 秒内） | FR-003、AC4 |
| 失败 3 次后成功 | 返回 `applied`；3 条 warn；没有 error/fatal | FR-001、FR-004、FR-005 |
| 第一次即成功 | 没有任何日志 | FR-011 |
| 第一次就是不可重试错误 | `migrate` 只调用 1 次，没有 warn，原错误抛出 | FR-008 |
| 先连接类错误、再迁移 SQL 错误 | 1 条 warn 后抛出 SQL 错误，不再重试 | FR-008 |

缺陷修复的“先失败再通过”针对复现测试 ①、②：§2.2 第 1 步在旧代码上运行一次（记录失败输出），第 4 步修改后运行一次（通过），两次结果都写进实现报告与结果信封总结。

### 7.2 开发者命令（Feature 目录 `runtime/deployment.json`）

| 类别 | 命令 | 全量运行一次大致用时 |
|---|---|---|
| 准备 | `npm ci --no-audit --no-fund` | 约 30 秒（无缓存） |
| `staticAnalysis` | `npm run lint` | 约 15 秒 |
| `build` | `npm run build` | 约 10 秒 |
| `developerTests` | `npm run test:unit` | 约 25 秒（新增单元测试不到 1 秒） |
| `integrationTests` | `npm run test:integration`（需要 `AIDH_DEP_POSTGRES_*` 的 dev 实例） | 约 4.5 分钟（现状约 1.5 分钟；新增文件约 2.5～3 分钟，主要是 ③ 必须真实等满约 2 分钟的总时限） |
| `functionalTests` | `npm ci --no-audit --no-fund && npx playwright test -c e2e/playwright.config.ts`（对着 `AIDH_SERVICE_DEONGAME_URL`，全部现有端到端用例） | 约 10 分钟 |

## 8. 依赖与部署

- **依赖声明**（`docs/dependencies.json`）：不改。仍只有 `postgres` 一项（推荐 `container`，`postgres:17`；dev、test 均为真实实例；接入字段、探测脚本 `scripts/probe/postgres.sh`、`sharing`、应用机密 `TEST_HOOKS_KEY` 都不变）。新增的集成测试只用到已声明的能力：连 dev 实例、在库中建删临时模式（`purpose` 已写明“集成测试在同一库中临时建独立模式、测完删除”）。测试内的 TCP 代理监听在本机 `127.0.0.1`，向外只连已声明的 `ADDRESS`，不引入新的外部服务。
- **部署声明**（`docs/deployment.json`）：不改。服务、端口 8080、健康检查 `/healthz`、`testIdentities`（空）都不变；Q3 已定不调整平台部署时等待数据库的做法。
- **错误日志规则**：不改（Q3）。按应用的实际写法：新增的 `migrate_retry` 为 `level=warn`，不在 `app-error-log` 的取值（error、fatal）中，重试期间不产生问题报告——这正是 AC2/FR-005 要的效果；最终失败仍是 `level=fatal`、`msg=数据库迁移失败`，照旧被 `app-error-log` 识别为 high。迁移阶段新出现的 `正在退出` 为 info，不涉及规则。
- **运行时依赖与镜像**：不加依赖（`node:timers/promises` 为 Node 内置），不改 `Dockerfile`、`package.json`、`package-lock.json`。
- **迁移与回退**：没有新迁移。回退到旧版本只是失去启动重试，不影响数据。

## 9. 安全与隐私（宪章“安全与隐私”，AC8、FR-016）

- warn 与 fatal 都经现有日志器：`err` 只输出 `name`、`message`、`stack`，字段名含 `pass`/`secret` 等的一律丢弃（现状第 11 节）。重试代码不把配置对象、连接参数或口令放进任何日志字段。
- 可能出现在 `err.message` 中的只有 `pg`/Node 的连接错误文本（最多含“主机:端口”，例如 `connect ECONNREFUSED 10.0.0.5:5432`，现状的 fatal 已经如此），不含口令；这与 Q1“不在 fatal 中增加目标主机名:端口”不冲突——没有新增字段，fatal 内容与现状相同。
- 证据：集成测试 ②（真实口令）、③⑥（哨兵口令）断言子进程全部输出不含口令值；断言失败时不打印口令。
- 凭据仍只从注入的环境变量读取；测试只把它原样传给子进程，不写文件、不打印。

## 10. 风险、待验证假设与自定事项

### 10.1 风险

| # | 风险 | 影响 | 处理 |
|---|---|---|---|
| R1 | 重试期间（最长约 125 秒）服务不监听，平台健康检查看不到服务（意图假设 4、FR-014）。如果部署或存活检查的等待时间短于这段时间，平台可能先判定部署失败或重启容器。 | 在那样的环境里，修复只能消化比检查等待更短的数据库抖动。 | 符合已确认的意图（Q3：不改平台侧做法）。重启后服务会重新开始一轮重试，不会比现状更差。不改部署声明。 |
| R2 | `ENOTFOUND` 按“主机名暂时解析不到”重试：地址配错（主机名永久不存在）时，服务要约 2 分钟后才写 fatal 退出，原来是立即退出。 | 配置错误被发现得晚约 2 分钟。 | 规格把“主机名暂时解析不到”列为连接类，而 DNS 不区分“暂时”与“永久”（集群中依赖服务刚创建时同样返回不存在）；按规格重试。最终仍是 fatal `migrate_failed` 高级告警。列为自定事项 S2。 |
| R3 | 不带错误码的连接错误按 `pg` 8.23.1 的消息全文判定；升级 `pg` 后消息若变化，这些情形会退化为“不重试、立即失败”（即现状行为）。 | 只在升级驱动时出现。 | 版本已锁定；单元测试钉住这些消息；集成测试 ①（超时）、⑧（执行中断开）用真实驱动产生的错误，升级后会立即暴露。 |
| R4 | 集成测试用时增加约 2.5～3 分钟（③ 必须真实等满总时限）。 | 开发者命令变慢。 | ①～⑦ 并行执行，总时长由 ③ 决定。③ 是 AC4 唯一的进程级证据（“总时限到期前不退出、不监听”只能在真实时间下观察），保留。 |
| R5 | ③ 的时间断言在负载高的机器上可能抖动。 | 偶发失败。 | 断言只用规格给的边界加余量（105～130 秒、`ts` 间隔容差 50 毫秒、10 或 11 条 warn），不断言精确时刻；精确的时间表由单元测试（假时钟）证明。 |
| R6 | ⑧ 持有咨询锁 7310042 几秒，这把锁对整个 dev 库生效：同一时刻连 dev 库做迁移的其他进程（如另一个人同时跑集成测试）会等这几秒。 | 其他测试稍慢，不会出错。 | ⑧ 串行执行、持锁时间不超过 5 秒、`finally` 中释放并关闭连接。 |
| R7 | 迁移需要的咨询锁被别的会话长期持有时，启动会一直等（现状行为，`pg_advisory_lock` 不设超时）。 | 与本次无关，不变。 | 不在范围内，不改。 |

### 10.2 待验证假设

| # | 假设 | 依据 | 依赖它的决定 | 验证失败时的后备 |
|---|---|---|---|---|
| H1 | 子进程设置 `PGOPTIONS=-c search_path=<临时模式>` 后，服务的连接池在该模式中迁移与查询。 | `pg@8.23.1` 源码：`options` 未传时读 `process.env.PGOPTIONS`（`connection-parameters.js:9-23,83`），`createPool` 在没有 `schema` 时传 `undefined`（`src/db/pool.ts:19`）。本会话没有可用的 PostgreSQL，未实测。 | K7、集成测试的隔离 | ①②④⑦ 改为在 dev 库的 public 模式中运行（迁移幂等，已执行过的迁移被跳过，`applied` 断言改为“是数组”）；⑤⑧ 改为进程内调用 `migrateWithRetry(createPool(cfg.db, { schema }))`（⑤ 的退出码与 fatal 由 ⑥ 的同一代码路径证明）。在实现报告中写明。 |
| H2 | 真实 PostgreSQL 的“正在启动”（`57P03`）等拒绝也不会触发连接池 `error` 事件。 | 本会话用 `pg@8.23.1` 实测拒绝连接、连接超时、启动包后断开、主机名解析不到四种情形，均未触发；`57P03` 发生在取连接阶段，走同一条 `connect` 回调路径。 | FR-005 不需要改 `pool.ts` | 若实现中观察到重试期间出现 `db_pool_error`，在 `main.ts` 中把连接池的 error 监听推迟到开始监听之后（迁移阶段改写 warn），属于不改变产品行为的技术做法，写入实现报告。 |
| H3 | `beforeAll` 中的 `npm run build` 在 120 秒内完成。 | 现状构建约 10 秒。 | 集成测试总是测当前源码 | 改为在测试开始前检查 `dist/main.js` 存在，构建交给命令顺序（`build` 类别先于 `integrationTests`）。 |

### 10.3 规格问题（供技术负责人判断是否退回规格）

没有阻塞问题。说明一处取舍：FR-015 只写了“重试期间”收到信号的行为；本计划让整个迁移阶段（含第一次尝试）都按同一方式处理（K5、S3），因为第一次尝试本身也可能卡在 5 秒的连接超时上，区别对待没有意义。

### 10.4 实现中自定、规格未写明的事项（实现报告“实现中自定的事项”中需要再列出）

| # | 事项 | 理由 |
|---|---|---|
| S1 | warn 的消息为 `数据库暂时无法连接，第 N 次重试`，`event=migrate_retry`，附 `retry`、`delayMs`、`err` | FR-004 要“写明第几次重试以及失败原因”；字段便于测试与运维按值判断 |
| S2 | 连接类错误的具体清单（§4.2），包括 `ENOTFOUND` 重试、SQLSTATE `08` 类整类重试、`53300`（连接数已满）不重试 | 规格“领域术语”与 A-4；`53300` 不在规格列举中，按 A-4 不重试 |
| S3 | 迁移阶段（含第一次尝试）收到 SIGTERM/SIGINT 都写 info `正在退出` 并以 0 退出；原来这一阶段收到信号时进程被直接终止、不写日志 | FR-015、A-3；见 10.3 |
| S4 | 判断是否放弃用“失败时刻 + 下一次等待 > 开始时刻 + 120 秒” | FR-003 原文 |

## 11. 拆分建议

不拆分。改动是 1 个新模块、`main.ts` 十几行与 3 个测试文件，一次实现可以完成。

## 12. 需要决定的事项

没有阻塞实现的事项。批准时请技术负责人留意 §10.1 R1（重试期间平台健康检查看不到服务）与 R2（地址配错时晚约 2 分钟失败）；如无意见，按本计划执行。
