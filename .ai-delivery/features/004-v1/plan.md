# 修复 IR-363：启动时数据库暂时不可达导致服务退出 编码计划

> 依据：已确认意图第 1 版、规格 `spec.md`（Q1 = 120 秒，Q2～Q5 本次不纳入）、系统现状 `.ai-delivery/system-current.md`（下称“现状”）与当前代码（`src/main.ts`、`src/db/migrate.ts`、`src/db/pool.ts` 自提交 6c6a90a 以来没有变化，已用 `git diff 6c6a90a HEAD -- src test e2e package.json` 核对为空）。
> 本计划只写本次改什么；项目已有约定（JSON 行日志、`it_` 临时模式的集成测试、Vitest/Playwright、依赖经 `AIDH_DEP_POSTGRES_*` 注入）沿用，不重写。

## 1. 改动概览

| 顺序 | 文件 | 改动 | 指回 |
|---|---|---|---|
| 1 | `test/integration/startup-helpers.ts`（新增） | 集成测试辅助：取空闲端口、TCP 转发代理（可延后开放、可按内容掐断）、以子进程启动已构建的服务并收集 JSON 日志、建删临时模式 | AC1～AC3、AC5～AC7、FR-009 |
| 2 | `test/integration/startup-db-retry.test.ts`（新增） | 以子进程运行 `node dist/main.js`、连真实 PostgreSQL 的启动测试；第一条是 IR-363 复现测试，**先写、先在未修改的代码上运行确认失败** | AC1、AC2、AC3、AC5、AC6、AC7、FR-006、FR-009 |
| 3 | `test/unit/startup-retry.test.ts`（新增） | 重试调度与错误分类的单元测试（假时钟、假迁移函数），先写、先失败 | AC2、AC3、AC4、AC5、AC6、FR-001～FR-006 |
| 4 | `src/db/startup.ts`（新增） | `migrateOnStartup()`：总时限 120 秒、递增间隔的重试循环；`isConnectionError()`：连接类错误判定 | FR-001～FR-006、FR-011 |
| 5 | `src/db/migrate.ts`（小改） | 迁移期间给取出的连接挂一个 `error` 监听，避免连接中断变成未捕获异常；`ROLLBACK` 失败不掩盖原始错误 | FR-009（见风险 R1，已实验证实） |
| 6 | `src/main.ts`（小改） | 第 19 行 `migrate(pool)` 改为 `migrateOnStartup(pool)`；fatal 日志与退出码不变 | FR-005、FR-007、FR-008 |
| 7 | `test/integration/startup-migrate-error.test.ts`（新增） | 真实 PostgreSQL 上迁移 SQL 出错立即失败、不重试、不再次执行 | AC4、FR-006 |
| 8 | `e2e/startup.spec.ts`（新增） | 部署后的端到端检查：`/healthz` 200、迁移建出的表可用 | AC5（部署环境） |
| 9 | `.ai-delivery/features/004-v1/runtime/deployment.json`（新增） | 本交付的开发者命令 | 可测性 |

不改：`src/db/pool.ts`（连接超时 5 秒、最多 10 连接、空闲 30 秒不变，Q3）、`src/config.ts`、`src/log.ts`、迁移 SQL 文件、咨询锁与 `schema_migrations` 写法、SIGTERM/SIGINT 处理、`docs/api.md`、`docs/dependencies.json`、`docs/deployment.json`（理由见第 6 节）、`Dockerfile`、`package.json`。不修改或删除任何已有测试文件。

建议的提交顺序（按验收标准逐条提交）：① 测试辅助 + IR-363 复现测试（记录在旧代码上的失败输出）→ ② 单元测试 → ③ `startup.ts` + `migrate.ts` + `main.ts`（AC1/AC2/AC5/AC6/AC7 通过）→ ④ AC3、FR-009、非连接类错误的子进程用例 → ⑤ AC4 集成测试 → ⑥ 端到端用例与开发者命令。

## 2. 行为设计

### 2.1 启动流程（`src/main.ts`）

启动顺序不变：读配置 → `createPool(cfg.db)` → **`migrateOnStartup(pool)`** → `createApp` → 监听。只替换第 19 行的调用：

```ts
const applied = await migrateOnStartup(pool);           // 原为 migrate(pool)
log.info('数据库迁移完成', { event: 'migrated', applied }); // 不变
// catch 分支不变：log.fatal('数据库迁移失败', { event: 'migrate_failed', err }); process.exit(1);
```

