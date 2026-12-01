# DeonGame V1 编码计划

依据：意图第 3 版（AC1～AC14、Q1～Q5、意图假设 1～8）、规格 `spec.md`（FR-001～FR-053、AC15～AC20、LF-001～LF-011、A-01～A-10）、已批准原型第 3 轮（`prototype/`，提交 bd3065a）、项目宪章。仓库中没有已有代码，也没有 `.ai-delivery/system-current.md`，本计划从零建设；下文“现状”一律指仓库实际内容（只有 README）。

本计划写出的非生产文件（随计划一起批准）：

- `docs/dependencies.json`：依赖声明（PostgreSQL 一项，应用机密 `TEST_HOOKS_KEY` 一项）。
- `scripts/probe/postgres.sh`：PostgreSQL 探测脚本（已在本会话用临时的本地 PostgreSQL 19 实测：SCRAM 认证成功、口令错误、库不存在、地址不通、TLS `require` 五种情况结果正确）。
- `docs/deployment.json`：部署声明（1 个服务、错误日志规则）。
- `.ai-delivery/features/001-v1/runtime/deployment.json`：开发者命令。

## 1. 架构与关键决定

| # | 决定 | 理由（指回） |
|---|---|---|
| D1 | **单个服务 `deongame`**：Node.js + TypeScript，一个进程同时提供页面（静态文件）、JSON 接口和房间状态推送。 | 宪章“最简单架构”；需求只有一个产品，没有拆服务的理由。 |
| D2 | **账号与会话存 PostgreSQL**（`users`、`sessions` 两张表）；**房间、对局、牌局状态只在进程内存中**，不写库。 | FR-004/意图假设 5 要求积分、筹码、用户名持久；对局记录与回放是范围外（意图 nonGoals），不需要持久化对局。服务重启时进行中的对局丢失，见风险 K3。 |
| D3 | **服务只能运行 1 个实例**（内存状态）。 | D2 的直接结果；本次没有并发规模要求（规格“性能……当前没有获批准的额外要求”）。 |
| D4 | **状态推送用 HTTP 长轮询，不用 WebSocket**：`GET /api/rooms/{id}/state?after={version}` 在状态版本变化时立即返回，否则最多挂起 25 秒后返回原版本。 | 平台只说明网关“以 HTTP 转发到服务端口”，没有说明是否支持 WebSocket 升级，本环境无法验证；回合制游戏用长轮询即可做到“一方走子后另一方立即看到”（AC7、FR-029）。同一个接口也用于首次加载和掉线重连后取当前局面（AC14），只有一种传输方式。 |
| D5 | **在线状态（是否掉线）按请求活动判定**：玩家有挂起的长轮询，或 8 秒内发过任何已登录请求，就算在线；否则判为“掉线中”。 | FR-050 需要向对手显示“掉线中”；长轮询每 25 秒内必然重发，页面关闭后最迟约 8 秒被发现。 |
| D6 | **所有规则判定都在服务端**：走子合法性、可走位置（`legalMoves`）、下注范围（`myOptions`）由服务端算出并放进状态快照；页面只负责显示与提交。暗子真实种类、未亮出的底牌、牌堆从不离开服务端。 | FR-023、FR-043“任何途径都无法得知”；避免在页面重复实现规则。 |
| D7 | **前端用原生 HTML/CSS/JS，不引入框架、不需要构建**：以原型第 3 轮的页面、`style.css`、`auth.css` 为底稿改写，去掉原型状态面板与写死的数据，改为调用接口。 | LF-001～LF-011 以原型为准，直接沿用原型的结构与样式最能保证观感一致；最简单做法。 |
| D8 | **登录会话用 HttpOnly Cookie**（`dg_session`，随机 32 字节，库中只存 SHA-256），每个账号只保留最新一个会话：登录或注册时删除该账号的其他会话。 | A-02“以最新的登录为准，之前的登录被退出”；宪章“凭据保留在服务端”。 |
| D9 | **密码用 Node 自带的 `crypto.scrypt` 加盐哈希**（N=16384、r=8、p=1，16 字节盐，64 字节结果），比较用 `timingSafeEqual`；用户名不存在时也对一个固定的假哈希做一次计算，不让响应时间泄露用户名是否存在。 | 宪章“凭据保留在服务端、不记录 secret”；FR-003“不说明是哪一项错”。不引入额外的哈希库。 |
| D10 | **计时全部由服务端定时器执行**：每个房间持有一个“当前回合截止时间”，到点由服务端判负（象棋）或弃牌（德扑），快照中给出截止时间与服务端当前时间，页面据此倒计时。时钟通过一个可替换的 `Clock` 接口取得，单元测试用假时钟。 | AC13、FR-035、FR-047；页面关闭时也要能判超时，只能由服务端执行。 |
| D11 | **测试环境专用造数入口 `/api/test/*`**，只有注入了应用机密 `TEST_HOOKS_KEY` 时才开放，并要求请求头 `X-Test-Hooks-Key` 相同；否则一律 404。 | 可测性约定：随机局面（暗子排列、牌序）、罕见状态（积分为 0）、要等很久的状态（60 秒/30 秒超时）需要只在测试环境开放的造数入口。正式环境不提供该机密，入口不存在。 |
| D12 | 运行时依赖只有 `pg`（PostgreSQL 驱动）；HTTP 用 Node 自带 `node:http`，不引入 Web 框架。开发依赖：`typescript`、`@types/node`、`@types/pg`、`vitest`、`@playwright/test`（固定 **1.65.1**，与 Agent Pod 预装的 Chromium 1255 匹配，已实测）。版本在实现时用 `npm i` 取当时的最新版并提交 `package-lock.json`；`@playwright/test` 必须精确固定为 1.65.1。 | 最简单做法；减少依赖。 |
| D13 | 镜像基于 `node:22-bookworm-slim` 多阶段构建，运行阶段 `USER 10001`，监听 8080。代码只使用 Node 22 已有的能力（Agent Pod 实际为 Node 26，开发与测试在 26 上运行，见风险 K7）。 | 平台要求非 root 数值 UID；平台文档写明 Node 22。 |

## 2. 改哪些文件与顺序

### 2.1 目录结构（全部新建）

```
package.json  package-lock.json  tsconfig.json  tsconfig.build.json  vitest.config.ts
Dockerfile  .dockerignore  .gitignore
src/
  main.ts                 入口：读配置、连库、执行迁移、启动 HTTP、处理退出信号与未捕获异常
  config.ts               从环境变量读依赖与机密（见 §8.3），缺失时 fatal 日志后退出
  log.ts                  JSON 行日志（level、msg、event 等字段），不记录密码、令牌、Cookie、请求体
  clock.ts                Clock 接口（now、setTimeout、clearTimeout）与系统实现
  db/pool.ts              pg 连接池（按 SSLMODE 决定 TLS）；健康检查 SELECT 1
  db/migrate.ts           按序执行 src/db/migrations/*.sql，记录在 schema_migrations，用咨询锁防并发
  db/migrations/001_init.sql
  db/users.ts             用户读写、积分与筹码结算（事务）
  db/sessions.ts          会话创建、查找、删除
  http/server.ts          node:http 服务器、路由表、JSON 读写、错误包装、访问日志
  http/router.ts          极简路由（方法 + 路径模板）
  http/errors.ts          ApiError 与错误码（§4.2）
  http/security.ts        Origin 校验、Content-Type 校验、Cookie 读写、请求体大小上限（16 KB）
  http/static.ts          页面与静态资源（web/ 目录），页面路由的登录检查与跳转
  auth/validation.ts      用户名、密码、房间名校验
  auth/passwords.ts       scrypt 哈希与校验
  auth/routes.ts          /api/auth/*、/api/me
  presence.ts             在线判定（D5），掉线/重连事件
  rooms/registry.ts       房间注册表：房间号分配、成员归属（一人一房，A-01）、列表筛选分页、空房关闭与房主移交
  rooms/routes.ts         /api/rooms*（列表、创建、加入、离开、状态长轮询）
  rooms/longpoll.ts       版本号与挂起请求的唤醒
  xiangqi/types.ts        棋子、坐标（ICCS：列 a～i、行 0～9）、走子
  xiangqi/setup.ts        开局布子与按方打乱（crypto.randomInt + Fisher-Yates）
  xiangqi/rules.ts        走法生成（暗子按位置走法、明子按真实种类、士象不受九宫/河界限制）、将军、照面、合法走子、将死/困毙
  xiangqi/draws.ts        长将、重复局面、自然限着、只剩将帅（A-04 的实现口径见 §5.1）
  xiangqi/notation.ts     着法记录文字
  xiangqi/ai.ts           电脑对手（只用公开信息，§5.2）
  xiangqi/game.ts         对局控制器：准备、开局、走子、认输、求和、离开、超时、结算、再来一局、快照
  poker/cards.ts          牌、洗牌
  poker/evaluator.ts      七选五牌型评估与中文牌型名
  poker/hand.ts           一手牌的纯状态机：盲注、发牌、下注轮、最小加注、全下、边池、退还未跟注部分、摊牌分池
  poker/table.ts          牌桌控制器：座位、入座、自动开局、行动限时、连续超时离桌、自动再带入、离桌、结算、快照
  scoring.ts              象棋积分与德扑筹码结算的纯函数（±10 下限 0；每手盈亏）
  testhooks/routes.ts     /api/test/*（D11）
web/
  login.html register.html lobby.html xiangqi.html poker.html
  style.css auth.css xiangqi.css poker.css
  app.js        公共：api() 封装、错误提示、顶栏与个人信息、长轮询循环、倒计时、会话被替换的处理
  login.js register.js lobby.js xiangqi.js poker.js
test/unit/*.test.ts         单元测试（无外部依赖）
test/integration/*.test.ts  集成测试（真实 PostgreSQL dev 实例 + 进程内启动的服务 + 真实 HTTP）
test/integration/helpers.ts 每次运行建临时模式 it_<随机>、测完删除
e2e/playwright.config.ts  e2e/*.spec.ts  e2e/support/*.ts   端到端用例（对着 AIDH_SERVICE_DEONGAME_URL）
docs/api.md               接口契约（内容与本计划 §4、§7.2 一致）
```

