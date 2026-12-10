# 系统现状：DeonGame 对战游戏大厅

> 本文只记录仓库代码中已有的事实，每条注明出处（`路径:行号`）。最初按交付 001-v1 发布后的代码新建；此前按交付分支 `aidh/run/NR-DLV-20261202-0D0964F7002B-0025-0`（交付 002-v1 发布后的样子）更新；本次按交付分支 `aidh/run/NR-DLV-20261210-70422B953C13-0022-0`（交付 004-v1 发布后的样子）更新。
> 交付 001-v1 在首版基础上做了三项修订：德扑电脑玩家补位、德扑每手结算只记一次、象棋房间页提示横幅不遮挡标题；相关事实在下文中以“（001-v1 修订）”标出。
> 交付 002-v1 做了两项修订：大厅新增象棋积分排行榜；联机象棋积分结算改为按对局去重、写库失败后持续重试（修复积分漏算与重复计入）；相关事实在下文中以“（002-v1 修订）”标出。
> 交付 004-v1 修复问题报告 IR-363：服务启动时数据库暂时不可达（连接类错误）不再立即退出，改为在 120 秒总时限内按递增间隔重试连接与迁移；另让端到端配置在没有本地依赖的全新检出上自备依赖；相关事实在下文中以“（004-v1 修订）”标出。

## 1. 系统概述

- 系统是一个可联机的对战游戏大厅，提供注册、登录、大厅、开房间、加入房间，首批两款游戏：只支持盲棋（揭棋）模式的中国象棋、筹码可为负的德州扑克；大厅另有象棋积分排行榜（002-v1 修订）。出处：`package.json:5`、`src/app.ts:78-79,87`。
- 部署形态为单个 Node.js 进程，同时提供页面（静态文件）、HTTP JSON 接口与长轮询的房间状态；房间、对局与牌局状态只在进程内存中，账号、会话、德扑每手结算记录与联机象棋每局结算记录（002-v1 修订）存 PostgreSQL；只能运行 1 个实例。出处：`docs/deployment.json:6`、`docs/dependencies.json:7`、`src/rooms/registry.ts:20-28`。
- 进程启动顺序：读取环境变量配置 → 建连接池 → 执行数据库迁移 → 创建应用并在 `0.0.0.0:<PORT>` 监听；迁移完成前不监听端口。配置缺失写 fatal 日志后立即退出；迁移因连接类错误失败时在 120 秒总时限内按递增间隔重试，每次失败写 warn（`event=migrate_retry`），总时限用尽仍失败或遇非连接类错误（认证失败、库不存在、迁移 SQL 出错等）才写 fatal“数据库迁移失败”（`event=migrate_failed`）并以退出码 1 退出（004-v1 修订，见 6.1 节）；收到 SIGTERM/SIGINT 时关闭服务与连接池，最多等 5 秒；关闭服务时先对仍未计入的联机象棋对局写 error 日志（002-v1 修订，见 8.3 节）。出处：`src/main.ts:9-41`、`src/db/startup.ts:7-10,73-106`、`src/rooms/registry.ts:81-82`。

## 2. 技术栈与版本

| 项 | 现状 | 出处 |
|---|---|---|
| 运行时 | Node.js ≥ 22；镜像 `node:22-bookworm-slim` | `package.json:7-9`、`Dockerfile:1,10` |
| 语言 | TypeScript（`target es2023`、`module nodenext`、`strict`），ES Module（`"type": "module"`） | `tsconfig.json:3-17`、`package.json:6` |
| HTTP | Node 内置 `node:http`，自写路由（无 Web 框架） | `src/http/server.ts:1`、`src/http/router.ts:36-60` |
| 数据库驱动 | `pg` ^8.23.1（锁定 8.23.1），唯一运行时依赖 | `package.json:18-20`、`package-lock.json` |
| 开发依赖 | `typescript` ^7.0.2（锁定 7.0.2）、`vitest` ^5.1.2（锁定 5.1.2）、`@playwright/test` 1.65.1、`@types/node` ^22.20.7、`@types/pg` ^8.23.1 | `package.json:21-27`、`package-lock.json` |
| 前端 | 无构建步骤的原生 HTML/CSS/JS（ES5 风格 `var`、IIFE 全局对象 `DG`），位于 `web/` | `web/app.js:1-4`、`Dockerfile:16` |
| 数据库 | PostgreSQL（推荐容器 `postgres:17`；客户自备需 13 及以上） | `docs/dependencies.json:9-10,24` |
| 密码哈希 | `node:crypto` scrypt（N=16384、r=8、p=1、64 字节） | `src/auth/passwords.ts:1-18` |
| 随机数 | `node:crypto` 的 `randomInt`（洗牌、布子、房间号）与 `randomUUID`（德扑 handId、象棋 gameId（002-v1 修订）） | `src/poker/cards.ts:20-28`、`src/xiangqi/setup.ts:5-21`、`src/rooms/registry.ts:115-121`、`src/poker/table.ts:331`、`src/xiangqi/game.ts:2,167` |

## 3. 目录与模块

| 路径 | 职责 | 出处 |
|---|---|---|
| `src/main.ts` | 进程入口：配置、迁移（经启动期重试 `migrateOnStartup`，004-v1 修订）、监听、优雅退出；未捕获异常退出前记录未计入的象棋对局（002-v1 修订） | `src/main.ts:1-56` |
| `src/app.ts` | 组装应用：计时参数、在线判定、长轮询、认证、房间注册表、路由注册、静态页面、健康检查 | `src/app.ts:62-119` |
| `src/config.ts` | 从环境变量读取数据库与测试口令配置 | `src/config.ts:19-54` |
| `src/clock.ts` | 可替换时钟（系统时钟 / 测试用 `FakeClock`），服务端计时全部经由它 | `src/clock.ts:1-75` |
| `src/log.ts` | JSON 行日志，过滤敏感字段名 | `src/log.ts:1-58` |
| `src/presence.ts` | 在线判定：有挂起长轮询或 8 秒内有已登录请求即在线 | `src/presence.ts:3-34`、`src/app.ts:73` |
| `src/http/` | 服务器、路由、错误、安全（Cookie、JSON/Origin 校验、请求体上限）、静态页面 | `src/http/*.ts` |
| `src/auth/` | 注册、登录、退出、`/api/me`；密码哈希；会话解析；输入校验 | `src/auth/*.ts` |
| `src/db/` | 连接池、迁移执行器、启动期迁移重试与连接类错误判定（`startup.ts`，004-v1 修订）、SQL 迁移、用户与会话数据访问、积分/筹码结算、象棋积分排行榜查询（`leaderboard.ts`，002-v1 修订） | `src/db/*.ts`、`src/db/startup.ts:1-106`、`src/db/migrations/*.sql` |
| `src/rooms/` | 房间注册表（一人一房、列表、房主移交、空房关闭、掉线巡检）、长轮询、房间接口、公共类型 | `src/rooms/*.ts` |
| `src/xiangqi/` | 象棋盲棋：布子、走法与将军判定、和棋判定、电脑对手、着法文字、房间控制器、接口、联机对局积分结算的登记与持续重试（`settlement.ts`，002-v1 修订） | `src/xiangqi/*.ts` |
| `src/leaderboard/`（002-v1 修订） | 象棋积分排行榜接口 | `src/leaderboard/routes.ts:1-16` |
| `src/poker/` | 德州扑克：牌与洗牌、牌型评估、一手牌状态机、牌桌控制器、电脑玩家决策、结算重试、接口 | `src/poker/*.ts` |
| `src/testhooks/` | 只在测试环境开放的造数入口 | `src/testhooks/routes.ts:1-124` |
| `web/` | 页面：登录、注册、大厅、象棋房间、德扑牌桌，以及公共脚本 `app.js` 与样式 | `web/*` |
| `test/unit/`、`test/integration/` | Vitest 单元测试与集成测试 | `package.json:14-15` |
| `e2e/` | Playwright 端到端测试；`e2e/support/bootstrap.ts` 在没有本地依赖时先安装依赖再改由本地 Playwright 执行（004-v1 修订） | `package.json:16`、`e2e/playwright.config.ts:1-5`、`e2e/support/bootstrap.ts:1-60` |
| `scripts/` | Web 脚本语法检查、构建时复制迁移、PostgreSQL 依赖探测脚本 | `scripts/check-web.mjs`、`scripts/copy-migrations.mjs`、`scripts/probe/postgres.sh` |
| `docs/` | 接口契约 `api.md`、依赖声明 `dependencies.json`、部署声明 `deployment.json` | `docs/*` |