- 最终失败（总时限用尽或非连接类错误）时 `migrateOnStartup` 抛出**最后一次的原始错误**，由 main.ts 原有的 catch 写 fatal 并 `exit(1)`：消息、`event`、字段与现状一致（FR-005，Q2 不加字段）。
- 重试等待期间尚未监听（FR-010）；信号处理仍在监听之后注册，等待期间收到 SIGTERM/SIGINT 按 Node 默认行为结束进程，与现状在迁移阶段收到信号时一致（规格 A-4）。等待用普通 `setTimeout`，不 `unref`，不改变信号的默认处理。

### 2.2 重试循环（`src/db/startup.ts`，新增）

```ts
export const STARTUP_RETRY_TOTAL_MS = 120_000;                       // FR-002，人的答案 Q1
export const STARTUP_RETRY_INTERVALS_MS = [1_000, 2_000, 4_000, 8_000, 15_000]; // 之后一直 15 秒

export interface StartupRetryOptions {          // 只有测试会传入，正式进程全部用默认值
  dir?: string;                                 // 传给 migrate()，缺省为构建产物中的 migrations
  totalMs?: number;
  intervalsMs?: number[];
  now?: () => number;                           // 缺省 Date.now
  sleep?: (ms: number) => Promise<void>;        // 缺省 setTimeout
  migrateFn?: (pool: pg.Pool, dir?: string) => Promise<string[]>; // 缺省 migrate
  logger?: Logger;                              // 缺省 log
}
export async function migrateOnStartup(pool: pg.Pool, opts?: StartupRetryOptions): Promise<string[]>;
export function isConnectionError(err: unknown): boolean;
```

算法（时刻都取自 `now()`，`t0` 为第一次尝试开始的时刻，`deadline = t0 + totalMs`）：

1. 第 n 次尝试开始时记下 `start_n`，调用 `migrateFn(pool, dir)`；成功即返回 `applied`。
2. 失败且 `!isConnectionError(err)` → 立即 `throw err`（FR-006；即使之前已重试过也不再继续，规格行为模型 US-003）。
3. 失败且为连接类错误：若 `now() >= deadline` → `throw err`（最终失败，FR-002/FR-005）。
4. 否则计算下一次开始时刻：`planned_n = max(intervals[min(n-1, len-1)], start_n - start_{n-1})`（第 1 次没有上一间隔），`next = min(start_n + planned_n, deadline)`；`delay = max(0, next - now())`。
5. 写 warn（见 2.3），`await sleep(delay)`，回到 1。

为什么按“尝试开始时刻”排间隔：单次尝试的耗时不一样（连接被拒绝几乎立即失败，连接超时要 5 秒），只按失败后等待固定时长时，相邻尝试的间隔可能变短，违反 AC2。按开始时刻排，并取“不小于上一个实际间隔”，可以保证实际间隔 `max(耗时, planned)` 逐次不减少；起始 1 秒、到 15 秒封顶，满足“至少有一次比前一次更长”（FR-003，A-2 允许实现自定）。15 秒的上限让 120 秒内大约有 12 次尝试，数据库恢复后最多约 15 秒内被发现。

时限推算（AC3/FR-005，退出时刻在启动后 120～130 秒之间）：
- 不早于 120 秒：只有在某次失败后 `now() >= deadline` 时才放弃；`t0` 晚于进程启动，所以放弃时刻不早于启动后 120 秒。
- 不晚于 130 秒：最后一次尝试最晚在 `deadline` 时开始（第 4 步截到 `deadline`），连接类失败最长耗时为 5 秒的连接超时（pool.ts 不改），因此放弃时刻 ≤ 启动后约 125 秒，再加 fatal 与 `exit` 的耗时，留有约 5 秒余量。
- 截到 `deadline` 的最后一个间隔可能比前一个短：它只出现在 AC3（一直不可达）的路径上，AC2 判定的是 AC1（恢复）的路径，不冲突。在 AC1 的路径上，只要数据库在 `deadline` 前恢复，间隔都不会被截短。

### 2.3 warn 日志（新增，FR-004、FR-011）

每次因连接类错误失败、且之后还会重试时写一条：

```json
{"ts":"…","level":"warn","msg":"数据库暂时连不上，第 3 次重试将在 4000 毫秒后进行","event":"migrate_retry","retry":3,"delayMs":4000,"elapsedMs":3012,"reason":{"code":"ECONNREFUSED","message":"connect ECONNREFUSED 10.0.0.5:5432"}}
```