实现时的非实质调整（文件拆分，不改变接口、数据模型与行为）：

- 应用装配 `createApp` 放在 `src/app.ts`（`http/server.ts` 只做通用的 HTTP 处理）；房间公共类型放在 `src/rooms/types.ts`；登录态解析放在 `src/auth/session-context.ts`。
- 象棋、德扑接口分别放在 `src/xiangqi/routes.ts`、`src/poker/routes.ts`。
- 没有单独的 `scoring.ts`：象棋积分结算（±10、下限 0）在 `db/users.ts` 的结算事务中，德扑每手盈亏在 `poker/hand.ts` 中计算。
- 大厅样式单独放在 `web/lobby.css`。
- `lint` 中的页面脚本语法检查与 `build` 中的迁移文件复制由 `scripts/check-web.mjs`、`scripts/copy-migrations.mjs` 完成（`node --check` 一次只接受一个文件）。

`package.json` 脚本：

| 脚本 | 命令 |
|---|---|
| `lint` | `tsc -p tsconfig.json --noEmit && node --check web/*.js` |
| `build` | `tsc -p tsconfig.build.json`（输出 `dist/`，并把 `src/db/migrations/*.sql` 复制到 `dist/db/migrations/`） |
| `start` | `node dist/main.js` |
| `test:unit` | `vitest run test/unit` |
| `test:integration` | `vitest run test/integration --no-file-parallelism` |
| `test:e2e` | `playwright test -c e2e/playwright.config.ts` |

### 2.2 实现顺序（每步先写失败的测试，再实现；每完成一组验收标准在本地提交一次）

| 步 | 内容 | 验收标准 | 主要文件 |
|---|---|---|---|
| 1 | 脚手架：package.json、tsconfig、Dockerfile、日志、配置、连接池、迁移、`/healthz`、静态文件服务 | 部署声明健康检查 | `src/main.ts` `config.ts` `log.ts` `db/*` `http/*` `Dockerfile` |
| 2 | 注册、登录、退出、`/api/me`、会话替换、页面登录跳转；登录页、注册页 | AC1、AC15、FR-001～FR-005 | `auth/*` `db/users.ts` `db/sessions.ts` `web/login.*` `web/register.*` `web/app.js` |
| 3 | 房间注册表与大厅：列表/筛选/搜索/分页、开房间、加入、离开、空房关闭、房主移交、一人一房、长轮询；大厅页 | AC2、AC18、FR-010～FR-015 | `rooms/*` `presence.ts` `web/lobby.*` |
| 4 | 象棋规则引擎（纯函数）：布子与打乱、暗子位置走法、明子走法、士象全盘、将军/照面/自杀走子、将死/困毙、和棋判定 | AC3～AC6、FR-022～FR-028、FR-030、FR-032 | `xiangqi/types.ts` `setup.ts` `rules.ts` `draws.ts` `notation.ts` |
| 5 | 联机对局控制器：准备、随机红黑、走子同步、认输、求和、离开、再来一局、积分结算、60 秒限时；象棋页 | AC7、AC9、AC13（象棋）、AC16、AC17、FR-020、FR-029～FR-035 | `xiangqi/game.ts` `scoring.ts` `db/users.ts` `web/xiangqi.*` |
| 6 | 电脑对手与人机对局 | AC8、AC9（人机不计分）、FR-021、FR-053 | `xiangqi/ai.ts` `xiangqi/game.ts` |
| 7 | 德扑牌型评估与一手牌状态机（纯函数） | AC10、FR-042、FR-043 | `poker/cards.ts` `evaluator.ts` `hand.ts` |
| 8 | 牌桌控制器：入座/带入、满 9 人、2 人开局与 5 秒间隔、30 秒限时与自动弃牌、连续 2 手超时离桌、自动再带入、离桌视为弃牌、每手结算到账户筹码；德扑页 | AC10～AC13、AC19、AC20、FR-040～FR-047 | `poker/table.ts` `scoring.ts` `web/poker.*` |
| 9 | 掉线与重连：在线判定、“掉线中”显示、超时处理、登录页“有进行中的对局”提示与直接回到对局 | AC14、FR-050～FR-053、A-02、A-08、A-10 | `presence.ts` `auth/routes.ts` `web/login.js` `web/app.js` |
| 10 | 测试环境造数入口 | 可测性约定 §7 | `testhooks/routes.ts` |
| 11 | 端到端用例与视觉核对（Playwright 在本地启动的服务上截图核对 LF-001～LF-011，桌面 1440×900 与手机 390×844 两种视口） | AC1～AC20、LF-001～LF-011 | `e2e/*` |

第 10 步的入口在第 4～8 步写集成测试时就会用到，实现时可以提前；顺序只是建议。

## 3. 数据模型（PostgreSQL，`src/db/migrations/001_init.sql`）

```sql
CREATE TABLE users (
  id             BIGSERIAL PRIMARY KEY,
  username       TEXT        NOT NULL UNIQUE,          -- 原样保存，按原样比较唯一（区分大小写）
  password_hash  TEXT        NOT NULL,                 -- 'scrypt$16384$8$1$<盐 base64>$<结果 base64>'
  xiangqi_score  INTEGER     NOT NULL DEFAULT 1000 CHECK (xiangqi_score >= 0),
  poker_chips    BIGINT      NOT NULL DEFAULT 0,       -- 可为负，没有下限
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  token_hash     BYTEA       PRIMARY KEY,              -- SHA-256(会话令牌)，库中不存令牌原文
  user_id        BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL                  -- 创建后 30 天
);
CREATE INDEX sessions_user_id ON sessions(user_id);
-- schema_migrations(version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ) 由 migrate.ts 创建
```

- 积分结算（FR-033）：同一事务内 `SELECT … FOR UPDATE` 取双方结算前积分，赢家 `+10`，输家 `GREATEST(score − 10, 0)`，返回结算前、结算后的值。和棋与人机对局不访问库。
- 筹码结算（FR-044）：每手结束时一个事务内对本手每名参与者执行 `poker_chips = poker_chips + delta`，返回前后值；`delta` 之和为 0（规格“守恒”）。
- 结算写库失败时最多重试 3 次（间隔 200 ms），仍失败写 `error` 日志，快照中 `settlement.applied=false`，页面提示“结算暂未完成”；对局状态照常结束。
- 内存中的房间成员记录缓存用户名、积分、筹码，登录与每次结算后刷新，用于房间列表的“房主积分”与房间内显示。

## 4. 接口契约

位置：本节即接口契约；实现时同时写进 `docs/api.md`（与本节一致，供第 9 步核验与以后的系统现状引用）。

### 4.1 通用约定

- 所有接口在 `/api/` 下，请求与响应都是 JSON（UTF-8）。改变状态的请求一律 `POST`/`PUT`/`DELETE`，必须带 `Content-Type: application/json`（否则 415 `UNSUPPORTED_MEDIA_TYPE`）；带 `Origin` 头时其主机必须与请求的 `Host`（经网关时为 `X-Forwarded-Host`）一致（否则 403 `FORBIDDEN_ORIGIN`）。请求体上限 16 KB。
- 登录态：Cookie `dg_session`（HttpOnly、SameSite=Lax、Path=/、Max-Age 30 天；请求经 HTTPS 网关转发时（`X-Forwarded-Proto: https`）加 Secure）。
- 时间一律为 Unix 毫秒整数；每个状态快照带 `serverNow`，页面用它校正本机时钟后倒计时。
- 错误响应：`{ "error": { "code": "<错误码>", "message": "<给玩家看的中文说明>", "reason"?: "<细分原因>", "fields"?: { "<字段>": "<字段错误码>" }, "details"?: { … } } }`。

### 4.2 错误码