## 4. 命令

| 用途 | 命令 | 说明 | 出处 |
|---|---|---|---|
| 安装 | `npm ci --no-audit --no-fund` | 开发者环境准备 | `.ai-delivery/features/001-v1/runtime/deployment.json:2-4`、`.ai-delivery/features/002-v1/runtime/deployment.json:2-4`、`Dockerfile:4` |
| 静态检查 | `npm run lint` | `tsc -p tsconfig.json --noEmit` 加 `node scripts/check-web.mjs`（对 `web/*.js` 逐个 `node --check`） | `package.json:11`、`scripts/check-web.mjs:1-6` |
| 构建 | `npm run build` | `tsc -p tsconfig.build.json`（只编译 `src` 到 `dist`）后把 `src/db/migrations` 复制到 `dist/db/migrations` | `package.json:12`、`tsconfig.build.json:1-5`、`scripts/copy-migrations.mjs:1-4` |
| 启动 | `npm start` | `node dist/main.js` | `package.json:13` |
| 单元测试 | `npm run test:unit` | `vitest run test/unit` | `package.json:14` |
| 集成测试 | `npm run test:integration` | `vitest run test/integration --no-file-parallelism`；需要真实 PostgreSQL（读取同样的 `AIDH_DEP_POSTGRES_*`），每个用例在库中建临时模式 `it_<随机>`、测完删除。启动期用例（004-v1 修订）先执行 `npm run build`，再以子进程运行 `node dist/main.js`（经本机 TCP 转发代理连库，用 `PGOPTIONS` 把迁移限定在临时模式），其中“一直不可达”用例要等满 120 秒总时限 | `package.json:15`、`test/integration/helpers.ts:19-45`、`test/integration/startup-db-retry.test.ts:25-28,137`、`test/integration/startup-helpers.ts:164-171` |
| 端到端测试 | `npm run test:e2e` | Playwright，访问 `AIDH_SERVICE_DEONGAME_URL`（缺省 `http://localhost:8080`），4 个 worker、不重试、单用例 120 秒。（004-v1 修订）加载配置时若本地没有 `@playwright/test`（全新检出未装依赖，如直接 `npx playwright test -c e2e/playwright.config.ts …`），先执行 `npm ci --no-audit --no-fund`（同一检出并发执行时用目录锁 `.e2e-install.lock/` 串行化，锁超过 10 分钟视为过期），再以本地 Playwright CLI 用相同参数重新执行并以其退出码结束；依赖已在时不做任何事 | `package.json:16`、`e2e/playwright.config.ts:1-27`、`e2e/support/bootstrap.ts:15-60`、`.gitignore:6` |
| 镜像 | `Dockerfile` 两阶段构建；运行阶段 `NODE_ENV=production PORT=8080`、用户 10001、暴露 8080、`CMD node dist/main.js` | — | `Dockerfile:1-19` |
| Vitest 超时 | 单测与钩子 30 秒 | — | `vitest.config.ts:3-7` |

## 5. 配置、依赖与机密

### 5.1 环境变量

| 变量 | 必填 | 含义 | 出处 |
|---|---|---|---|
| `AIDH_DEP_POSTGRES_ADDRESS` | 是 | `主机名:端口`，无端口时用 5432 | `src/config.ts:29,42-47` |
| `AIDH_DEP_POSTGRES_DATABASE` | 是 | 库名 | `src/config.ts:30` |
| `AIDH_DEP_POSTGRES_USER` | 是 | 用户名 | `src/config.ts:31` |
| `AIDH_DEP_POSTGRES_PASSWORD` | 是 | 口令（机密） | `src/config.ts:32` |
| `AIDH_DEP_POSTGRES_AUTH_MODE` | 否 | 只支持 `credential`（缺省），其他值启动失败 | `src/config.ts:34-37` |
| `AIDH_DEP_POSTGRES_SSLMODE` | 否 | `disable`（缺省）或 `require`；`require` 时加密但不校验证书 | `src/config.ts:38-41`、`src/db/pool.ts:14-15` |
| `PORT` | 否 | 监听端口，缺省 8080 | `src/config.ts:48` |
| `AIDH_SECRET_TEST_HOOKS_KEY` | 否 | 设置后才开放 `/api/test/*` 造数入口 | `src/config.ts:52`、`src/testhooks/routes.ts:12-20` |
| `LOG_LEVEL` | 否 | 日志最低级别，缺省 `info` | `src/log.ts:46` |

- 连接池：最多 10 个连接，连接超时 5 秒，空闲 30 秒回收；可选 `search_path`（仅集成测试用临时模式）。出处：`src/db/pool.ts:7-23`。
- 启动期迁移重试参数（004-v1 修订，代码常量，无环境变量可调）：总时限 120 秒（从第一次尝试算起）；相邻两次尝试开始时刻的间隔依次为 1、2、4、8、15 秒，之后一直 15 秒，且不小于上一个实际间隔，最后一次尝试截到总时限处开始；每次尝试仍受 5 秒连接超时约束。出处：`src/db/startup.ts:7-10,81-94`。
- 计时参数默认值（只有测试代码会传入其他值）：象棋每步 60 秒、德扑每次行动 30 秒、两手间隔 5 秒、象棋电脑走子延时 0.8 秒、德扑电脑玩家行动延时 1～3 秒、不在对局中的掉线成员 60 秒后移出、长轮询最长挂起 25 秒、在线判定窗口 8 秒。出处：`src/app.ts:31-42,64-74`、`src/rooms/types.ts:48-58`。

### 5.2 外部依赖声明

- 唯一外部依赖为 PostgreSQL（依赖名 `postgres`），dev 与 test 均使用真实实例；推荐以 `postgres:17` 容器运行（库与用户均为 `deongame`，口令由平台生成，数据卷 2 GiB）；接入字段 `ADDRESS`、`DATABASE`、`USER`、`PASSWORD`（机密）、`SSLMODE`。出处：`docs/dependencies.json:4-47`。
- 复用其他实例时，应用只在所配库的 public 模式建表（`users`、`sessions`、`poker_hand_settlements`、`xiangqi_game_settlements`（002-v1 修订）、`schema_migrations`），集成测试只建删 `it_` 开头的临时模式。出处：`docs/dependencies.json:44-46`。
- 依赖探测脚本 `scripts/probe/postgres.sh` 只用 bash 与 python3 按 PostgreSQL 协议 v3 连接认证（SCRAM-SHA-256 / MD5 / 明文），检查 public 模式建表权限，结果写入 `$AIDH_PROBE_RESULT`，不输出机密。出处：`scripts/probe/postgres.sh:1-144`。
- 机密 `TEST_HOOKS_KEY` 只用于 test 环境、非必需。出处：`docs/dependencies.json:49-56`。