| 字段 | 含义 |
|---|---|
| `msg` | 中文，含“第 N 次重试” |
| `event` | `migrate_retry`（规格 A-5 允许实现自定） |
| `retry` | 即将进行的是第几次重试（1 起，连续递增） |
| `delayMs` | 距下一次尝试的等待毫秒数 |
| `elapsedMs` | 距第一次尝试开始的毫秒数 |
| `reason.code` / `reason.message` | 错误码（Node 的 `code` 或 PostgreSQL SQLSTATE，可缺省）与错误消息 |

- 级别 `warn` 不匹配现有错误日志规则 `app-error-log`（只认 `error`/`fatal`），重试中的抖动不会触发告警，只有最终失败的 fatal 触发（与 Q4“本次不纳入”一致，规则不改）。
- 不含口令：只记 `code` 与 `message`，不记连接配置对象；`pg` 的连接类错误消息只含主机与端口（实验见第 8 节），不含口令。字段名 `reason` 不在 `log.ts` 的过滤名单里，也不需要在。最终 fatal 的 `err` 沿用现状（Error 只记 name/message/stack）。
- 不记录迁移文件内容或客户数据（宪章“安全与隐私”）。

### 2.4 连接类错误判定（`isConnectionError`，规格“领域术语”、A-1）

判为连接类错误（会重试）的情形，任一成立即可（对 `AggregateError` 逐个检查其 `errors`）：

| 依据 | 取值 | 对应规格中的情形 |
|---|---|---|
| Node 系统错误 `code` | `ECONNREFUSED`、`ECONNRESET`、`ETIMEDOUT`、`EHOSTUNREACH`、`ENETUNREACH`、`EHOSTDOWN`、`ENETDOWN`、`EPIPE`、`ECONNABORTED` | 连接被拒绝 / 网络暂时不通 / 连接中断 |
| Node 系统错误 `code` | `ENOTFOUND`、`EAI_AGAIN` | 主机名暂时无法解析（集群中数据库服务尚未创建时 DNS 返回 NXDOMAIN，即 `ENOTFOUND`） |
| `pg`/`pg-pool` 无 `code` 的错误消息 | 以 `Connection terminated` 开头（含 “due to connection timeout”“unexpectedly”）；`timeout exceeded when trying to connect`；`Client has encountered a connection error and is not queryable` | 连接超时 / 迁移中连接被中断 |
| PostgreSQL SQLSTATE | `08` 类（connection exception）；`57P01` admin_shutdown、`57P02` crash_shutdown、`57P03` cannot_connect_now（“the database system is starting up”） | 数据库正在启动或重启时拒绝连接 / 连接被服务端中断 |

其余一律为非连接类错误、立即失败：认证失败（`28P01`、`28000`）、库不存在（`3D000`）、权限不足（`42501`）、SQL 执行错误（`42xxx` 等）、TLS 握手错误、以及判定不了的错误（保持现状的“立即失败”，偏保守）。

`57P03` 不在规格的列举里逐字出现，但它就是“数据库容器未就绪/正在重启时不接受连接”（需求原文“直接原因”所描述的情形）由服务端给出的回应，归入“连接被拒绝”；不归入会让重试在数据库重启这一最常见的情形下失效。这一点写在“实现中自定的事项”里，评审可以否决。

### 2.5 迁移执行器的小改（`src/db/migrate.ts`，FR-009）

迁移内容、咨询锁 7310042、`schema_migrations` 的建表与写法、每个文件一个事务、按文件名顺序执行都不变。只改两处：

1. `pool.connect()` 取到连接后挂 `client.on('error', onClientError)`（只用于吞掉事件，错误本身仍经正在执行的 `query()` 的拒绝传出），在 `finally` 中 `release()` 之前移除。原因：`pg-pool` 在取出连接时会摘掉它自己的 `error` 监听，此时连接断开，`pg` 的 Client 会发出没人监听的 `error` 事件，变成未捕获异常，进程经 `main.ts` 的 `uncaughtException` 写 fatal“未捕获的异常”退出——不会走到重试（第 8 节实验 E1 已证实）。
2. 事务失败分支里的 `await client.query('ROLLBACK')` 改为 `await client.query('ROLLBACK').catch(() => undefined)` 后再 `throw e`：连接已断时 `ROLLBACK` 本身也会失败，现状会抛出 ROLLBACK 的错误、掩盖原始错误。连接正常时（SQL 执行出错）ROLLBACK 照常成功，行为不变；连接断开时服务端会自行回滚未提交的事务，该文件的改动整体不生效（FR-009）。