| HTTP | code | 含义 / 何时 |
|---|---|---|
| 400 | `BAD_REQUEST` | JSON 无法解析、字段类型不对 |
| 400 | `VALIDATION_FAILED` | 字段不合格，`fields` 中逐项给出：`REQUIRED`、`USERNAME_FORMAT`、`PASSWORD_FORMAT`、`PASSWORD_MISMATCH`、`ROOM_NAME_TOO_LONG` |
| 401 | `UNAUTHENTICATED` | 未登录或会话失效 |
| 401 | `SESSION_REPLACED` | 该账号已在别处登录，本会话被退出（A-02） |
| 401 | `INVALID_CREDENTIALS` | 用户名或密码错误，`message` 固定为“用户名或密码错误，请重新输入。” |
| 403 | `FORBIDDEN_ORIGIN` | Origin 不符 |
| 403 | `NOT_IN_ROOM` | 访问不是自己所在房间的状态或操作 |
| 404 | `NOT_FOUND` | 路径不存在（未开放的 `/api/test/*` 也返回它） |
| 404 | `ROOM_NOT_FOUND` | 房间不存在或已关闭 |
| 409 | `USERNAME_TAKEN` | 用户名已被占用（`fields.username = "USERNAME_TAKEN"`） |
| 409 | `ALREADY_IN_ROOM` | 已在另一个房间（A-01），`details.roomId`、`details.game` |
| 409 | `ROOM_NOT_JOINABLE` | 象棋房间已有 2 人（`reason: "PLAYING"`）；房间刚关闭见 `ROOM_NOT_FOUND` |
| 409 | `ROOM_FULL` | 德扑牌桌 9 个座位都有人，`message` 为“牌桌已满” |
| 409 | `SEAT_TAKEN` | 选的座位刚被别人坐下 |
| 409 | `NOT_YOUR_TURN` | 还没轮到你，`message` 为“还没轮到你走”（象棋）/“还没轮到你行动”（德扑） |
| 409 | `GAME_NOT_ACTIVE` | 对局/本手不在进行中（已结束、未开局） |
| 409 | `STALE_STATE` | 请求携带的 `moveNo`/`actionSeq` 与当前不符（页面状态过期，应重新取状态） |
| 409 | `DRAW_OFFER_PENDING` / `NO_DRAW_OFFER` | 已有未答复的求和 / 没有可答复的求和 |
| 409 | `NOT_AVAILABLE_IN_AI` | 人机对局不支持求和 |
| 422 | `ILLEGAL_MOVE` | 象棋走子不合规则，`reason` 见 §4.5，`message` 为具体中文原因 |
| 422 | `INVALID_ACTION` | 德扑当前不能做该动作（如有人下注时选过牌），`reason`：`CANNOT_CHECK`、`NOTHING_TO_CALL`、`CANNOT_BET`、`CANNOT_RAISE` |
| 422 | `AMOUNT_OUT_OF_RANGE` | 下注/加注额不在范围内，`details.min`、`details.max` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 见 4.1 |
| 500 | `INTERNAL` | 未预期的错误（写 `error` 日志） |

### 4.3 账号（FR-001～FR-005，AC1、AC15）

公共对象 `Me`：`{ "id": number, "username": string, "xiangqiScore": number, "pokerChips": number, "createdAt": string(ISO) }`

公共对象 `ActiveRoom`：`{ "roomId": string, "game": "xiangqi"|"poker", "mode": "online"|"ai"|null, "name": string, "inGame": boolean, "myTurnDeadline": number|null }`（`inGame`：象棋对局进行中或德扑本手中仍有牌；`myTurnDeadline`：当前轮到我时的截止时间）

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/auth/register` | `{ username, password, confirmPassword }` | 201 `{ user: Me }`，设置 Cookie（注册即登录，FR-002） | 400 `VALIDATION_FAILED`；409 `USERNAME_TAKEN` |
| `POST /api/auth/login` | `{ username, password }` | 200 `{ user: Me, activeRoom: ActiveRoom\|null }`，设置 Cookie，删除该账号其他会话 | 400 `VALIDATION_FAILED`（`REQUIRED`）；401 `INVALID_CREDENTIALS` |
| `POST /api/auth/logout` | `{}` | 204，清除 Cookie，删除会话；所在对局按掉线处理（A-08） | — |
| `GET /api/me` | — | 200 `{ user: Me, activeRoom: ActiveRoom\|null, serverNow }` | 401 `UNAUTHENTICATED`/`SESSION_REPLACED` |

校验（`auth/validation.ts`）：用户名先去掉首尾空白，按码点计 3～16 个，正则 `^[\p{Script=Han}A-Za-z0-9_]+$`（u 标志）；密码按码点计 6～32 个，不去空白；`confirmPassword` 必须与 `password` 完全相同。多个字段同时不合格时 `fields` 全部列出。

### 4.4 大厅与房间（FR-010～FR-015，AC2、AC18）

房间号：随机 4 位数字字符串（1000～9999，与现存房间不重复）。

公共对象 `RoomSummary`：
```
{ "id": "1024", "game": "xiangqi"|"poker", "name": string,
  "owner": { "username": string, "xiangqiScore": number|null },   // 象棋房间给房主积分，德扑为 null
  "players": number, "capacity": 2|9,
  "status": "waiting"|"playing"|"open"|"full",
  "joinable": boolean, "createdAt": number }
```
`status` 取值（公开观察点，FR-011）：象棋 1 人为 `waiting`（`joinable=true`），2 人为 `playing`（`joinable=false`，页面显示“对局进行中”）；德扑没有进行中的一手为 `waiting`，有进行中的一手且有空位为 `open`（页面注明“入座后从下一手开始参与”），9 个座位都有人为 `full`（`joinable=false`，页面显示“人数已满”）。人机对局不出现在列表中（FR-013）。

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `GET /api/rooms?game=xiangqi\|poker&filter=all\|joinable\|busy&q=&page=1` | `q` 按房间号前缀或房主用户名包含匹配 | 200 `{ rooms: RoomSummary[], page, pageSize: 12, total }`，按创建时间倒序 | 400 `BAD_REQUEST` |
| `POST /api/rooms` | 象棋 `{ game:"xiangqi", mode:"online"\|"ai", name? }`；德扑 `{ game:"poker", name? }` | 201 `{ room: { id, game, mode } }`；开房人成为房主并进入房间（人机对局立即开局，FR-021）。`name` 去首尾空白后为空时取默认“用户名 的房间/的牌桌”，最多 20 个码点；人机对局忽略 `name` | 400 `VALIDATION_FAILED`（`ROOM_NAME_TOO_LONG`）；409 `ALREADY_IN_ROOM` |
| `POST /api/rooms/{id}/join` | `{}` | 200 `{ room: { id, game, mode } }`；象棋成为第 2 人；德扑成为“站立”成员（还没选座，见 §4.6） | 404 `ROOM_NOT_FOUND`；409 `ROOM_NOT_JOINABLE`/`ROOM_FULL`/`ALREADY_IN_ROOM` |
| `POST /api/rooms/{id}/leave` | `{}` | 200 `{ left: true, settlement: Settlement\|null }`；象棋对局中离开按认输结算（FR-031），德扑本手中离开视为弃牌（FR-046）；房间无人即关闭，房主离开时由剩下的玩家中最早进入的一人接任（FR-015） | 403 `NOT_IN_ROOM` |
| `GET /api/rooms/{id}/state?after={version}` | `after` 省略时立即返回；给出时，版本大于 `after` 立即返回，否则最多挂起 25 秒返回当前版本 | 200 `{ version, serverNow, me: Me, room: XiangqiSnapshot\|PokerSnapshot }`（按请求者裁剪，§4.5、§4.6） | 403 `NOT_IN_ROOM`；404 `ROOM_NOT_FOUND`；401 |

一人一房（A-01）：已在房间（包括德扑站立成员、人机对局）的玩家开房或加入时返回 `ALREADY_IN_ROOM`。大厅页加载时若 `/api/me` 的 `activeRoom` 不为空，直接进入该房间页面（R14，“回到大厅”即离开房间）。

页面路由（`http/static.ts`）：`/` → 已登录跳 `/lobby`，否则 `/login`；`/lobby`、`/xiangqi?room={id}`、`/poker?room={id}` 未登录时 302 到 `/login`（FR-003）；`/login`、`/register` 不要求登录。

### 4.5 中国象棋（FR-020～FR-035，AC3～AC9、AC13、AC16、AC17）

坐标：ICCS 写法，列 `a`～`i`（红方从左到右），行 `0`～`9`（红方底线为 0），如 `e0` 为帅的原位、`e9` 为将的原位。页面在执黑时把棋盘旋转 180° 显示，接口坐标不变。棋子种类：`king` `advisor` `elephant` `horse` `chariot` `cannon` `pawn`。

`XiangqiSnapshot`（按请求者裁剪；**暗子只给 `side` 与 `hidden:true`，任何字段都不含暗子种类**，FR-023）：
```
{ "roomId", "game": "xiangqi", "mode": "online"|"ai", "name", "version", "serverNow",
  "phase": "waiting"|"ready"|"playing"|"ended",           // 公开观察点：等待对手 / 双方就位待准备 / 对局中 / 已结束
  "players": [ { "userId": number|null, "username": string, "xiangqiScore": number|null,
                 "isAi": boolean, "isOwner": boolean, "side": "red"|"black"|null,
                 "ready": boolean, "connected": boolean } ],   // 电脑：userId=null、username="电脑"、xiangqiScore=null、connected=true
  "mySide": "red"|"black"|null,
  "game": null | {
    "gameNo": number, "turn": "red"|"black", "moveNo": number,          // moveNo = 已走步数
    "board": [ { "sq": "e0", "side": "red", "hidden": false, "type": "king" } |
               { "sq": "a0", "side": "red", "hidden": true } ],
    "lastMove": { "from", "to" } | null,
    "inCheck": "red"|"black"|null,                                       // 公开观察点：将军提示
    "captured": { "red": [type…], "black": [type…] },                    // 被吃的一方的棋子，按被吃顺序，全部已翻开
    "moves": [ { "no", "side", "from", "to", "text", "revealed": type|null, "captured": type|null } ],
    "turnDeadline": number|null,                                         // 电脑走棋时为 null（不计时）
    "legalMoves": { "<from>": ["<to>", …] },                             // 只在轮到请求者时给出，否则 {}
    "drawOffer": { "from": "red"|"black" } | null,
    "lastDrawDeclinedBy": "red"|"black"|null,                            // 求和被拒，求和方据此提示
    "result": null | { "winner": "red"|"black"|null,
                       "reason": "checkmate"|"stalemate"|"timeout"|"resign"|"leave"|"draw_agreed"|"perpetual_check"|"repetition"|"move_limit"|"bare_kings",
                       "settlement": Settlement }
  } }