### 5.3 部署声明

- 服务 `deongame`：用仓库根 `Dockerfile` 构建，端口 8080，健康检查 `/healthz`，对外暴露；没有测试身份。出处：`docs/deployment.json:3-16`。
- 错误日志规则：结构化字段 `level` 为 `error`/`fatal`（消息字段 `msg`），以及文本 `FATAL ERROR: ...`。出处：`docs/deployment.json:17-36`。
- 健康检查 `/healthz` 执行 `SELECT 1`（2 秒超时），成功 200 `{"status":"ok"}`，否则 503 `{"status":"unavailable"}`。出处：`src/http/server.ts:45-49`、`src/db/pool.ts:25-39`。

## 6. 数据模型

### 6.1 数据库表（迁移按文件名顺序执行，记录在 `schema_migrations`，以咨询锁 7310042 防止并发）

出处：`src/db/migrate.ts:7-45`。

- 每个迁移文件在自己的事务中执行，出错时 `ROLLBACK` 后抛出原始错误；（004-v1 修订）`ROLLBACK` 本身失败（连接已断）时被忽略，不掩盖原始错误；迁移期间对所取连接挂一个空的 `error` 监听，连接中途断开不会变成未捕获异常，错误仍经正在执行的查询抛出。出处：`src/db/migrate.ts:11-15,27-42`。
- 启动期重试（004-v1 修订）：`migrateOnStartup` 整体重跑 `migrate()`，已记入 `schema_migrations` 的文件跳过，因此中途断开后从未记入的文件继续。只有连接类错误才重试，判定为：Node 错误码 `ECONNREFUSED`、`ECONNRESET`、`ETIMEDOUT`、`EHOSTUNREACH`、`ENETUNREACH`、`EHOSTDOWN`、`ENETDOWN`、`EPIPE`、`ECONNABORTED`、`ENOTFOUND`、`EAI_AGAIN`；SQLSTATE `08xxx` 类与 `57P01`/`57P02`/`57P03`；`pg` 消息以 “Connection terminated”“timeout exceeded when trying to connect”“Client has encountered a connection error and is not queryable” 开头；`AggregateError` 中任一项属于以上。其余错误（含判定不了的）立即抛出；总时限用尽时抛出最后一次的原始错误，由 `main.ts` 写 fatal 退出。出处：`src/db/startup.ts:23-55,84-90`、`src/main.ts:18-24`。

| 表 | 字段 | 约束与含义 | 出处 |
|---|---|---|---|
| `users` | `id` BIGSERIAL PK、`username` TEXT UNIQUE、`password_hash` TEXT、`xiangqi_score` INTEGER 默认 1000 且 `>= 0`、`poker_chips` BIGINT 默认 0（可为负）、`created_at` | 账号、象棋积分、德扑账户筹码（累计盈亏） | `src/db/migrations/001_init.sql:1-8` |
| `sessions` | `token_hash` BYTEA PK、`user_id` → users（级联删除）、`created_at`、`expires_at`；索引 `sessions_user_id` | 登录会话，只存令牌 SHA-256 | `src/db/migrations/001_init.sql:9-15` |
| `poker_hand_settlements`（001-v1 修订） | `hand_id` UUID、`user_id` → users（级联删除）、`room_id` TEXT、`hand_no` INTEGER、`delta`、`chips_before`、`chips_after` BIGINT、`settled_at`；PK `(hand_id, user_id)` | 德扑每手每名真人的结算记录，主键保证同一手只计入一次 | `src/db/migrations/002_poker_hand_settlements.sql:1-12` |
| `xiangqi_game_settlements`（002-v1 修订） | `game_id` UUID、`user_id` → users（级联删除）、`room_id` TEXT、`game_no` INTEGER、`delta` INTEGER、`score_before` INTEGER、`score_after` INTEGER（`>= 0`）、`settled_at`；PK `(game_id, user_id)` | 联机象棋每局每名对局者的结算记录，主键保证同一局只计入一次；和棋与人机对局不写 | `src/db/migrations/003_xiangqi_game_settlements.sql:1-12`、`src/db/users.ts:82-113` |
| `schema_migrations` | `version` TEXT PK、`applied_at` | 已执行的迁移文件名 | `src/db/migrate.ts:19-21` |

- 索引（002-v1 修订）：`users_xiangqi_score ON users (xiangqi_score DESC)`，供排行榜查询。出处：`src/db/migrations/003_xiangqi_game_settlements.sql:13-14`。

### 6.2 内存状态（不持久化，进程重启即丢失）

- 房间注册表：房间表、用户→房间映射（一人一房）、用户信息缓存（用户名、积分、筹码）、各房间成员在线状态、掉线开始时间。出处：`src/rooms/registry.ts:20-28`。
- 房间号为 1000～9999 的随机 4 位数，全部占用时返回 503 `TOO_MANY_ROOMS`。出处：`src/rooms/registry.ts:115-121`。
- 象棋对局状态：本局对局标识 `gameId`（每局开始时生成的 UUID，002-v1 修订）、90 格棋盘（下标 = 行×9+列，ICCS 坐标 a～i / 0～9，红方底线为 0）、轮走方、步数、双方所属、被吃子、着法记录、本步截止时间、求和、结果、和棋跟踪。出处：`src/xiangqi/types.ts:1-46`、`src/xiangqi/game.ts:35-51,164-185`。
- 象棋结算登记（002-v1 修订）：注册表持有一个 `XiangqiSettler`，内存中记着“已分出胜负、尚未确认计入”的联机对局（按 `gameId`，含结算输入与已尝试次数），确认计入后删除；另记测试环境注入的结算故障（按房间号，`outage`/`ackLoss`），新建房间时清除该房间号的残留项。出处：`src/xiangqi/settlement.ts:22-35`、`src/rooms/registry.ts:29-30,40,138-139`。
- 每枚棋子含 `side`、真实种类 `type`、`hidden`、开局位置种类 `posType`（暗子按它走）。出处：`src/xiangqi/types.ts:5-13`。
- 德扑牌桌状态：9 个座位（真人或电脑玩家，含桌上筹码）、当前一手、手号、庄位、下一手开始时间、行动截止时间、本手 `handId` 与结算状态、个人提示。电脑玩家只存在于牌桌内存中，没有账户（001-v1 修订）。出处：`src/poker/table.ts:20-65`。

## 7. 接口

接口契约全文在 `docs/api.md`（含请求/响应结构、错误码、造数入口与公开观察点）；下表为代码中实际注册的路由。出处：`src/app.ts:82-88` 与各 `register*Routes`。

### 7.1 通用约定