断开的连接在 `release()` 时由 `pg-pool` 按 `!client._queryable` 移出连接池（`pg-pool/index.js` `_release`），下一次重试会取新连接；不需要额外处理。重试时 `migrate()` 重新读取 `schema_migrations`，已记入的文件跳过，被中断的文件重做（现状 `src/db/migrate.ts:18-21`）。

## 3. 接口契约与数据模型

- **HTTP 接口**：不新增、不改。`GET /healthz` 语义不变：200 `{"status":"ok"}` / 503 `{"status":"unavailable"}`（现状 5.3 节，`docs/api.md` 不改）。重试期间服务尚未监听，连接 `PORT` 被拒绝（FR-010）。
- **服务之间**：只有一个服务，没有服务间接口。
- **数据模型**：不变。表、迁移文件、`schema_migrations(version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ)` 与咨询锁不变。
- **日志契约**（运维观察点，本次唯一新增的对外可见内容）：

| 情形 | 级别 | `msg` | `event` | 其他字段 |
|---|---|---|---|---|
| 每次连接类失败、之后还会重试 | `warn` | `数据库暂时连不上，第 N 次重试将在 D 毫秒后进行` | `migrate_retry`（新增） | `retry`、`delayMs`、`elapsedMs`、`reason{code?,message}` |
| 迁移完成 | `info` | `数据库迁移完成` | `migrated` | `applied`（不变） |
| 最终失败（总时限用尽或非连接类错误） | `fatal` | `数据库迁移失败` | `migrate_failed` | `err`（不变） |
| 开始监听 | `info` | `服务已启动` | `started` | `port`、`testHooks`（不变） |

## 4. 可测性约定

沿用现状第 10 节的测试分层与约定；本次补充如下。

- **接口契约位置**：HTTP 契约仍在 `docs/api.md`（本次不改）；日志契约见本计划第 3 节，实现后由第 12 步写入系统现状。
- **关键控件的无障碍角色与可见名称**：本次无界面，不涉及。
- **造数与清理**：
  - 集成测试只用真实 PostgreSQL（dev 实例，经 `AIDH_DEP_POSTGRES_*`），每个用例建临时模式 `it_<随机>`、测完 `DROP SCHEMA … CASCADE`，沿用 `docs/dependencies.json` `sharing` 中写明的范围。
  - 子进程方式启动的服务通过环境变量 `PGOPTIONS='-c search_path=it_<随机>'` 把迁移限定在临时模式里：`createPool` 不传 `schema` 时 `options` 为 `undefined`，`pg` 会读取 `PGOPTIONS`（`pg/lib/connection-parameters.js` `val('options', …)`）。这是 `pg` 驱动的标准环境变量，不是为测试新增的产品能力；正式环境不设它，行为不变。
  - “数据库暂时不可达”的状态由测试代码自备：在本机空闲端口上起一个 TCP 转发代理，把服务的 `AIDH_DEP_POSTGRES_ADDRESS` 指向这个端口；代理开放之前端口上没有监听（连接被拒绝），开放之后原样转发到真实 PostgreSQL。“迁移中途连接中断”同样由代理按内容掐断。不需要只在测试环境开放的造数入口，不新增任何端点。
- **测试身份**：不需要。端到端用例只用公开接口、不登录成功、不造数据；`docs/deployment.json` 的 `testIdentities` 保持 `[]`。
- **公开观察点**：产品有意改变行为的状态是“启动期重试中 / 已完成 / 最终失败”，从服务标准输出的 JSON 日志读取，取值见第 3 节表格（`event` 为 `migrate_retry` / `migrated` / `migrate_failed`），另有进程退出码（最终失败为 1）与 `/healthz`（重试期间连接被拒绝，完成后 200）。
- **端到端用例怎么运行**：`npx playwright test -c e2e/playwright.config.ts e2e/startup.spec.ts`，访问地址取 `AIDH_SERVICE_DEONGAME_URL`（沿用 `e2e/playwright.config.ts`）。“数据库在启动时暂时不可达”这一情形无法在已部署的测试环境中由测试代码制造（测试代码不能控制依赖实例的可用性），因此 AC1～AC4、AC6、AC7 的证据来自集成测试中的真实 PostgreSQL + 真实服务进程（`node dist/main.js`），端到端只证明 AC5 在部署环境中成立。见风险 R4。

## 5. 测试设计（怎么证明做对）

### 5.1 IR-363 复现测试（AC7，先写、先失败）