```
`Settlement`：`{ "rated": boolean, "applied": boolean, "entries": [ { "userId", "username", "before", "after", "delta" } ] }`（人机对局 `rated=false`、`entries` 为玩家一人且 `delta=0`；和棋 `rated=true`、`delta=0`）。

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/rooms/{id}/xiangqi/ready` | `{ ready: boolean }` | 200 `{ version }`；双方都 `ready` 时立即开局、随机红黑（FR-020）；对局结束后再次双方准备即再来一局（FR-034） | 409 `GAME_NOT_ACTIVE`（对局中）；`NOT_AVAILABLE_IN_AI` |
| `POST /api/rooms/{id}/xiangqi/move` | `{ from, to, moveNo }` | 200 `{ version }` | 409 `NOT_YOUR_TURN`/`GAME_NOT_ACTIVE`/`STALE_STATE`；422 `ILLEGAL_MOVE` |
| `POST /api/rooms/{id}/xiangqi/resign` | `{}` | 200 `{ version }`（认输方判负，FR-031） | 409 `GAME_NOT_ACTIVE` |
| `POST /api/rooms/{id}/xiangqi/draw-offer` | `{}` | 200 `{ version }` | 409 `DRAW_OFFER_PENDING`/`NOT_AVAILABLE_IN_AI`/`GAME_NOT_ACTIVE` |
| `POST /api/rooms/{id}/xiangqi/draw-response` | `{ accept: boolean }` | 200 `{ version }`；同意即和棋（`draw_agreed`），拒绝则继续并记 `lastDrawDeclinedBy`；被求和方直接走子也视为拒绝 | 409 `NO_DRAW_OFFER` |
| `POST /api/rooms/{id}/xiangqi/rematch` | `{}` | 200 `{ version }`；只用于人机对局，立即开新局（FR-034） | 409 `GAME_NOT_ACTIVE`（对局未结束） |

`ILLEGAL_MOVE` 的 `reason` 与 `message`：

| reason | message（示例） |
|---|---|
| `NO_PIECE` | 起点没有棋子 |
| `NOT_YOUR_PIECE` | 只能走自己的棋子 |
| `HIDDEN_PATTERN` | 这枚暗子在马位上，只能按马的走法走（按位置种类替换“马”） |
| `PIECE_PATTERN` | 象不能这样走（塞象眼）/ 马不能这样走（蹩马腿）/ 炮吃子必须隔一个棋子 / 兵没过河只能向前走 …… |
| `OWN_PIECE` | 不能吃自己的棋子 |
| `SELF_CHECK` | 这样走后自己的将帅会被将，不能走（含将帅照面） |

### 4.6 德州扑克（FR-040～FR-047，AC10～AC13、AC19、AC20）

牌的写法：两个字符，点数 `2`～`9` `T` `J` `Q` `K` `A` + 花色 `s` `h` `d` `c`，如 `As`、`Td`。固定设置：9 座、至少 2 人、盲注 5/10、带入 1,000、行动 30 秒、手间隔 5 秒（FR-012、FR-041、FR-042）。

入座流程（FR-040）：大厅点“入座” → 进入 `/poker?room={id}` 页面，先弹入座确认（显示带入 1,000、自己的账户筹码、“筹码不与真钱挂钩”），此时还不是成员；确认后 `join` 成为站立成员，页面显示牌桌，点空座位 `sit` 坐下。开房人创建后即为站立成员，同样确认后选座。站立成员不占座位、不计入人数，60 秒内不坐下且掉线即被移出（§5.5）。