- 只有 `/api/` 下是接口，`/healthz` 是健康检查，其余路径走静态页面。出处：`src/http/server.ts:45-53`。
- `POST`/`PUT`/`DELETE`/`PATCH` 必须是 `Content-Type: application/json`（否则 415 `UNSUPPORTED_MEDIA_TYPE`），带 `Origin` 时其主机须与 `X-Forwarded-Host`（无则 `Host`）一致（否则 403 `FORBIDDEN_ORIGIN`），请求体上限 16 KB（413 `PAYLOAD_TOO_LARGE`），请求体须为 JSON 对象。出处：`src/http/server.ts:28,63-74`、`src/http/security.ts:4-5,44-62,64-93`。
- 错误响应统一为 `{ error: { code, message, reason?, fields?, details? } }`，`message` 为中文；未预期错误返回 500 `INTERNAL` 并写 error 日志。出处：`src/http/errors.ts:7-31`、`src/http/server.ts:113-121`。
- 路由默认需要登录；路径不存在或方法不匹配均返回 404 `NOT_FOUND`。出处：`src/http/router.ts:38-46`、`src/http/server.ts:59-60`。
- JSON 响应带 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`。出处：`src/http/server.ts:16-26`。

### 7.2 路由清单

| 方法与路径 | 需登录 | 作用 | 出处 |
|---|---|---|---|
| `POST /api/auth/register` | 否 | 注册即登录，201 返回 `user`，设置 Cookie | `src/auth/routes.ts:20-38` |
| `POST /api/auth/login` | 否 | 登录，返回 `user` 与 `activeRoom`，删除该账号其他会话 | `src/auth/routes.ts:40-69` |
| `POST /api/auth/logout` | 否 | 删除会话、清 Cookie，所在对局按掉线处理 | `src/auth/routes.ts:71-89` |
| `GET /api/me` | 是 | 当前用户、`activeRoom`、`serverNow` | `src/auth/routes.ts:91-94` |
| `GET /api/rooms?game=&filter=&q=&page=` | 是 | 房间列表（每页 12，按创建时间倒序；`filter` 为 all/joinable/busy；`q` 匹配房间号前缀或房主用户名） | `src/rooms/routes.ts:18-29`、`src/rooms/registry.ts:14,200-213` |
| `POST /api/rooms` | 是 | 开房间：`game` 为 xiangqi/poker；象棋须带 `mode` online/ai；房间名 ≤ 20 字，缺省为“X 的房间/牌桌”，人机对局固定“X 的人机对局” | `src/rooms/routes.ts:31-48` |
| `POST /api/rooms/{id}/join` | 是 | 加入房间（已是成员时直接返回） | `src/rooms/routes.ts:50-53`、`src/rooms/registry.ts:148-159` |
| `POST /api/rooms/{id}/leave` | 是 | 离开房间，返回离开产生的结算 | `src/rooms/routes.ts:55-58` |
| `GET /api/rooms/{id}/state?after=` | 是 | 房间快照；带 `after` 且版本未变时长轮询挂起（最长 25 秒），期间会话被替换返回 `SESSION_REPLACED` | `src/rooms/routes.ts:60-88` |
| `POST /api/rooms/{id}/xiangqi/ready` | 是 | 联机房间准备/取消准备，双方都准备则开局 | `src/xiangqi/routes.ts:16-21`、`src/xiangqi/game.ts:228-235` |
| `POST /api/rooms/{id}/xiangqi/move` | 是 | 走子 `{from, to, moveNo}`（ICCS 坐标） | `src/xiangqi/routes.ts:22-26`、`src/xiangqi/game.ts:244-259` |
| `POST /api/rooms/{id}/xiangqi/resign` | 是 | 认输 | `src/xiangqi/routes.ts:27-31` |
| `POST /api/rooms/{id}/xiangqi/draw-offer` | 是 | 求和（人机对局不可用） | `src/xiangqi/routes.ts:32-36` |
| `POST /api/rooms/{id}/xiangqi/draw-response` | 是 | 答复求和 `{accept}` | `src/xiangqi/routes.ts:37-41` |
| `POST /api/rooms/{id}/xiangqi/rematch` | 是 | 人机对局再来一局 | `src/xiangqi/routes.ts:42-46`、`src/xiangqi/game.ts:237-243` |
| `POST /api/rooms/{id}/poker/sit` | 是 | 入座 `{seat: 0…8}`，桌上筹码 1,000 | `src/poker/routes.ts:16-20`、`src/poker/table.ts:190-200` |
| `POST /api/rooms/{id}/poker/bots`（001-v1 修订） | 是 | 房主加入电脑玩家 `{seat?}`，201 返回 `seat`、`botNo`、`name` | `src/poker/routes.ts:21-25`、`src/poker/table.ts:212-230` |
| `POST /api/rooms/{id}/poker/bots/remove`（001-v1 修订） | 是 | 房主移除电脑玩家 `{seat}`，返回 `removed: now/after_hand` | `src/poker/routes.ts:26-30`、`src/poker/table.ts:232-253` |
| `POST /api/rooms/{id}/poker/action` | 是 | 行动 `{action, amount?, actionSeq}` | `src/poker/routes.ts:31-35`、`src/poker/table.ts:391-414` |
| `GET /api/leaderboard/xiangqi`（002-v1 修订） | 是 | 象棋积分排行榜：返回 `generatedAt`、`rankLimit`（100）、`entries`（名次 ≤ 100 的全部账号，每项 `rank`、`username`、`xiangqiScore`、`tied`、`isMe`）、`me`（请求者本人的 `rank`、`username`、`xiangqiScore`、`inList`）、`tailTie`（行数多于 100 时为最后一个名次与人数，否则 `null`）；查不到请求者本人时 401 `UNAUTHENTICATED` | `src/leaderboard/routes.ts:7-15`、`src/db/leaderboard.ts:24-52`、`docs/api.md:206-220` |
| `GET /healthz` | 否 | 健康检查 | `src/http/server.ts:45-49` |

### 7.3 测试环境造数入口（`/api/test/*`）

- 只有配置了 `AIDH_SECRET_TEST_HOOKS_KEY` 且请求头 `X-Test-Hooks-Key` 相同（常量时间比较）时可用，否则一律 404 `NOT_FOUND`；不需要登录。出处：`src/testhooks/routes.ts:12-32`。
- 入口：`GET /api/test/xiangqi/{roomId}/layout`、`POST /api/test/xiangqi/{roomId}/position`、`POST /api/test/rooms/{roomId}/deadline`、`POST /api/test/poker/{roomId}/next-hand`、`POST /api/test/poker/{roomId}/settlement-fault`（001-v1 修订，`ackLoss` 1～5：接下来若干次结算在提交成功后被当作失败）、`POST /api/test/xiangqi/{roomId}/settlement-fault`（002-v1 修订，请求体恰好含 `outage` 布尔值或 `ackLoss` 1～5 之一：`outage: true` 让该房间号的结算尝试在接触数据库前失败直到 `outage: false`，`ackLoss` 让接下来若干次结算在提交成功后被当作失败；响应含该房间号仍未计入的对局数 `pending`；房间已关闭但仍有未计入对局时也可调用）、`PUT /api/test/users/{username}/balances`、`DELETE /api/test/users/{username}`（只接受 `t_` 开头）。出处：`src/testhooks/routes.ts:39-123`、`src/xiangqi/settlement.ts:54-67,89-112`。

### 7.4 页面路由

| 路径 | 文件 | 需登录（未登录 302 到 `/login`） | 出处 |
|---|---|---|---|
| `/` | — | 已登录 302 到 `/lobby`，否则 `/login` | `src/http/static.ts:32-36` |
| `/login` | `web/login.html` | 否 | `src/http/static.ts:17` |
| `/register` | `web/register.html` | 否 | `src/http/static.ts:18` |
| `/lobby` | `web/lobby.html` | 是 | `src/http/static.ts:19` |
| `/lobby#leaderboard`（002-v1 修订） | `web/lobby.html`，直接打开象棋积分排行榜页签 | 是 | `src/http/static.ts:19`、`web/lobby.js:8,309` |
| `/xiangqi?room=` | `web/xiangqi.html` | 是 | `src/http/static.ts:20`、`web/app.js:150` |
| `/poker?room=` | `web/poker.html` | 是 | `src/http/static.ts:21`、`web/app.js:150` |

- 其他路径按 `web/` 下文件返回，只允许 `.html/.css/.js/.svg/.png/.ico`，防目录穿越；只接受 GET/HEAD；带 `X-Frame-Options: DENY`、`Referrer-Policy: same-origin`，HTML 不缓存。出处：`src/http/static.ts:6-13,26-78`。

## 8. 业务规则现状

### 8.1 账号与会话

- 用户名去首尾空白后按码点 3～16 个，只能是汉字、字母、数字、下划线；密码按码点 6～32 个；注册须两次密码一致；多处不合格时 `fields` 全部列出。出处：`src/auth/validation.ts:5-35`。
- 新账号象棋积分 1000、德扑账户筹码 0。出处：`src/db/migrations/001_init.sql:5-6`。
- 登录失败统一返回 401 `INVALID_CREDENTIALS`；用户名不存在时也做一次哈希校验以避免时间差泄露。出处：`src/auth/routes.ts:46-53`、`src/auth/passwords.ts:30-35`。
- 会话令牌 32 字节随机数，Cookie `dg_session`（HttpOnly、SameSite=Lax、30 天、经 HTTPS 网关时加 Secure），库中只存 SHA-256；有效期 30 天。出处：`src/db/sessions.ts:5-31`、`src/http/security.ts:4,32-42`。
- 一个账号只保留一个会话：新登录删除旧会话，旧会话之后的请求返回 401 `SESSION_REPLACED`（被替换的会话哈希在内存中最多保留 1 万条、24 小时）。出处：`src/db/sessions.ts:11-24`、`src/auth/session-context.ts:13-58`、`src/auth/routes.ts:56-59`。
- 退出登录立即视为离线，房间成员关系保留（按掉线处理）。出处：`src/auth/routes.ts:79-83`、`src/presence.ts:24-28`。
- 代码中没有登录失败次数限制或接口限流。出处：`src/auth/routes.ts:40-69`（未见相关逻辑）。

### 8.2 大厅与房间

- 一人同时只能在一个房间，否则 409 `ALREADY_IN_ROOM`（附 `roomId`、`game`）。出处：`src/rooms/registry.ts:123-130`。
- 成员离开后房间空了即关闭；房主离开时房主移交给剩余成员中最早的一位。出处：`src/rooms/registry.ts:169-185`。
- 每秒巡检一次：成员在线状态变化时推送；不在对局中（德扑为“不在座或没有进行中/即将开始的一手”）的成员掉线满 60 秒移出房间。出处：`src/rooms/registry.ts:69-79,215-239`、`src/poker/table.ts:162-165`。
- 房间列表：象棋人机对局不出现在列表中；象棋房间容量 2，德扑容量 9；德扑列表项带在座电脑玩家数 `bots`（001-v1 修订）。出处：`src/xiangqi/game.ts:85-101`、`src/poker/table.ts:112-127`、`src/rooms/types.ts:15-27`。
- 房间状态通过长轮询推送：房间版本号变化时唤醒等待者。出处：`src/rooms/longpoll.ts:9-45`、`src/rooms/registry.ts:103-108`。

### 8.3 中国象棋（只支持盲棋）

- 开局：将帅明摆原位；每方其余 15 子的种类按方用 Fisher-Yates（`crypto.randomInt`）打乱后盖在标准开局位置，每枚记住开局位置种类 `posType`。出处：`src/xiangqi/setup.ts:4-22`、`src/xiangqi/types.ts:57-66`。
- 走法：暗子按 `posType` 走（含正常限制：士在九宫内、象不过河）；明子按真实种类走；翻开后的士不受九宫限制、象不受河界限制（仍受塞象眼约束）；将帅始终在九宫内。出处：`src/xiangqi/rules.ts:1-2,8-11,42-61`。
- 走后不得让本方被将或将帅照面；违规返回 422 `ILLEGAL_MOVE`，`reason` 为 `NO_PIECE`/`NOT_YOUR_PIECE`/`HIDDEN_PATTERN`/`PIECE_PATTERN`/`OWN_PIECE`/`SELF_CHECK`，附中文原因。出处：`src/xiangqi/rules.ts:5,178-188,237-252`、`src/xiangqi/game.ts:256-257`。
- 暗子走后翻开；被吃的暗子吃掉时翻开显示。出处：`src/xiangqi/rules.ts:262-272`。
- 快照中暗子只给出 `side` 与 `hidden: true`，不含真实种类；只在轮到请求者时给出 `legalMoves`；对局对象含本局 `gameId`（002-v1 修订）。出处：`src/xiangqi/game.ts:379-445`。
- 胜负与和棋：无合法走法时被将为将死、否则困毙，均判走不了的一方负；同一局面第 3 次出现时，循环中只有一方每步都在将军则该方负（长将），否则判和；连续 120 步没有吃子也没有翻开暗子判和；双方只剩将帅判和；另有认输、离开（判负）、超时、协议和棋。出处：`src/xiangqi/rules.ts:274-278`、`src/xiangqi/draws.ts:1-67`、`src/xiangqi/game.ts:16,277-286`。
- 联机房间：两人都点准备后开局，红黑随机分配；每步限时 60 秒，超时判负；被求和方直接走子视为拒绝。出处：`src/xiangqi/game.ts:152-164,193-215,228-235,271-275`。
- 人机房间：开房即开局，玩家执红、电脑执黑；电脑回合不计时，0.8 秒后走子；不能求和、不需准备，结束后可“再来一局”。出处：`src/xiangqi/game.ts:67-72,155-158,187-196,228-243,300-301`。
- 电脑对手：只用公开信息（暗子按位置种类和未翻开子的平均子力估值），有一步杀必走，否则 α-β 剪枝加吃子延伸、迭代加深到 3 层、节点上限 20,000。出处：`src/xiangqi/ai.ts:1-60,133`。
- 积分：只有联机对局分出胜负才结算，赢家 +10、输家 −10 且不低于 0（数据库约束 `xiangqi_score >= 0`）；和棋与人机对局不变，也不写结算记录。出处：`src/db/users.ts:82-113`、`src/xiangqi/game.ts:334-377`、`src/db/migrations/001_init.sql:5`。
- 每局积分只计一次（002-v1 修订）：
  - 每局开始时生成随机 `gameId`（UUID，联机与人机都生成），同一局的所有结算尝试共用；开局与结束日志带 `gameId`。出处：`src/xiangqi/game.ts:167-185,350,362,375`。
  - 一次写库在一个事务里按 userId 升序 `FOR UPDATE` 锁住双方，对赢家、输家依次先 `INSERT ... ON CONFLICT (game_id, user_id) DO NOTHING` 写结算记录，只有新写入时才更新 `users.xiangqi_score`；已记过的返回当时记下的前后值；账号已不存在的一方跳过；返回顺序为赢家、输家。出处：`src/db/users.ts:82-113`、`src/db/migrations/003_xiangqi_game_settlements.sql:1-12`。
  - 第一次写库在结束对局的那次处理（走子、认输、求和应答、离开的请求，或超时计时器）内完成，成功时直接写入结果并推送；失败时写 error 日志 `xiangqi_settlement_failed` 并转入后台，按 200 毫秒 × 2^(k−1)（最长 5 秒，复用德扑的 `backoffMs`）持续重试、不设上限，每次失败写 warn `xiangqi_settlement_retry`，成功后写 info `xiangqi_settlement_recovered`、改写结果并推送新快照；房间关闭后重试仍继续。出处：`src/xiangqi/settlement.ts:40-87`、`src/poker/settlement.ts:10-12`、`src/xiangqi/game.ts:353-377`。
  - 结算日志字段为 `roomId`、`gameId`、`gameNo`、`winnerId`、`loserId`、`attempt`，错误只记消息文字。出处：`src/xiangqi/settlement.ts:28-29,48,76,84`。
  - 快照 `game.result.settlement`：`pending` 在已分出胜负、尚未确认计入期间一直为 `true`，计入后为 `false` 且 `applied=true`；`attempts` 为已尝试写库次数（不结算的局为 0）；计入后 `entries` 为数据库确认的前后值。出处：`src/rooms/types.ts:38-46`、`src/xiangqi/game.ts:345-372`。
  - 服务退出（`app.close()` → 注册表 `stop()`）或未捕获异常退出前，对每个仍未计入的对局写一条 error 日志 `xiangqi_settlement_lost`（上述定位字段加 `attempts`、`reason`：`shutdown`/`crash`），并停止后台重试。出处：`src/xiangqi/settlement.ts:114-127`、`src/rooms/registry.ts:81-82`、`src/main.ts:34-35,43-51`。
- 对局中离开房间按认输结算；这次离开结束对局时，留下的一方仍能看到结果与积分变化，新对手加入时再清除。出处：`src/xiangqi/game.ts:111-122`。

### 8.4 德州扑克

- 固定设置：9 座、至少 2 人开局、无限注、盲注 5/10、每次入座带入 1,000、行动限时 30 秒、两手间隔 5 秒。出处：`src/poker/table.ts:15-16`、`src/poker/hand.ts:4-5,154-162`、`src/poker/table.ts:563`、`src/app.ts:65-66`。
- 发牌：一副 52 张用 Fisher-Yates（`crypto.randomInt`）洗牌；从小盲位起每人发两张底牌；翻牌、转牌、河牌前各烧一张；两人桌庄家为小盲；每手庄位顺移到下一位有人的座位。出处：`src/poker/cards.ts:20-28`、`src/poker/hand.ts:100-130,281-300`、`src/poker/table.ts:322-329`。
- 下注：动作 fold/check/call/bet/raise/allin，`bet`/`raise` 金额为本轮下注总额，须在 `minRaiseTo`～`maxRaiseTo` 内（422 `AMOUNT_OUT_OF_RANGE`）；请求须带当前 `actionSeq`，过期返回 409 `STALE_STATE`；本轮结束时退回未被跟注的部分；只剩一人未弃牌即赢下底池；摊牌按 7 选 5 最大牌型比牌并按主池、边池分配。出处：`src/poker/hand.ts:144-235,275-291,348-396`、`src/poker/table.ts:391-414`、`src/poker/evaluator.ts:1-68`。
- 快照按请求者裁剪：只给出自己的底牌，他人底牌只在摊牌亮出后出现在 `shown`，弃牌者底牌与未发的牌不出现。出处：`src/poker/table.ts:495-577`。
- 筹码：每手盈亏 = 赢得额 − 投入额；桌上筹码为 0 的真人在下一手开始时自动再带入 1,000（账户筹码不因此变化）；每手结束后把真人本手盈亏计入账户筹码 `poker_chips`，没有下限，可一直为负。出处：`src/poker/hand.ts:394-396`、`src/poker/table.ts:312-321,416-432`、`src/db/users.ts:124-157`。
- 超时：真人 30 秒内未行动自动弃牌（`lastAction: timeout_fold`）；连续 2 手超时在该手结束后自动离桌，个人提示 `notice: auto_left`。出处：`src/poker/table.ts:353-385,441-449,571`。
- 离开座位或房间：本手中视为弃牌，已投入不退，座位立即释放。出处：`src/poker/table.ts:134-154`。
- 电脑玩家（001-v1 修订）：
  - 只有房主能加入或移除（403 `NOT_OWNER`）；真人与电脑合计最多 9 人，满座后 409 `ROOM_FULL`；可指定座位，省略时取最小空位；编号“电脑 N”按加入顺序递增、移除后不复用。出处：`src/poker/table.ts:18,25-27,207-230`。
  - 有进行中的一手时新加入的电脑从下一手参与；移除时如在本手中则打完本手后离座（`removing: true`），否则立即离座。出处：`src/poker/table.ts:224,232-253,433-440`。
  - 开新一手需在座 ≥ 2 人且至少 1 名真人在座；电脑玩家每手开始时桌上筹码重置为 1,000，没有账户，不参与账户结算。出处：`src/poker/table.ts:89-92,312-316,426-427`。
  - 轮到电脑时不设 30 秒限时，1～3 秒后行动；决策只读取自己的底牌、公共牌、底池、需跟注额与可选动作；按牌力分强/中/弱三档（翻牌前按点数、同花、对子、连张打分，翻牌后按牌型类别），强牌下注或加注到底池的 1/2～1 倍，中等牌过牌或在跟注额不超过半个底池时跟注，弱牌多数过牌或弃牌并有少量随机下注/跟注；决策出错时改为过牌或弃牌。出处：`src/poker/table.ts:255-283,360-364`、`src/poker/bot.ts:1-107`。
  - 房间里真人成员都离开后牌桌关闭，电脑玩家一并移出；关闭时如一手未结束，已离桌真人的盈亏（已投入额的负数）按同一 `handId` 立即结算。出处：`src/rooms/registry.ts:169-179`、`src/poker/table.ts:173-183`。
- 每手结算只记一次（001-v1 修订）：
  - 每手开始时生成随机 `handId`（UUID），同一手的所有写库尝试共用。出处：`src/poker/table.ts:331,455-469`。
  - 一次写库在一个事务里对每名真人（按 userId 排序、`FOR UPDATE` 锁行）先 `INSERT ... ON CONFLICT (hand_id, user_id) DO NOTHING` 写结算记录，只有新写入时才更新 `users.poker_chips`；已记过的返回当时记下的前后数值。出处：`src/db/users.ts:124-157`、`src/db/migrations/002_poker_hand_settlements.sql:1-12`。
  - 写库失败后按 200 毫秒 × 2^(k−1)（最长 5 秒）持续重试、不设上限；第一次失败写 error 日志 `settlement_failed`，之后写 warn `settlement_retry`，恢复后写 info `settlement_recovered`。出处：`src/poker/settlement.ts:1-39`。
  - 快照 `hand.result` 给出 `settlementPending`、`settlementAttempts`，`deltas[].applied` 为真后 `before/after` 为数据库确认值。出处：`src/poker/table.ts:481-492,545-551`。

### 8.5 象棋积分排行榜（002-v1 修订）

- 所有注册账号都参加排名（含仍为初始 1000 分的账号）；名次用 `RANK() OVER (ORDER BY xiangqi_score DESC)`，即“积分比他高的账号数 + 1”，同分并列、后面跳号；`tied` 表示与他同分的账号多于 1 个。出处：`src/db/leaderboard.ts:24-36,47`。
- 榜单列出名次 ≤ 100 的全部账号（与第 100 名同分的全部列出，可多于 100 行，不分页）；按名次升序，同分按 `username COLLATE "C"`（码点）、再按账号编号排列。出处：`src/db/leaderboard.ts:4,33-34,46-47`。
- 名次 ≤ 100 的行与请求者本人一行由同一条 SQL 取出；本人 `inList` = 名次 ≤ 100；行数多于 100 时 `tailTie` 给出最后一个名次与该名次人数。出处：`src/db/leaderboard.ts:25-50`。
- 榜单积分就是 `users.xiangqi_score`（与 `/api/me` 同一个数），只随联机对局结算变化；结算中的对局在计入前不影响榜单。出处：`src/db/leaderboard.ts:27-30`、`src/db/users.ts:82-113`。
- 响应不含账号编号等其他字段；需要登录，`generatedAt` 取服务端时钟。出处：`src/leaderboard/routes.ts:7-15`、`src/db/leaderboard.ts:6-18`。

## 9. 页面

- 页面为服务端直接返回的静态 HTML，脚本通过 `web/app.js` 提供的全局对象 `DG` 调用接口（`fetch`）、渲染顶栏与钱包（积分、筹码，负数显示为“−”）、长轮询房间状态、按 `serverNow` 校正倒计时；DOM 文本一律走 `textContent`。出处：`web/app.js:1-195`。
- 长轮询：首次不带 `after`，之后带上次版本号；204 立即再请求，404/403 视为已不在房间，401 停止，其他错误 1 秒后重试。出处：`web/app.js:153-186`。
- 大厅 `web/lobby.html`：选择游戏（中国象棋 · 盲棋 / 德州扑克）、房间列表（全部/可加入/对局中或已满、搜索、刷新）、开房间对话框、加入失败提示、“正在回到对局”提示。出处：`web/lobby.html:9-95`、`web/lobby.js:172,217,256`。
- 大厅象棋积分排行榜（002-v1 修订）：
  - 主区有“房间列表 / ♛ 积分排行榜”两个页签（支持左右方向键、Home/End 切换），选中德州扑克时隐藏排行榜页签并回到房间列表；左侧“我的战绩”下有“♛ 查看象棋积分排行榜 →”链接（在德扑下点击先切回象棋）；打开排行榜时网址带 `#leaderboard`，直接访问该网址打开排行榜。出处：`web/lobby.html:18,23-27,42-55`、`web/lobby.js:8,10-29,31-60,309`。
  - 每次打开或点“⟳ 刷新”时请求 `/api/leaderboard/xiangqi`：加载中显示骨架行；失败显示“排行榜加载失败，请稍后再试”与“重试”且不保留旧数据；成功后显示“更新于 时:分”、名次/玩家/象棋积分三列表格（前三名名次特殊样式、同分标“并列”、本人行高亮并标“我”），第 100 名同分多于 100 行时显示同分提示，表格下方为“我的名次”条（在榜内可“定位到我”，不在榜内显示“未进入前 100 名”）；加载成功后同时刷新顶栏与“我的战绩”。出处：`web/lobby.js:68-135`、`web/lobby.css:43-91`。
  - 页面说明文字：只算联机对局，和电脑下的不算；同分名次相同、后面跳号，同分按用户名排列；排行榜显示打开或刷新时的积分。出处：`web/lobby.html:46-54`。
- 象棋房间 `web/xiangqi.html`：标题行（房间标题、房间号、对战方式）、提示横幅、状态行、棋盘、双方信息与计时、操作、规则提示、被吃的棋子、着法记录，以及结果、认输、离开对话框。出处：`web/xiangqi.html:7-46`。
- 象棋提示横幅（001-v1 修订）：横幅 `#banner` 位于标题行下方、棋盘上方的正常版面中（不再覆盖标题与房间号），无内容时不占位；窄屏（≤ 720px）缩小字号与内边距；短暂提示（toast）在屏幕底部。出处：`web/xiangqi.html:10-18`、`web/xiangqi.css:90-102`。
- 象棋结果框积分（002-v1 修订）：结算中显示转圈与“象棋积分结算中…”及“服务暂时繁忙，这一局的积分会在恢复后自动计入（只计一次），无需任何操作。”，长轮询拿到计入后的快照时自动变为“象棋积分 前 → 后”；不再有“结算暂未完成”提示；结算中不显示规则说明提示。出处：`web/xiangqi.js:324-330`、`web/xiangqi.css:56-59`。
- 德扑牌桌 `web/poker.html`：标题行（牌桌名、房间号、在座人数与含电脑数、电脑玩家控制、离桌）、提示横幅、牌桌与中央区域、操作栏、桌上筹码与账户筹码、本手记录，以及入座确认（带入 1,000）、牌桌已满、离开、移除电脑玩家、本手结算对话框。出处：`web/poker.html:7-61`。
- 德扑电脑玩家界面（001-v1 修订）：房主可在空座位点“＋ 电脑玩家”、在标题行点“加入电脑玩家”、或在不足 2 人时点“加入电脑玩家补位”；电脑座位显示“电脑玩家”标签、行动时显示“思考中…”，房主可点“×”移除；本手有电脑玩家时结算框说明“和电脑玩家的输赢照常计入你的账户筹码”；最后一名真人离开且桌上有电脑时先确认。出处：`web/poker.js:72-146,166-167,317,323-360,431-441`。

## 10. 测试

| 层次 | 位置 | 运行方式 | 覆盖 | 出处 |
|---|---|---|---|---|
| 单元 | `test/unit/*.test.ts` | `npm run test:unit`，不需要数据库 | 日志脱敏、输入校验、象棋走法与电脑对手、德扑一手牌、电脑玩家决策、牌桌电脑玩家（假时钟）、结算重试退避、象棋结算登记与持续重试（002-v1 修订：退避间隔、无上限、故障注入、退出时 `xiangqi_settlement_lost`）；启动期迁移重试（004-v1 修订：注入时钟与 sleep，验证间隔 1/2/4/8/15 秒、间隔不减、120 秒总时限、SQL 错误与认证失败不重试、warn 日志不含口令、连接类错误判定） | `test/unit/`、`package.json:14`、`test/unit/xiangqi-settlement.test.ts:24-151`、`test/unit/startup-retry.test.ts:55-177` |
| 集成 | `test/integration/*.test.ts` | `npm run test:integration`，进程内起服务（随机端口），连真实 PostgreSQL 的临时模式 `it_*` | 账号、大厅、在线判定、象棋、德扑、德扑电脑玩家、德扑结算幂等与“提交后确认丢失”复现；象棋积分漏算复现（数据库不可用后恢复照常计入、确认丢失只计一次）、结算幂等与并发、持续重试、退出时未计入日志、象棋结算造数入口；排行榜权限、名次、上榜范围、积分来源（002-v1 修订）；启动期数据库不可达（004-v1 修订）：复现 IR-363（启动时不可达、若干秒后恢复 → 完成迁移且 `/healthz` 200）、一开始可用不写重试日志、总时限内一直不可达 120～130 秒间 fatal 退出且未监听、认证失败立即退出、迁移 SQL 出错立即失败只执行一次 | `test/integration/helpers.ts:19-45,127`、`test/integration/startup-db-retry.test.ts:68-179`、`test/integration/startup-migrate-error.test.ts:20-51`、`test/integration/poker-settlement.test.ts:21-94`、`test/integration/xiangqi-settlement.test.ts:47-270`、`test/integration/leaderboard.test.ts:26-143` |
| 端到端 | `e2e/*.spec.ts` | `npm run test:e2e`，对已部署服务（`AIDH_SERVICE_DEONGAME_URL`），用造数入口时读取 `AIDH_SECRET_TEST_HOOKS_KEY` | 账号、大厅、象棋联机/人机、横幅在 1280×720 与 390×844 下不遮挡、掉线重连、真实计时超时、德扑、德扑电脑玩家、结算确认丢失后只记一次；象棋积分排行榜（并列跳号、前 100 名与同分提示、我的名次、人机不计/联机计分）与象棋结算中→恢复后计入、确认丢失只计一次（002-v1 修订）；部署后 `/healthz` 200 且启动迁移已建表（不存在的用户登录得 401，004-v1 修订） | `e2e/`、`e2e/startup.spec.ts:1-20`、`e2e/playwright.config.ts:3-4`、`e2e/xiangqi-banner.spec.ts:50,121`、`e2e/poker-settlement.spec.ts:9`、`e2e/leaderboard.spec.ts:62-179`、`e2e/xiangqi-settlement.spec.ts:14,62,102` |

- 时间相关逻辑通过注入 `FakeClock` 在单元测试中推进。出处：`src/clock.ts:35-75`、`src/app.ts:28-41`。

## 11. 约定

- 日志：每行一个 JSON（`ts`、小写 `level`、`msg` 与附加字段，通常含 `event`）；字段名匹配 `pass|password|token|cookie|secret|authorization|key|credential` 的一律丢弃；Error 只记 `name/message/stack`；访问日志为 debug 级别，成功的 `/state` 轮询不记。出处：`src/log.ts:1-58`、`src/http/server.ts:122-126`。
- 未捕获异常写 fatal 后退出（002-v1 修订：退出前先对未计入的象棋对局写 `xiangqi_settlement_lost`），未处理的 Promise 拒绝写 error。出处：`src/main.ts:43-54`。
- 错误与提示文字为中文，由服务端 `message` 给出；错误码集中在 `ApiError`/`Errors`。出处：`src/http/errors.ts:1-31`。
- 计时一律经 `Clock` 接口，便于测试替换；所有计时参数由 `createApp` 的选项注入，正式进程使用默认值。出处：`src/clock.ts:1-8`、`src/app.ts:31-42`。
- 房间类型通过 `RoomRegistry.register(kind, factory)` 接入，房间实现实现 `GameRoom` 接口，经 `RoomHost` 访问时钟、推送、在线状态与结算（象棋结算经 `settleXiangqi(input, 回调)`，失败时返回 `null` 并在后台重试，002-v1 修订）。出处：`src/rooms/types.ts:60-99`、`src/app.ts:77-79`、`src/rooms/registry.ts:55`。
- 状态变更接口返回新的房间 `version`，页面以长轮询取得完整快照；走子与德扑行动带 `moveNo`/`actionSeq` 防止过期操作。出处：`src/xiangqi/routes.ts:15-46`、`src/poker/routes.ts:15-35`、`src/xiangqi/game.ts:252-253`、`src/poker/table.ts:398`。
- 数据库变更以 `src/db/migrations/NNN_*.sql` 追加，启动时自动执行（004-v1 修订：经 `migrateOnStartup`，连接类错误在总时限内重试）。出处：`src/db/migrate.ts:9-45`、`src/db/startup.ts:73-106`、`src/main.ts:18-24`。
- 启动日志事件（004-v1 修订）：迁移成功 info“数据库迁移完成”（`event=migrated`，带 `applied`）；每次连接类失败 warn“数据库暂时连不上，第 N 次重试将在 D 毫秒后进行”（`event=migrate_retry`，字段 `retry`、`delayMs`、`elapsedMs`、`reason{code?,message}`，`reason` 只取错误码与消息、不带连接配置）；最终失败 fatal“数据库迁移失败”（`event=migrate_failed`，带 `err`）。出处：`src/main.ts:18-24`、`src/db/startup.ts:57-64,95-101`。
- 机密只从环境变量读取，代码与日志中不出现。出处：`src/config.ts:1`、`src/log.ts:5,15-27`。
- 按局/按手结算的做法一致（002-v1 修订后）：象棋与德扑都用每局/每手随机 UUID 写结算记录表（主键 `(局/手标识, user_id)`）去重，失败后用同一 `backoffMs` 持续重试；象棋的重试在 `src/xiangqi/settlement.ts`，德扑在 `src/poker/settlement.ts`。出处：`src/db/users.ts:82-157`、`src/xiangqi/settlement.ts:6,69-87`、`src/poker/settlement.ts:1-39`。

## 12. 已观察到的事实与限制

- 房间、对局、牌局与电脑玩家状态只在内存中，服务重启后全部丢失；只能运行 1 个实例。出处：`docs/deployment.json:6`、`src/rooms/registry.ts:20-28`。
- （002-v1 修订）象棋“已分出胜负、尚未计入”的对局只登记在内存中，结算输入不另存：服务不重启时持续重试直到计入；数据库恢复前服务退出或崩溃，这一局不再计入，只留 `xiangqi_settlement_lost` error 日志；进程被强制杀死（如 SIGKILL）时来不及写该日志，只有第一次失败时的 `xiangqi_settlement_failed`（同样的定位字段）。出处：`src/xiangqi/settlement.ts:32-35,40-52,114-127`、`src/main.ts:30-51`。
- （002-v1 修订）迁移 003 只新建表与索引，不改已有积分；002-v1 上线以前漏算的对局没有记录，未补算。出处：`src/db/migrations/003_xiangqi_game_settlements.sql:1-14`。
- （002-v1 修订）排行榜接口不分页：与第 100 名同分的账号全部一次返回，页面在可滚动表格中全部渲染。出处：`src/db/leaderboard.ts:33,46-47`、`web/lobby.js:112-125`。
- （002-v1 修订）象棋结算故障注入（`faults`）存在于正式代码路径中，只能经由测试环境造数入口写入；未配置 `AIDH_SECRET_TEST_HOOKS_KEY` 时该入口 404。出处：`src/xiangqi/settlement.ts:54-67,90-101`、`src/testhooks/routes.ts:12-32,80-97`。
- （004-v1 修订）启动期重试期间服务不监听端口，`/healthz` 不可访问；数据库一直不可达时最长约 120 秒（加最后一次尝试的 5 秒连接超时）后才以退出码 1 退出。总时限与间隔是代码常量，数据库连接超时仍固定 5 秒，均不能通过环境变量调整。出处：`src/main.ts:18-27`、`src/db/startup.ts:7-10`、`src/db/pool.ts:7-23`。
- （004-v1 修订）最终失败的 fatal“数据库迁移失败”日志字段与修订前相同（只有 `event` 与 `err`），不含已重试次数、总耗时或目标地址；这些只能从此前的 `migrate_retry` warn 日志中看出。出处：`src/main.ts:21-22`、`src/db/startup.ts:95-101`。
- （004-v1 修订）运行期请求（登录、结算等）的数据库访问没有启动期这样的重试，失败表现与修订前相同。出处：`src/main.ts:25`、`src/db/startup.ts:73`（只在启动时调用）。
- 德扑结算持续重试不设上限；牌桌关闭（`dispose`）后进行中的重试仍会继续直到成功。出处：`src/poker/settlement.ts:21-39`、`src/poker/table.ts:173-183,455-493`。
- `docs/api.md` 写明牌型名含“皇家同花顺”，代码中由 `handName` 对 A 高同花顺单独返回该名称。出处：`docs/api.md:193`、`src/poker/evaluator.ts:40-44`。
- 象棋快照不含 `game: "xiangqi"` 字符串，游戏种类由 `kind` 给出，`game` 为对局对象或 `null`；德扑快照同时有 `game: "poker"` 与 `kind: "poker"`。出处：`src/xiangqi/game.ts:430-443`、`src/poker/table.ts:556-560`、`docs/api.md:271-272`。