`test/integration/startup-db-retry.test.ts` 中的第一条用例：`复现 IR-363：启动时数据库不可达、若干秒后恢复，服务完成迁移并提供 /healthz`。

- 准备：`beforeAll` 执行一次 `npm run build`（保证子进程跑的是当前源码；把旧代码检出后运行同一测试即得到“修改前”的结果），建临时模式。
- 步骤：取两个空闲端口 `dbPort`、`appPort`；`dbPort` 上暂不监听；以子进程启动 `node dist/main.js`，环境只传 `PATH`、`AIDH_DEP_POSTGRES_*`（`ADDRESS` 改为 `127.0.0.1:<dbPort>`）、`PORT=<appPort>`、`PGOPTIONS`、`LOG_LEVEL=info`；10 秒后在 `dbPort` 上开放转发代理。
- 断言（上限 60 秒）：子进程没有退出；出现 `event=migrated` 与 `event=started`；`GET http://127.0.0.1:<appPort>/healthz` 为 200 `{"status":"ok"}`；没有 `msg=数据库迁移失败` 的行；临时模式中 `schema_migrations` 恰有 `001_init.sql`、`002_poker_hand_settlements.sql`、`003_xiangqi_game_settlements.sql` 各一行。
- 同一用例顺带断言 AC2 与 AC6：
  - `migrate_retry` 至少 3 条，`retry` 依次为 1、2、3…；按日志 `ts` 计算相邻 warn 的时间差（连接被拒绝时单次尝试耗时约为 0，相邻 warn 的时间差就是相邻尝试的间隔），后一个不小于前一个减 100 毫秒的计时容差，且至少有一个比前一个大 500 毫秒以上。按 2.2 节的间隔，10 秒不可达时尝试在约 0、1、3、7、15 秒开始，共 4 条 warn。
  - 全部输出行都不包含 `AIDH_DEP_POSTGRES_PASSWORD` 的值（只断言布尔结果，失败信息里不打印口令）。
- 收尾：给子进程发 SIGTERM（5 秒后 SIGKILL），关代理，删模式。
- 修改前的预期失败：服务第一次连接即被拒绝，写 fatal `数据库迁移失败` 并以退出码 1 退出；断言“子进程没有退出 / 出现 migrated”失败，失败信息中带上子进程的退出码与最后几行日志（不含口令）。编码会话把这次失败输出与修改后通过的输出都写进结果信封总结与 `reports/implementation.md`（技能 tdd）。

### 5.2 其余子进程用例（同一文件）

| 用例 | 做法 | 断言 | 指回 |
|---|---|---|---|
| 数据库一开始就可用 | 代理一开始就开放 | `migrated`、`started`、`/healthz` 200；`migrate_retry` 0 条；无口令 | AC5、AC6 |
| 迁移中途连接中断 | 代理一开始就开放，但对第一个连接在“客户端发来的字节流中第 2 次出现 `INSERT INTO schema_migrations`”时（即 001 已提交、002 的 SQL 已执行未提交）同时销毁两端套接字；之后的连接正常转发 | 子进程不退出、没有 `uncaught_exception`；至少 1 条 `migrate_retry`；最终 `migrated`、`/healthz` 200；`schema_migrations` 三个文件各一行；002 建的表存在且只建了一次（`CREATE TABLE` 无 `IF NOT EXISTS` 时重做会报错，能走到 `migrated` 即证明被中断的事务已回滚） | FR-009、R1 |
| 总时限内一直不可达 | `dbPort` 始终不监听；测试单独超时 150 秒 | 子进程以退出码 1 退出；退出时刻距启动 ≥ 120 000 毫秒且 ≤ 130 000 毫秒；恰 1 条 `level=fatal`、`msg=数据库迁移失败`、`event=migrate_failed`；没有 `started`；期间每秒尝试连接 `appPort` 均被拒绝；无口令 | AC3、AC6、FR-010 |
| 非连接类错误（认证失败） | 代理开放，`AIDH_DEP_POSTGRES_PASSWORD` 换成测试随机生成的错误口令 | 10 秒内以退出码 1 退出；1 条 fatal `数据库迁移失败`；`migrate_retry` 0 条；日志不含真实口令与这个错误口令 | FR-006、AC6 |

转发代理只看明文协议内容，`AIDH_DEP_POSTGRES_SSLMODE=require` 时无法按内容掐断，“迁移中途连接中断”用例此时以 `it.skipIf` 跳过并在跳过原因中写明；dev 实例为容器、`SSLMODE=disable`（现状 5.2 节），正常情况下会运行。其余用例与 TLS 无关（代理只转发字节）。