`PokerSnapshot`（按请求者裁剪；**他人底牌只在摊牌亮出后出现在 `shown`，弃牌者的底牌从不出现，未发的公共牌与牌堆从不出现**，FR-043）：
```
{ "roomId", "game": "poker", "name", "version", "serverNow",
  "config": { "seats": 9, "smallBlind": 5, "bigBlind": 10, "buyIn": 1000, "actionSeconds": 30, "minPlayers": 2 },
  "status": "waiting"|"playing",                     // 公开观察点：等待入座 / 牌局进行中
  "nextHandAt": number|null,                         // 下一手开始时间（满 2 人后、或上一手结束后 5 秒）
  "me": { "userId", "seat": number|null, "accountChips": number },
  "seats": [ { "seat": 0…8, "player": null | {
      "userId", "username", "isOwner", "stack",       // stack = 桌上筹码
      "connected", "inHand", "folded", "allIn",
      "bet",                                          // 本轮已下注
      "lastAction": "fold"|"check"|"call"|"bet"|"raise"|"allin"|"timeout_fold"|"sb"|"bb"|null,
      "waitingNextHand": boolean, "timeoutStreak": number } } ],
  "hand": null | {
    "handNo", "phase": "preflop"|"flop"|"turn"|"river"|"showdown"|"complete",   // 公开观察点
    "buttonSeat", "sbSeat", "bbSeat",
    "board": [card…],                                 // 已发出的公共牌（0/3/4/5 张）
    "pots": [ { "amount", "eligibleSeats": [n…] } ],  // 主池在前，边池依次在后
    "currentBet", "toActSeat": number|null, "actionDeadline": number|null, "actionSeq": number,
    "myHole": [card, card] | null,
    "myOptions": null | { "canFold": true, "canCheck": bool, "callAmount": number,
                          "canBet": bool, "canRaise": bool, "minRaiseTo": number, "maxRaiseTo": number },  // 只在轮到请求者时给出；…To 为本轮下注总额
    "shown": { "<seat>": [card, card] },             // 摊牌时自动亮出的底牌（A-05）
    "result": null | {
      "pots": [ { "amount", "winners": [ { "seat", "username", "amount", "handName": string|null } ] } ],  // 无人跟到摊牌时 handName=null
      "deltas": [ { "userId", "username", "before", "after", "delta", "applied": boolean } ] },           // 账户筹码结算前后（FR-044）
    "log": [string…] } }                              // 本手记录（中文）
```
牌型名（`handName`）：皇家同花顺、同花顺、四条、葫芦、同花、顺子、三条、两对、一对、高牌。

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/rooms/{id}/poker/sit` | `{ seat: 0…8 }` | 200 `{ version }`；桌上筹码 1,000；有一手正在进行时 `waitingNextHand=true` | 409 `SEAT_TAKEN`/`ROOM_FULL`；403 `NOT_IN_ROOM` |
| `POST /api/rooms/{id}/poker/action` | `{ action: "fold"\|"check"\|"call"\|"bet"\|"raise"\|"allin", amount?: number, actionSeq }`（`bet`/`raise` 的 `amount` 为本轮下注总额） | 200 `{ version }` | 409 `NOT_YOUR_TURN`/`GAME_NOT_ACTIVE`/`STALE_STATE`；422 `INVALID_ACTION`/`AMOUNT_OUT_OF_RANGE` |

离桌即 `POST /api/rooms/{id}/leave`（§4.4）。

## 5. 规则实现要点

### 5.1 盲棋规则（`xiangqi/*`）

- **开局**（FR-022、A-03）：帅 `e0`、将 `e9` 明摆；每方其余 15 个开局位置（车 a/i、马 b/h、相 c/g、仕 d/f、炮 b2/h2、兵 a3/c3/e3/g3/i3，黑方对称）上的 15 枚棋子用 `crypto.randomInt` 做 Fisher-Yates 打乱后盖住。服务端每枚棋子记录 `{ side, type（真实）, hidden, posType（开局位置种类） }`。
- **暗子走法**（FR-024）：暗子一定还在它的开局位置上，按 `posType` 生成走法，含该走法的全部正常限制：马蹩腿、象塞眼且（因开局位置在本方）走一步不会过河、仕在九宫内斜一步、炮隔一子吃、兵卒未过河只能向前一步、车直线不越子。暗子第一步可以吃子。走完 `hidden=false`，双方看到真实种类。被吃的暗子随吃子翻开进入 `captured`（FR-025）。
- **明子走法**（FR-026、FR-027）：按真实种类。**士**：全盘斜走一步，不受九宫限制；**象**：全盘田字，可以过河，仍受塞象眼限制；将帅只在本方九宫；兵卒按当前位置判断是否过河（过河后可向前或横走，不能后退）。翻开后若是兵卒且位于本方底线等位置，同样按此规则（向前一步）。
- **将军与合法性**（FR-028）：攻击判定中暗子按 `posType` 走法计算攻击范围（暗子若移动只能按位置走法走，这与通行揭棋规则一致，且不泄露真实种类）。走后本方将帅被攻击或将帅同列无子照面的走子拒绝（`SELF_CHECK`）。
- **终局**（FR-030）：轮到的一方没有任何合法走法：被将为 `checkmate`，否则 `stalemate`，该方负。
- **其他和棋与胜负**（FR-032、A-04；规格只要求“以通行竞赛规则为准、不另定数值”，以下是采用的实现口径）：
  - 同一局面（棋子位置、明暗、轮走方都相同）第 3 次出现时：若在这段循环中只有一方每一步都在将军，**将军方负**（`perpetual_check`）；否则判和（`repetition`）。
  - **自然限着**：连续 120 步（60 回合）没有吃子也没有翻开暗子，判和（`move_limit`）。
  - 双方都只剩将帅，判和（`bare_kings`）。
  - 通行竞赛规则中的“长捉”等更细的禁着裁决不实现（见风险 K5）。
- **着法记录** `text`：如“红：马二进三”（按中文纵线记法，暗子用位置种类）后接“（暗子·马位，翻开为【车】）”或“吃【炮】”。

### 5.2 电脑对手（`xiangqi/ai.ts`，FR-021、AC8）

- 只用公开信息：暗子按“该方尚未翻开的棋子种类的平均子力”估值（由开局 15 子减去已翻开、已被吃的种类算出，这些对双方都公开），不读取暗子真实种类。
- 一种难度：带 α-β 剪枝的 3 层搜索 + 吃子延伸，估值为子力（车 9、炮 4.5、马 4、象 2、士 2、兵 1，过河兵 2）加少量位置分，同分随机选择；节点数上限 20,000，超过即用当前最好着，保证单步计算在约 200 ms 内，不阻塞其他房间。
- 轮到电脑后延迟 800 ms 再走（页面显示“思考中…”）；电脑不计时（FR-035）。
- 单元测试保证：任何局面都只走合法着；一步杀时必然走杀着；与“随机走子”对手自动对弈 50 局全部在规则内结束（有胜负或和棋）。

### 5.3 一手德扑（`poker/hand.ts`、`poker/evaluator.ts`）

- 纯状态机，输入：参与座位与各自桌上筹码、庄家位、牌堆；输出：每个动作后的新状态。
- **庄家与盲注**（FR-042）：第一手庄家为座位号最小的参与者；之后每手移到下一位参与者（顺时针 = 座位号递增并循环）。小盲为庄家下一位、大盲再下一位；**只有 2 人时**庄家下小盲，翻牌前先行动，翻牌后后行动。
- **发牌顺序**（测试造数依赖此顺序）：从小盲位开始按座位顺序每人一张，发两圈；翻牌前烧 1 张、翻 3 张；转牌烧 1 张、发 1 张；河牌烧 1 张、发 1 张。牌堆用 `crypto.randomInt` 洗牌。
- **下注**：无限注；最小下注为大盲 10；最小加注额 = 本轮上一次完整加注的增量（至少大盲）；全下不足完整加注时不重新开放已行动玩家的加注权；一次下注不超过桌上筹码（`AMOUNT_OUT_OF_RANGE`）。
- **底池**：按各人本手投入额分层形成主池与边池；弃牌者的投入计入底池但不参与分配；没有被跟注的部分退回（FR-042）。
- **结束**：只剩一人未弃牌即赢得全部底池且不亮牌；否则发完公共牌（全员全下时直接发完）后摊牌，所有未弃牌者自动亮牌（A-05），每个池在有资格者中比较七选五最好牌型；平分时余下的零头按庄家左侧起的座位顺序给第一位赢家。
- **盈亏**：每名参与者本手 `delta = 本手结束时桌上筹码 − 本手开始时桌上筹码`（离桌者为其已投入的负数）；单元测试断言每手 `Σdelta = 0`。

### 5.4 牌桌控制（`poker/table.ts`）

- 入座人数从 1 变为 2 时，`nextHandAt = now + 5 s`；每手结束（`complete`）后 `nextHandAt = now + 5 s`，到时若在座且未离开的玩家 ≥ 2 人则开新手，否则回到 `waiting`（FR-041）。
- 新手开始前：桌上筹码为 0 的玩家自动再带入 1,000（FR-045；账户筹码不因再带入变化，A-07）；本手进行中入座的玩家从这一手开始参与。
- 行动限时 30 秒（FR-047）：到时自动弃牌（即使可以过牌，A-06），`lastAction="timeout_fold"`，该玩家下次取状态时页面提示“你已超时，被自动弃牌”。玩家本手主动行动过一次即把 `timeoutStreak` 清 0；一手内发生超时弃牌即 +1；手结束时 `timeoutStreak ≥ 2` 的玩家自动离桌、座位释放。
- 离桌（FR-046）：本手中离桌立即视为弃牌、座位释放，已投入不退；其 `delta` 在本手结束时与其他人一起结算到账户。
- 每手结束（FR-044）：一个事务写入所有参与者的账户筹码（§3），`result.deltas` 给出前后值；随后向在座者推送新状态（`me.accountChips` 更新，顶栏同步）。

### 5.5 计时、在线与重连（FR-035、FR-047、FR-050～FR-053、A-02、A-08、A-10）

- 象棋每步 60 秒：每次轮到真人一方时设截止时间 `turnDeadline = now + 60 s`；到点判该方负（`timeout`），联机按 FR-033 结算。人机对局只给玩家计时。
- 掉线不暂停：在线判定见 D5。轮到掉线玩家时照常倒计时；掉线时没轮到他的，轮到他时才开始 60/30 秒（FR-053）。玩家重新打开页面或重新登录后，`/api/me` 的 `activeRoom` 不为空，大厅与登录页直接把他带回房间页面（R14）。
- 登录页提示（FR-051）：登录页加载时若浏览器仍有有效会话且 `activeRoom.inGame=true`，或登录成功响应中 `activeRoom.inGame=true`，显示“你有一局进行中的对局（中国象棋 · 房间 1024），行动限时剩余 38 秒。”（没轮到自己时不显示剩余秒数，改为“正在回到对局”），1 秒后自动进入房间。
- 会话替换（A-02）：同一账号新登录后，旧会话的下一次请求（包括挂起的长轮询，立即被唤醒）返回 401 `SESSION_REPLACED`，旧页面提示“账号已在别处登录”并回到登录页；新登录直接回到进行中的对局。
- 主动退出登录（A-08）：删除会话，房间成员关系保留，按掉线处理。
- **不在对局中的成员**（象棋 `waiting`/`ready`/`ended` 的玩家、德扑站立成员、德扑没有牌局时的在座玩家）掉线超过 60 秒即移出房间（房间无人则关闭，FR-015）；对局中的成员不移出，按超时规则处理。这是规格没有写明的补充，理由与记录见 §11 自定事项 S1。

## 6. 界面

- 以原型第 3 轮为底稿：`style.css`、`auth.css` 原样迁入 `web/` 后删去 `.proto-panel` 等原型专用样式；各页面的版式、配色、木质棋子、暗子红漆金圈/黑漆银圈、椭圆牌桌、座位分布、手机宽度单列排布沿用原型（LF-001～LF-011）。去掉原型中的“（原型）”按钮、黄色状态面板与写死的数据，改为调用 §4 接口。
- 象棋棋盘尺寸按原型第 3 轮的“按可用宽度与屏幕高度放大”算法（LF-006）；执黑时旋转棋盘。
- 页面在长轮询返回新快照时整体重绘对应区域；倒计时每 250 ms 用 `deadline − (Date.now() + (serverNow − 本机收到时刻))` 刷新，剩余 < 10 秒加“即将超时”样式（FR-035）。
- 操作被拒时用原型的 `toast` 显示接口返回的 `message`，局面不变（FR-024、FR-026、FR-028、FR-029）。
- 规格“其余辅助显示”由实现按惯例决定，并在实现报告中列出。

### 6.1 关键控件的无障碍角色与可见名称（可测性约定，端到端用例与核验按此定位）

| 页面 | 控件 | 角色 | 可见名称 / 无障碍名称 |
|---|---|---|---|
| 登录 | 用户名、密码输入框 | `textbox`（密码为 password 输入框） | 标签“用户名”“密码” |
| 登录 | 提交 | `button` | “登录” |
| 注册 | 用户名、密码、确认密码 | `textbox` | 标签“用户名”“密码”“确认密码” |
| 注册 | 提交 | `button` | “注册” |
| 顶栏 | 积分、筹码 | 文本，`data-testid="wallet-score"`、`"wallet-chips"` | 数值（负数带“−”） |
| 顶栏 | 头像菜单 | `button` | “个人信息”；菜单内 `button` “退出登录” |
| 大厅 | 游戏卡片 | `button`（`aria-pressed`） | “中国象棋 · 盲棋”“德州扑克” |
| 大厅 | 刷新、开房间 | `button` | “刷新”“开房间” |
| 大厅 | 筛选 | `button`（`aria-pressed`） | “全部”“可加入”“对局中/已满” |
| 大厅 | 房间卡片 | `article`，`aria-label="房间 {房间号}"` | 内含房间名、状态、“加入”/“入座” `button`（不可加入时没有按钮，只有文字“对局进行中”/“人数已满”） |
| 开房间弹窗 | 弹窗 | `dialog` | “开房间”；选项 `radio`：“中国象棋 · 盲棋”“德州扑克”“联机对战”“和电脑对战”；`textbox` “房间名”；`button` “取消”“创建并进入” |
| 象棋 | 棋盘 | `grid`，`aria-label="棋盘"` | 每个落点为 `gridcell`；有棋子的落点内为 `button`，名称“{坐标} {红/黑}{棋子名或“暗子”}”（如“b0 红暗子”“e9 黑将”）；选中棋子后可走位置为 `button`“走到 {坐标}” |
| 象棋 | 状态 | `status`（`aria-live="polite"`） | “轮到你走”“对手思考中…”“将军”等 |
| 象棋 | 按钮 | `button` | “准备”“取消准备”“认输”“求和”“离开”；求和答复“同意”“拒绝”；结果框 `dialog` 内“回到大厅”“再来一局” |
| 象棋 | 结果框 | `dialog`，名称为结果（“你赢了”“你输了”“和棋”） | 内含原因与“象棋积分 {前} → {后}（{变化}）” |
| 德扑 | 入座确认 | `dialog` “入座确认” | `button` “带入 1,000 入座”“返回大厅” |
| 德扑 | 座位 | `region`，`aria-label="座位 {n+1}"` | 空座位内 `button` “坐这里”；底牌 `img`，名称为牌名（如“黑桃 A”）或“盖着的牌” |
| 德扑 | 公共牌、底池 | `region` “公共牌”“底池” | 牌同上 |
| 德扑 | 操作 | `button` | “弃牌”“过牌”/“跟注 {额}”“下注”/“加注到 {额}”“全下”；滑块 `slider` “加注额”；快捷 `button` “½池”“1池” |
| 德扑 | 离桌 | `button` “离桌”，确认 `dialog` 内 `button` “离桌回大厅”“留下” | |

## 7. 可测性约定

### 7.1 接口契约位置
本计划 §4（实现时同步写入 `docs/api.md`）。

### 7.2 造数与清理
- **默认走公开接口**：测试账号用 `POST /api/auth/register` 创建，用户名形如 `t_` + 8 位随机小写字母数字（共 10 个字符，满足 FR-001），每个用例自建账号、自开房间，互不依赖，可重复执行。
- **清理**：用例结束时离开房间（`POST /api/rooms/{id}/leave`），再用造数入口删除自己创建的账号（只允许删除 `t_` 开头的用户名）。
- **只在测试环境开放的造数入口**（D11；需要注入应用机密 `TEST_HOOKS_KEY`，请求头 `X-Test-Hooks-Key`；未注入或不符时 404 `NOT_FOUND`）：

| 方法与路径 | 请求 | 作用 | 用于 |
|---|---|---|---|
| `GET /api/test/xiangqi/{roomId}/layout` | — | 返回当前对局全部棋子的真实种类 `{ pieces: [ { sq, side, type, hidden } ] }` | AC3（连开多局比较暗子排列，玩家接口看不到） |
| `POST /api/test/xiangqi/{roomId}/position` | `{ pieces: [ { sq, side, type, hidden } ], turn: "red"\|"black" }` | 把进行中的对局换成指定局面：明子可放在任意位置；暗子必须位于该方的某个开局位置（`posType` 取该位置的种类，`type` 为其真实种类），否则 400 `BAD_REQUEST`；清空重复局面历史，当前回合重新计时 | AC4～AC8（指定暗子真实种类、士象翻开后在对方阵地、一步杀局面） |
| `POST /api/test/rooms/{roomId}/deadline` | `{ msFromNow: number }`（≥ 0） | 把当前回合（象棋）或当前行动（德扑）的截止时间改为现在 + 指定毫秒 | AC13、AC14、AC20（不必真等 60/30 秒；另有 1 个用例真等，见 §8.1 AC13 行） |
| `POST /api/test/poker/{roomId}/next-hand` | `{ deck?: [card…]（牌堆前缀，按 §5.3 发牌顺序消耗，其余随机）, buttonSeat?: number }` | 指定下一手的牌序与庄家位 | AC10、AC11、AC19、AC20（确定的摊牌、边池、输光） |
| `PUT /api/test/users/{username}/balances` | `{ xiangqiScore?: number(≥0), pokerChips?: number }` | 直接设定积分与账户筹码 | AC9（积分为 0）、AC11（账户为负） |
| `DELETE /api/test/users/{username}` | — | 先让该用户离开所在房间，再删除其会话与账号；只接受 `t_` 开头 | 清理 |

### 7.3 公开观察点（产品有意改变行为的状态）

| 状态 | 从哪里读 | 取值 |
|---|---|---|
| 积分、账户筹码 | `GET /api/me` 的 `user.xiangqiScore`、`user.pokerChips`；页面顶栏 `wallet-score`/`wallet-chips` 与个人信息 | 整数；筹码可为负 |
| 是否有进行中的对局 | `GET /api/me` 的 `activeRoom`（`inGame`、`myTurnDeadline`） | 见 §4.3 |
| 房间状态 | `GET /api/rooms` 的 `status`、`joinable` | `waiting`/`playing`/`open`/`full` |
| 象棋对局阶段与结果 | `GET /api/rooms/{id}/state` 的 `room.phase`、`room.game.result.reason`、`settlement` | §4.5 |
| 暗子与翻开 | 同上 `room.game.board[].hidden`/`type`、`moves[].revealed` | §4.5 |
| 将军 | `room.game.inCheck` | `red`/`black`/`null` |
| 德扑牌桌与本手阶段 | `room.status`、`room.hand.phase`、`room.hand.result`、`seats[].player.lastAction`（含 `timeout_fold`）、`timeoutStreak` | §4.6 |
| 在线状态 | `room.players[].connected`（象棋）、`seats[].player.connected`（德扑） | `true`/`false` |

### 7.4 端到端用例怎么运行
- Playwright 1.65.1 + Chromium（`PLAYWRIGHT_BROWSERS_PATH` 中预装的 1255），`e2e/playwright.config.ts` 读取 `AIDH_SERVICE_DEONGAME_URL` 作为 `baseURL`（本地运行时可设为 `http://localhost:8080`），`AIDH_SECRET_TEST_HOOKS_KEY` 作为造数口令；不关闭证书校验。
- 多人场景用同一浏览器的多个独立上下文（每个上下文一名玩家）；联机同步断言用页面上的棋盘/牌桌元素（§6.1），接口只用于造数与读观察点。
- `workers: 4`、`retries: 0`（平台自动重跑一次失败的命令）、单个用例超时 120 秒（真等超时的用例 180 秒）。
- 运行：`npm run test:e2e`；单个文件：`npx playwright test -c e2e/playwright.config.ts e2e/xiangqi-online.spec.ts`。

## 8. 怎么证明做对

### 8.1 验收标准与测试对照

| 验收标准 | 单元测试（`test/unit`） | 集成测试（`test/integration`，真实 PostgreSQL） | 端到端用例（`e2e/`，对着测试环境） |
|---|---|---|---|
| AC1、AC15 | 用户名/密码校验（中文、边界长度 3/16/6/32、非法字符） | 注册→Cookie→`/api/me` 为 1000/0；重复用户名 409；错误密码 401；退出后 401；再登录数值不变；会话替换 | `auth.spec.ts`：注册进大厅顶栏 1000/0；错误密码留在登录页并提示；格式错误与重复用户名被拒；退出后再登录；未登录访问 `/lobby` 被带到登录页 |
| AC2、AC18 | 注册表：状态/可加入计算、空房关闭、房主移交、一人一房 | 开房→另一人列表可见→加入→双方状态互见；加入已满/对局中被拒；离开后关闭 | `lobby.spec.ts`：A 开象棋房、B 刷新后看到并加入，双方看到对方用户名与积分；对局中房间没有加入按钮；德扑牌桌同样；房主离开后 B 成为房主；最后一人离开后房间从列表消失 |
| AC3 | 打乱：将帅原位、30 子均在开局位置且隐藏、按方打乱、200 局不全相同；快照不含暗子种类 | 快照 JSON 中不存在暗子 `type`（对每个暗子断言） | `xiangqi-online.spec.ts`：开局棋盘 30 个“暗子”按钮 + 明摆将帅；连开 3 局用 `layout` 造数入口比较排列不全相同 |
| AC4 | 每种位置走法（含蹩腿、塞眼、隔子吃、兵只进一步）、违反时 `HIDDEN_PATTERN` | 暗子按位置走法成功后翻开、其他仍盖着；违反时 422 | 指定局面后：马位暗子走非马步被拒并显示原因；按马步走后双方页面都显示真实种类，其他暗子仍盖着 |
| AC5 | 每种明子走法与违反时 `PIECE_PATTERN` | 明子违规 422 | 翻开的子按真实种类走成功、按位置种类走被拒 |
| AC6 | 士出九宫、象过河、对方阵地的士象继续走、将帅仍限九宫 | 同左走一遍 | 指定局面：翻开的仕斜走出九宫、相过河均成功 |
| AC7 | 将死/困毙判定、照面、自杀走子 | 两个客户端：一方走子后另一方长轮询立即拿到同一步；非轮到方 409 | 两个浏览器上下文：A 走子后 B 棋盘出现同一步；B 抢走被拒提示“还没轮到你走”；一步杀局面走杀着后双方弹出“你赢了/你输了”与原因 |
| AC8 | AI 合法性、一步杀必杀、50 局对随机走子都能终局 | 人机对局：玩家走子后 2 秒内电脑走出合法一步 | `xiangqi-ai.spec.ts`：开人机局，玩家走子后电脑应着；指定一步杀局面让玩家将死电脑→“你赢了”，积分不变；另一局指定电脑有一步杀→“你输了”，积分不变 |
| AC9 | 积分计算（+10、−10、下限 0、和棋 0、人机不计） | 结算事务正确、并发结算不丢更新 | 联机分胜负后顶栏与结果框积分一致（1000→1010 / 1000→990）；积分设为 0 的玩家输后仍为 0；人机分胜负积分不变 |
| AC10 | 牌型评估（全部 10 类、踢脚、A2345 顺子、七选五）；下注轮次、最小加注、边池、退还、平分零头 | 3 人手：指定牌序到摊牌，池与赢家正确；旁人快照中看不到他人底牌与未发公共牌 | `poker.spec.ts`：3 名玩家入座，指定牌序打到摊牌，每人只看到自己的底牌，翻牌/转牌/河牌依次出现，摊牌显示主池/边池赢家与牌型 |
| AC11 | 每手 `Σdelta=0`；账户结算 | 账户 −2,350 的玩家入座得到 1,000、输掉后账户继续下降；象棋积分不变 | 账户设为负数后仍能入座；输一手后顶栏筹码为更小的负数，积分不变 |
| AC12 | 第 10 人入座被拒；少于 2 人不开局 | 9 人坐满后第 10 人 `ROOM_FULL` | 1 人时显示“等待其他玩家入座”；第 2 人入座后约 5 秒开局；坐满 9 人后第 10 名玩家看到“牌桌已满”（9 个上下文用接口快速入座） |
| AC13 | 假时钟：象棋 60 秒判负、德扑 30 秒自动弃牌 | 进程内服务用 1.5 秒的短限时（仅测试配置）走通超时路径与结算 | 用 `deadline` 造数入口缩短后验证判负与自动弃牌；`timeout-real.spec.ts` 真等 60 秒与 30 秒各一次 |
| AC14 | 在线判定（8 秒）、不在对局中的成员 60 秒移出 | 断开长轮询后对方看到 `connected=false`；重新登录 `activeRoom` 指向原房间 | 关闭 B 的上下文→A 看到“掉线中”；新上下文登录 B，登录页提示进行中的对局并直接回到棋盘，局面一致可继续走；另一例超过限时判负 |
| AC16 | 准备与随机红黑 | 双方准备才开局；再来一局重新随机 | 双方点“准备”后开局；结束后双方再点“准备”开新局 |
| AC17 | — | 认输、求和同意/拒绝、对局中离开结算 | 认输判负并结算；求和被拒继续、同意为和棋积分不变；对局中离开确认后判负 |
| AC19 | 盲注 5/10、单挑盲注、自动再带入 | 输光后下一手桌上筹码 1,000、账户不再变 | 两人全下指定输家，5 秒后下一手输家桌上为 1,000 |
| AC20 | 离桌视为弃牌、连续 2 手超时离桌 | 同左 | 本手中离桌，结算时账户扣已下注额；用 `deadline` 让一人连续两手超时后座位变空 |
| 约束：错误日志规则（§9.2） | `log.test.ts`：`error`/`fatal` 日志行是单行 JSON，含 `level`（小写取值）与 `msg` 字段，且不含密码、令牌、Cookie | — | — |
| LF-001～LF-011 | — | — | 实现会话按 §2.2 第 11 步在本地截图核对；第 9 步核验对照原型判定 |

### 8.2 开发者命令（Feature 目录 `runtime/deployment.json`）

| 类别 | 命令 | 全量运行一次大致用时 |
|---|---|---|
| 准备 | `npm ci --no-audit --no-fund` | 约 30 秒 |
| `staticAnalysis` | `npm run lint`（TypeScript 类型检查 + 页面脚本语法检查） | 约 15 秒 |
| `build` | `npm run build` | 约 10 秒 |
| `developerTests` | `npm run test:unit` | 约 30 秒（AI 自对弈 50 局占大部分） |
| `integrationTests` | `npm run test:integration`（需要 `AIDH_DEP_POSTGRES_*`，dev 实例；每次运行在库中建临时模式 `it_<随机>`、结束时删除） | 约 60 秒 |
| `functionalTests` | `npm ci --no-audit --no-fund && npm run test:e2e`（对着 `AIDH_SERVICE_DEONGAME_URL`） | 约 6～8 分钟（含真等 60 秒与 30 秒的用例） |

### 8.3 集成测试的服务启动方式
`test/integration/helpers.ts` 在测试进程内调用 `createApp({ db, clock, testHooksKey, turnMs?, actionMs?, handGapMs? })` 启动服务（随机端口），用 Node 自带 `fetch` 发真实 HTTP 请求。计时参数只在测试代码中以参数传入，服务的 `main.ts` 不读取它们（正式值固定 60 s/30 s/5 s）。

## 9. 依赖与部署

### 9.1 依赖声明（`docs/dependencies.json`，已写出）
- **`postgres`**（自由标签 `postgresql`）：保存账号与会话。推荐 `container`（官方 `postgres:17`，非 root 运行 `runAs 999:999`，数据目录设在挂载路径下的子目录 `PGDATA=/var/lib/postgresql/data/pgdata`，存储 2 GiB，口令由平台生成 `DB_PASSWORD`）。`dev`、`test` 都用真实实例。接入字段：`ADDRESS`（目标，主机名:端口）、`DATABASE`、`USER`、`PASSWORD`（机密）、`SSLMODE`（`disable`/`require`）。应用只支持 `AIDH_DEP_POSTGRES_AUTH_MODE=credential`，其他取值启动时 fatal 退出并写明原因。没有具名约束（客户没有提出硬性要求）。
- 探测脚本 `scripts/probe/postgres.sh`：只用 bash + python3 按 PostgreSQL 协议连接（支持 SCRAM-SHA-256、MD5、明文认证与 TLS），执行一条只读查询；`results` 为空数组（没有约束）。
- **应用机密 `TEST_HOOKS_KEY`**（只 `test` 环境，非必需）：开放 §7.2 造数入口。正式环境不提供。
- 测试身份 `testIdentities`：**无**。测试账号由用例经公开注册接口自建自删；造数口令是服务也必须知道的值，因此作为应用机密声明（见待验证假设 H1）。

### 9.2 部署声明（`docs/deployment.json`，已写出）
- 1 个服务 `deongame`：构建上下文 `.`、构建文件 `Dockerfile`、端口 8080、健康检查 `/healthz`、对外。
- `/healthz`：进程已完成迁移且 `SELECT 1` 在 2 秒内成功时 200 `{ "status": "ok" }`，否则 503。
- 服务读取的环境变量：`AIDH_DEP_POSTGRES_ADDRESS`、`_DATABASE`、`_USER`、`_PASSWORD`、`_SSLMODE`、`_AUTH_MODE`，`AIDH_SECRET_TEST_HOOKS_KEY`（可无），`PORT`（可无，默认 8080）。不读取其他配置，不写死地址。
- `Dockerfile`：`node:22-bookworm-slim` 构建阶段 `npm ci && npm run build && npm prune --omit=dev`；运行阶段只复制 `dist/`、`web/`、`node_modules/`、`package.json`，`USER 10001`，`EXPOSE 8080`，`CMD ["node","dist/main.js"]`。`.dockerignore` 排除 `.git`、`.ai-delivery`、`test`、`e2e`、`node_modules`。
- **错误日志规则**（`operations.errorLogRules`）：应用日志为每行一个 JSON 对象，字段 `ts`、`level`（`debug`/`info`/`warn`/`error`/`fatal`）、`msg`、`event`；规则 `app-error-log`（`kind: "structured"`，`field: "level"`，`values: ["error","fatal"]`，`messageField: "msg"`）按 `level ∈ {error, fatal}` 识别；规则 `node-fatal-error`（`kind: "pattern"`，`pattern: "FATAL ERROR: (?<message>.+)"`）识别 V8 致命错误（不经应用日志器直接输出）。实现时日志器的字段名与取值必须与这两条规则逐字一致（`level` 取小写 `error`/`fatal`，消息字段名 `msg`）。写 `error` 的场合：未预期异常（500）、结算写库失败、数据库连接失败、定时器回调异常；写 `fatal`：启动配置缺失、迁移失败、未捕获异常（随后退出）。玩家输入错误、走子被拒等预期情况只写 `info`/不写。

## 10. 安全与隐私（宪章“安全与隐私”）
- 密码只在注册/登录请求体中出现，服务端只存 scrypt 哈希；会话令牌只存 SHA-256。日志不记录请求体、Cookie、密码、令牌、口令、底牌与暗子种类；访问日志只记方法、路由模板、状态码、耗时、用户 id。
- 依赖凭据与造数口令只来自平台注入的环境变量，不写进仓库、日志或测试输出；测试只断言口令“已提供”。
- 输入校验：所有接口按 §4 校验类型与范围；房间名、用户名输出到页面时一律用 `textContent`，不拼接 HTML（防注入）。
- 跨站请求：Cookie `SameSite=Lax` + 改变状态的请求必须是 JSON + Origin 校验。
- 最小权限：玩家只能操作自己的棋子、座位，只在轮到自己时行动；积分与筹码只由结算改变；造数入口只在测试环境、带口令时存在，删除账号只限 `t_` 开头。

## 11. 风险、待验证假设与自定事项

### 11.1 风险
| # | 风险 | 应对 |
|---|---|---|
| K1 | 本次改动很大（账号、大厅、两款游戏、电脑对手、计时重连、完整界面），一次实现会话可能完不成 | 见 §12 拆分建议；不拆时按 §2.2 顺序逐步提交，未完成部分如实写进实现报告的“进度” |
| K2 | 长轮询经网关时，网关空闲超时若短于 25 秒，挂起的请求会被网关断开 | 页面遇到网络错误立即重发；挂起时长做成常量，若测试环境出现断开，实现中改为 15 秒（不改变行为） |
| K3 | 服务重启或重新部署时，进行中的房间与对局丢失（D2），已结算的积分与筹码不受影响 | 本次没有可靠性要求；重启后玩家回到大厅。若需要“重启不丢对局”，需另行决定持久化对局（会增加明显工作量） |
| K4 | 只能运行 1 个实例（D3） | 部署声明没有副本数字段，平台按 1 个运行；说明写进服务 `description` |
| K5 | A-04 的“通行竞赛规则”包含长捉等细致的禁着裁决，本次只实现长将判负、三次重复判和、60 回合自然限着、只剩将帅判和（§5.1） | 这些是 A-04 明确举出的例子；其余裁决实现成本高、规格未给条件。若产品负责人需要更多裁决，作为后续交付 |
| K6 | 电脑对手强度（3 层搜索）是否“够用”没有数值要求 | 意图假设 6 只要求一种难度、能下到分出胜负；单元测试保证合法与能终局 |
| K7 | Agent Pod 实际是 Node 26（文档写 22），镜像用 Node 22 | 代码只用 Node 22 已有的 API；`package.json` 写 `"engines": { "node": ">=22" }`；镜像构建在部署前执行，构建失败可及时发现 |
| K8 | 错误日志规则的写法曾按 `runtime/candidate.md` 的文字推断为以 `structured`/`pattern` 作键，未通过平台校验；已按校验反馈改为每条规则带 `kind`（`structured`/`pattern`），`field`、`values`、`messageField` 或 `pattern` 平铺在规则对象上 | 若日志器字段改名，必须同步修改规则；实现的单元测试断言日志行含 `level` 与 `msg` 字段 |

### 11.2 待验证假设
| # | 假设 | 依赖它的决定 | 验证不成立时的做法 |
|---|---|---|---|
| H1 | 测试环境中的服务容器会收到应用机密 `AIDH_SECRET_TEST_HOOKS_KEY` 的 `test` 值（`runtime/dependency-declaration.md` 说应用机密注入为 `AIDH_SECRET_{NAME}`，`runtime/candidate.md` 列举服务注入的变量时没有提到它） | 端到端用例中依赖造数入口的部分（AC3 排列比较、AC4～AC8 指定局面、AC9 积分 0、AC10/AC11/AC19/AC20 指定牌序、缩短限时） | 这些场景仍由集成测试（进程内启用造数入口、真实数据库）证明；端到端只保留不需要造数的部分（注册登录、大厅、开局与暗子盖住、按位置走法走一步并翻开、联机同步、人机应着、认输结算、德扑发牌下注与底牌保密、真等的超时），其余在测试报告中作为测试缺口交验收确认；或由技术负责人确认平台的注入方式后调整声明 |
| H2 | 网关支持持续 25 秒的长连接 HTTP 请求 | D4 | 见 K2 |
| H3 | 官方 `postgres:17` 镜像以 `runAs 999:999` 非 root 运行、数据目录为挂载路径下子目录时能正常初始化（该镜像文档说明支持任意非 root 用户，本环境无法运行容器验证） | 依赖推荐 `container` | 探测失败时在第 6 步准备依赖中改选“客户提供”或复用依赖池中的实例，应用代码不变 |

本会话做过的实验（临时目录已删除）：Playwright 1.65.1 与预装 Chromium 1255 匹配并能按角色定位中文按钮；TypeScript 7.0.2 + Vitest 5.1.2 在 Pod 上编译与运行正常；探测脚本对本地 PostgreSQL 19（scram-sha-256，TLS 开/关）的五种情况结果正确。

### 11.3 规格问题（供技术负责人判断是否退回规格）
- **FR-051“登录页提示该玩家有一局进行中的对局及剩余时间”**：登录之前服务端不知道是哪个玩家，只有浏览器还保留着有效会话时才能在登录前提示。本计划做法（§5.5）：仍有会话时登录页加载即提示；会话已失效时在登录成功后提示并 1 秒后回到对局。与原型 login.html“对局中掉线后重新登录”状态的文字一致，只是出现时机在后一种情况下是登录成功之后。不影响 AC14 的判定，不退回也可以实现。
- 其他条款未发现与意图矛盾或无法实现之处。

### 11.4 实现中自定、规格未写明的事项（需在实现报告“实现中自定的事项”中再列出）
- **S1**：不在对局中的房间成员掉线超过 60 秒即被移出房间（§5.5）。理由：否则关闭页面的玩家会一直占着房间与座位，违背 FR-015“房间没人时关闭”与 A-01“一人一房”（他会一直被视为在房间中）；60 秒与象棋行动限时一致。
- **S2**：A-04 的实现口径（§5.1）。
- **S3**：用户名唯一性区分大小写（FR-001 只写“不能和已有用户名重复”）；用户名首尾空白自动去掉。
- **S4**：房间号为 4 位随机数字（原型示例为 4 位）；房间列表每页 12 个，按创建时间倒序；搜索匹配房间号前缀或房主用户名。
- **S5**：求和在对方直接走子时视为被拒；同一时间只有一个未答复的求和。
- **S6**：德扑第一手庄家为座位号最小的玩家，之后顺时针轮转；零头按庄家左侧起顺序分配（通行做法）。
- **S7**：会话有效期 30 天。

## 12. 拆分建议（由技术负责人在批准时决定）

改动规模大（预计生产代码约 6,000～8,000 行，测试约 3,000 行）。如需拆分，建议按以下先后拆成两个交付，各自可独立验收：

1. **交付一：账号 + 大厅 + 中国象棋盲棋**（§2.2 第 1～6、9～11 步中与象棋有关的部分）：AC1～AC9、AC13～AC18 中与象棋相关的部分。大厅中的“德州扑克”卡片先显示为不可选。
2. **交付二：德州扑克**（第 7、8 步及其掉线、超时、端到端部分）：AC10～AC12、AC13/AC14 中德扑部分、AC19、AC20。依赖交付一的账号、房间注册表与长轮询。

不拆分时按 §2.2 在一个交付中完成；本计划的接口与数据模型对两种做法相同。

## 13. 需要决定的事项
无阻塞事项。§11.2 H1 与 §12 拆分由技术负责人在批准时一并确认。