### 5.3 迁移 SQL 出错（AC4，`test/integration/startup-migrate-error.test.ts`）

真实 PostgreSQL、临时模式、进程内调用 `migrateOnStartup(pool, { dir, logger, migrateFn })`：`dir` 为仓库外临时目录（`os.tmpdir()`，测完删除），内含 `001_ok.sql`（建一张表）与 `002_bad.sql`（查询不存在的表）；`migrateFn` 包一层计数后调用真实 `migrate`；`logger` 收集日志行。

断言：`migrateOnStartup` 以 SQLSTATE `42P01` 的错误被拒绝；`migrateFn` 只被调用 1 次（没有再次执行迁移）；`warn` 行 0 条；`schema_migrations` 只有 `001_ok.sql`；`002_bad.sql` 的改动不存在。main.ts 对该错误写 fatal 并退出 1 的路径与上表“认证失败”用例相同（同一个 catch 分支），由那条子进程用例证明。

### 5.4 单元测试（`test/unit/startup-retry.test.ts`，不需要数据库）

用假 `now`/`sleep`（`sleep` 只推进假时钟）与假 `migrateFn`：

1. 第一次就成功：返回 `applied`，0 条 warn（AC5）。
2. 连续被拒绝后成功：warn 条数 = 失败次数，`retry` 连续，`delayMs` 依次 1000、2000、4000、8000、15000、15000（FR-003/FR-004）。
3. 耗时不一的失败（交替模拟 5 秒超时与立即被拒绝）：相邻尝试开始时刻的间隔逐次不减少，且至少一次严格增大（AC2）。
4. 一直被拒绝：在 `now - t0 >= 120000` 后的那次失败抛出最后一次的原始错误；最后一次尝试开始于 `t0 + 120000`；每次尝试都是 5 秒超时时，放弃时刻 ≤ `t0 + 125000`（AC3）。
5. 第一次就是 SQL 错误（`code: '42P01'`）：立即抛出，`migrateFn` 调用 1 次，0 条 warn（AC4）。
6. 先被拒绝 2 次，再遇认证失败 `28P01`：第 3 次后立即抛出，不再重试（规格行为模型 US-003）。
7. `isConnectionError` 表驱动：2.4 节每个取值为 true；`28P01`、`28000`、`3D000`、`42501`、`42P01`、普通 `Error('x')` 为 false；`AggregateError([ECONNREFUSED…])` 为 true。
8. warn 行内容：`reason.message` 中带 `password` 字样的连接错误也不会带出连接配置（以假口令串断言日志行不含它）（AC6）。

### 5.5 验收标准与证据对照

| 验收标准 | 证据（测试） |
|---|---|
| AC1 | 5.1 复现测试（真实 PostgreSQL + 真实服务进程） |
| AC2 | 5.1 中的 warn 间隔断言；5.4 第 2、3 条 |
| AC3 | 5.2“总时限内一直不可达”；5.4 第 4 条 |
| AC4 | 5.3；5.4 第 5 条 |
| AC5 | 5.2“一开始就可用”；5.4 第 1 条；部署后 `e2e/startup.spec.ts` 与平台健康检查 |
| AC6 | 5.1、5.2 各用例的口令断言；5.4 第 8 条 |
| AC7 | 5.1 在旧代码上失败、在新代码上通过的两次运行记录 |
| FR-009 | 5.2“迁移中途连接中断” |

### 5.6 端到端用例（`e2e/startup.spec.ts`）

两条，不需要测试身份，不留数据：
1. `GET /healthz` → 200，响应体 `{"status":"ok"}`。
2. `POST /api/auth/login`（`Content-Type: application/json`）用随机生成、不存在的用户名 → 401，`error.code` 为 `INVALID_CREDENTIALS`：说明 `users` 表已由启动时的迁移建好（表不存在时为 500）。错误体字段按 `docs/api.md` 的通用错误格式断言。

已部署的测试环境中数据库在服务启动时是可用的，所以这只证明 AC5 的部署环境部分；见 4 节最后一条与风险 R4。

## 6. 依赖与部署声明

- **依赖声明 `docs/dependencies.json`：不改。** 唯一外部依赖仍是 `postgres`（推荐 `container`，`postgres:17`，dev/test 都用真实实例），探测脚本仍为 `scripts/probe/postgres.sh`。本次没有新增外部服务；新的集成测试仍只在所配库中建删 `it_` 开头的临时模式，在已声明的 `sharing` 范围内；子进程服务与转发代理都只连接同一个 dev 实例。没有新增应用机密。
- **部署声明 `docs/deployment.json`：不改。** 服务、端口 8080、`healthPath: /healthz`、`exposed` 不变；`testIdentities` 仍为 `[]`（端到端用例不需要测试身份）。
- **错误日志规则 `operations.errorLogRules`：不改。** 新增的 `migrate_retry` 是 `warn` 级，按设计不应告警；最终失败仍写 `level=fatal`、`msg=数据库迁移失败`，现有 `app-error-log`（`level` 为 `error`/`fatal`）照常识别。迁移中途连接中断不再变成 `uncaught_exception` 的 fatal（R1 修复后），这是修复本身带来的变化，不需要改规则。
- **部署行为的影响**：数据库在部署时暂时不可达，服务最多约 125 秒内不监听；平台的健康检查在这段时间看到“未就绪”。平台对服务就绪的等待时长不在仓库里、本会话无法查到；若短于数据库实际恢复所需时间，部署仍会被判失败，但这与修复前相比不会更糟（修复前进程立即退出）。见风险 R3。
- **持续集成、部署脚本与基础设施定义**：不改（本项目没有 IaC，`.github/**` 属于平台路径）。

## 7. 开发者命令（`.ai-delivery/features/004-v1/runtime/deployment.json`）

| 类别 | 命令 | 全量运行一次的大致用时 |
|---|---|---|
| `developerSetupCommands` | `npm ci --no-audit --no-fund` | 约 30 秒 |
| `staticAnalysis` | `npm run lint` | 约 10 秒 |
| `build` | `npm run build` | 约 10 秒 |
| `developerTests` | `npm run test:unit` | 约 30 秒（新增单元测试用假时钟，几乎不增加） |
| `integrationTests` | `npm run test:integration` | 约 5～6 分钟；本次新增约 3.5 分钟，主要是 AC3 用例必须真实等满 120 秒，另有复现用例约 15 秒、其余子进程用例各约 5～15 秒、构建一次约 10 秒 |
| `functionalTests` | `npm ci --no-audit --no-fund && npx playwright test -c e2e/playwright.config.ts e2e/startup.spec.ts` | 约 1 分钟（主要是安装依赖） |

用时为估计值：本会话没有注入数据库，没能实际运行现有集成测试计时，实现会话在报告中写实测值。

- `functionalTests` 只列本次新增的端到端用例；项目已有的端到端用例由平台的冒烟集（`.ai-delivery/smoke/`）照常覆盖，本次不改它们。
- 集成测试依赖构建产物 `dist/`：类别顺序中 `build` 在 `integrationTests` 之前，且 `startup-db-retry.test.ts` 在 `beforeAll` 中自己再构建一次，单独运行 `npm run test:integration` 也不会测到过期的产物。
- Vitest 的单测/钩子超时仍为 30 秒（`vitest.config.ts` 不改），子进程用例在 `it(…, timeout)` 中单独给出：AC3 150 秒，其余 60 秒；`beforeAll` 的构建给 120 秒。
- 只运行复现测试：`npx vitest run test/integration/startup-db-retry.test.ts -t "复现 IR-363"`。

## 8. 已做的实验（一次性脚本在仓库外 `/tmp/exp`，会话结束前已删除）

本会话没有注入 `AIDH_DEP_POSTGRES_*`，无法连真实数据库；以下实验用锁定版本 `pg` 8.23.1（`npm ci` 到仓库外目录）对本机端口进行：

- **E1 迁移中途连接中断的表现**：本机假服务端完成握手后，收到查询即断开连接。结果：从连接池取出的连接上的查询被拒绝之前，进程先收到未捕获异常 `Connection terminated unexpectedly`。结论：不加 2.5 节第 1 处修改，FR-009 的“中断后重试”会变成进程崩溃，必须修改 `migrate.ts`。
- **E2 连接类错误的实际形态**：连接被拒绝 → `code=ECONNREFUSED`，消息 `connect ECONNREFUSED 127.0.0.1:<端口>`；主机名无法解析 → `code=ENOTFOUND`，消息 `getaddrinfo ENOTFOUND <主机名>`；连接超时 → 无 `code`，消息 `Connection terminated due to connection timeout`（与 IR-363 的日志一致）。三者的消息都只含主机与端口，不含口令。这些形态决定了 2.4 节的判定表。
- **阅读源码确认**：`pg` 在 `options` 未给出时读取 `PGOPTIONS`（`pg/lib/connection-parameters.js` 第 9-22、83 行），据此用于子进程测试的模式隔离；`pg-pool` 在 `release()` 时移除不可查询的连接（`pg-pool/index.js` `_release`）。

**待验证假设**：
- H1：dev 实例拒绝错误口令（`pg_hba` 为口令认证，官方 `postgres:17` 镜像默认如此）。若不成立，5.2“认证失败”用例改为把 `AIDH_DEP_POSTGRES_DATABASE` 换成不存在的库名（`3D000`，同属非连接类错误）。
- H2：数据库重启时返回 `57P03`。未在本会话验证；不论是否出现，2.4 节都已覆盖“连接被拒绝/中断”的网络层形态，判定表多一项不会误伤非连接类错误。

## 9. 风险

| 编号 | 风险 | 证据 | 应对 |
|---|---|---|---|
| R1 | 迁移中途连接中断会成为未捕获异常，进程直接崩溃，不走重试（现状同样存在，只是以前的结果都是“退出”，看不出区别） | 实验 E1；`pg-pool/index.js` `_acquireClient` 在取出连接时移除自己的 `error` 监听 | 2.5 节第 1 处修改；5.2“迁移中途连接中断”用例覆盖 |
| R2 | 判定过宽会把真正的配置问题（认证失败、库不存在）也重试 120 秒，推迟发现；过窄会漏掉某种连接类失败 | 规格“领域术语”与 A-1 | 2.4 节白名单方式：只有列出的才重试，其余立即失败；5.4 第 7 条表驱动测试固定判定 |
| R3 | 平台部署时对服务就绪的等待时长未知；数据库若超过该时长才恢复，部署仍会被判失败 | 本会话无法查到平台的就绪等待设置 | 不影响本次正确性（不比修复前更糟）；是否在平台侧等待数据库健康属于 Q4，已定本次不纳入 |
| R4 | 宪章“测试与质量”要求外部集成有针对真实服务的端到端测试；“启动时数据库暂时不可达”无法在已部署的测试环境中由测试代码制造 | `runtime/candidate.md`：端到端命令只对已部署的测试环境执行，不能控制依赖实例 | AC1～AC4、AC6、AC7 的证据来自真实 PostgreSQL + 真实服务进程（`node dist/main.js`）的集成测试，不使用 Mock；端到端只证明 AC5。由验收（G4）时的人判断这些证据是否足够 |
| R5 | 集成测试用时增加约 3.5 分钟（AC3 必须等满 120 秒） | 规格 FR-002、AC3 的数值边界 | 不为测试缩短正式时限（缩短会改变被测行为）；时限的逻辑另由 5.4 第 4 条用假时钟覆盖 |
| R6 | 子进程测试需要两个空闲端口：取端口与使用之间可能被占用 | 常见竞态 | 取端口用 `listen(0)` 后关闭；代理开放失败时换端口重试不适用（服务已指向该端口），用例失败时信息写明原因；集成测试本就不并行（`--no-file-parallelism`） |
| R7 | 等待期间 `/healthz` 不可访问，若有外部监控按“连不上”告警，可能在数据库抖动期间看到服务未就绪 | 规格 FR-010、A-4 | 这是已批准的行为，不处理 |

规格本身没有发现与意图矛盾、缺少必须规则或做不到的问题。唯一的补充解释是把 `57P03` 归入“连接被拒绝”（2.4 节），在“实现中自定的事项”中记录。

## 10. 实现中自定的事项（技术做法，不改变已确认的产品行为）

- 重试间隔 1、2、4、8、15 秒，之后一直 15 秒，按尝试开始时刻排（规格 A-2）。
- warn 日志的 `msg`、`event=migrate_retry` 与字段（规格 A-5）。
- `57P01`/`57P02`/`57P03` 与 SQLSTATE `08` 类归为连接类错误；判定不了的错误按非连接类处理。
- 子进程测试用 `PGOPTIONS` 隔离模式，用本机 TCP 代理制造“暂时不可达”与“中途中断”。

## 11. 拆分建议

不需要拆分：生产代码改动约 100 行（新增 `startup.ts`、`migrate.ts` 两处、`main.ts` 一行），一次交付可以完成。

## 12. 需要决定的事项

无。总时限（Q1 = 120 秒）与可选加强（Q2～Q5 不纳入）已由人回答；其余都是不改变产品行为的技术做法，已在第 10 节记录。
