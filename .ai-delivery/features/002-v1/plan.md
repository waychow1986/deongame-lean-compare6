# 象棋积分排行榜与积分漏算修复 编码计划

依据：已确认意图第 2 版（AC1～AC9、意图假设 1～5）、规格 `spec.md`（FR-001～FR-026、A-001～A-005、LF-001～LF-006）、已批准原型第 2 轮（`prototype/`，提交 1c4253e，R1～R5 已定）、系统现状 `.ai-delivery/system-current.md`（下称“现状”）、项目宪章。

**现状沿用，不在本计划中重写**：单进程 Node.js + PostgreSQL、内存房间状态、长轮询、自写路由、JSON 行日志与脱敏、`Clock` 注入、迁移追加、造数入口口令 `TEST_HOOKS_KEY`、页面全局对象 `DG`、测试分层与命令（现状第 1～11 节；接口契约 `docs/api.md`）。本计划只写这次改什么。

本次两件事：

| # | 改动 | 规格 | 验收标准 |
|---|---|---|---|
| A | 大厅加“象棋积分排行榜”：新增只读接口 `GET /api/leaderboard/xiangqi`，大厅象棋页加“房间列表 / 积分排行榜”页签、左侧“查看象棋积分排行榜”链接、榜单表格、同分提示与“我的名次”条 | FR-001～FR-015、A-001、A-002、A-005、LF-001～LF-004 | AC1～AC5 |
| B | 修好联机象棋积分漏算：每局一个对局标识 `gameId`，写进新表 `xiangqi_game_settlements`（主键 `(game_id, user_id)`）保证每局只计一次；写库失败后在服务不重启的前提下持续重试、不再放弃；服务退出或崩溃时仍未计入的对局写 error 日志；结果框“结算中”改为恢复后自动变为“前 → 后”；先补复现测试 | FR-016～FR-026、A-003、A-004、LF-005、LF-006 | AC5～AC9 |

本计划随附写出（或修改）的非生产文件：

- `docs/dependencies.json`：只改 `postgres` 一项的 `purpose` 与 `sharing.description` 两段文字，写明新增的 `xiangqi_game_settlements` 表与排行榜只读查询。形态、接入字段、`realInstance`、探测脚本、应用机密都不变。
- `docs/deployment.json`：不改（理由见 §9）。
- `.ai-delivery/features/002-v1/runtime/deployment.json`：开发者命令（§8.2）。

## 1. 关键决定

| # | 决定 | 理由（指回） |
|---|---|---|
| K1 | **每局一个对局标识 `gameId`（UUID v4）**：联机与人机对局在 `startGame()` 时都生成（人机不结算，只用于快照与日志），同一局的所有结算尝试共用。 | FR-018、AC7“写库实际已成功但服务没收到确认后再次尝试”。只有数据库里留下“这一局已经记过”的事实，才能在确认丢失时判断出已经记过；房间号是 4 位随机数、`gameNo` 是房间内计数，重启后会重复，不能做去重键。AC9 要求日志标明“对局标识”，也用它。 |
| K2 | **结算事务幂等**：新表 `xiangqi_game_settlements`（主键 `(game_id, user_id)`）。一次事务里按 userId 升序 `FOR UPDATE` 锁住双方，对每人先 `INSERT … ON CONFLICT DO NOTHING` 写结算记录，只有记录是本次新写入的才改 `users.xiangqi_score`；已记过的返回当时记下的前后值。积分规则（赢 +10、输 −10 且不低于 0）不变。 | FR-016、FR-018、不变量 1、2。与现状中德扑每手结算（现状 8.4“每手结算只记一次”）相同的做法，已在本项目验证过，最简单。 |
| K3 | **服务不重启就不放弃**：第一次写库在请求里直接执行（与现状相同，正常情况下 move/resign/leave 的响应返回时积分已计入）；失败后转到后台，按 0.2、0.4、0.8 … 秒退避（最长 5 秒，复用 `src/poker/settlement.ts` 的 `backoffMs`）持续重试，不设次数上限，直到成功。房间关闭（双方都离开）后仍继续重试。 | FR-017、AC6、FR-023（离开后才计入）、FR-019（下一局照常开始）。第一次尝试留在请求里，是为了不改变现有接口的时序：现有集成测试与页面都依赖“离开响应里已有结算结果”（`test/integration/xiangqi.test.ts:216`）。后台重试不能放在请求里，否则数据库不可用时走子、认输、离开的请求会一直挂起。 |
| K4 | **未计入对局的记录（AC9）**：新增模块 `src/xiangqi/settlement.ts` 的 `XiangqiSettler` 登记所有“已分出胜负、尚未确认计入”的对局。（a）第一次写库失败时写一条 error（`xiangqi_settlement_failed`，含 `roomId`、`gameId`、`gameNo`、`winnerId`、`loserId`）；（b）服务退出（`app.close()`，`main.ts` 的 SIGTERM/SIGINT 处理会调用它）或未捕获异常退出前，对每个仍未计入的对局写一条 error（`xiangqi_settlement_lost`，字段同上加 `attempts`、`reason`），并停止这些重试。 | AC9、FR-024。（b）覆盖正常重启与进程内崩溃；被强制杀死（SIGKILL、OOM）时进程来不及写日志，此时（a）那条带同样定位字段、之后没有对应 `xiangqi_settlement_recovered` 的 error 就是记录。运维可按 `gameId` 到 `xiangqi_game_settlements` 核实是否已计入（见 §11.1 R3）。不在数据库之外另存对局结果（FR-024、意图不做的事第 5 条）。 |
| K5 | **快照里结算状态的含义改变**：`Settlement.pending` 在“已分出胜负、尚未确认计入”期间一直为 `true`（原来是“本次写库进行中”，3 次失败后变 `false` 且 `applied=false`）；新增 `attempts`（已尝试写库次数）。`pending=false` 且 `applied=false` 的组合在服务运行期间不再出现。页面去掉“结算暂未完成，请稍后在顶栏查看积分”。 | FR-020、LF-005；公开观察点（§7.3）。 |
| K6 | **排行榜一条 SQL 算出**：`RANK() OVER (ORDER BY xiangqi_score DESC)` 正好是“积分比他高的人数 + 1”的跳号并列；同一条语句取出 `rank ≤ 100` 的全部行和请求者本人那一行。 | FR-006、FR-007、FR-009、FR-011（一条语句在同一个快照上执行，名次、先后与“我的名次”不会互相矛盾）、AC2～AC4。 |
| K7 | **排行榜不分页、不截断**：与第 100 名同分的全部返回（R2 已定“全部列在同一个可滚动的列表中”）。 | FR-007、FR-008、AC2。规模风险见 §11.1 R5。 |
| K8 | **同分先后用 `username COLLATE "C"`（按码点）**，再按 `id`。 | FR-005、A-001“按通行的字符串排序做，不影响验收”；`"C"` 不依赖数据库区域设置，测试环境与正式环境的顺序一致，便于断言。 |
| K9 | **测试环境新增一个“结算故障”造数入口**（`POST /api/test/xiangqi/{roomId}/settlement-fault`）：`{ outage: true }` 让这个房间号的结算尝试在接触数据库之前失败，直到 `{ outage: false }`；`{ ackLoss: N }` 让接下来 N 次结算在提交成功后被当作失败。与现有造数入口一样，只在注入了 `TEST_HOOKS_KEY` 时存在。 | AC6、AC7 的情形在测试环境里无法用公开接口造出，属于“罕见状态”；没有它，端到端用例与第 9 步核验都看不到“结算中 → 恢复后计入”和“确认丢失后不重复”。这是为可测性增加的唯一能力；做法与德扑已有的 `settlement-fault` 相同（现状 7.3）。 |
| K10 | **不改 `/healthz`、德扑结算与 `src/poker/settlement.ts` 的行为**；象棋自己的重试写在 `src/xiangqi/settlement.ts`，只引用 `backoffMs`。 | 范围外边界；不碰已上线、已验收的德扑代码。 |

## 2. 改哪些文件与顺序

### 2.1 文件清单

| 文件 | 新增/修改 | 内容 |
|---|---|---|
| `src/db/migrations/003_xiangqi_game_settlements.sql` | 新增 | §3.1 的表与索引 |
| `src/db/users.ts` | 修改 | 新增 `settleXiangqiGame(db, input, opts)`（§3.2）；删除旧的 `settleXiangqi`（不再有调用方） |
| `src/db/leaderboard.ts` | 新增 | `xiangqiLeaderboard(db, viewerId)`（§3.3） |
| `src/leaderboard/routes.ts` | 新增 | `GET /api/leaderboard/xiangqi`（§4.1） |
| `src/xiangqi/settlement.ts` | 新增 | `XiangqiSettler`：登记未计入对局、首次尝试 + 后台持续重试、故障注入、退出时写 `xiangqi_settlement_lost`（§5.1） |
| `src/xiangqi/game.ts` | 修改 | `startGame()` 生成 `gameId`；`endGame()` 改为“首次尝试在请求内、失败后转后台”，不再在失败后把 `pending` 置回 `false`；快照 `game.gameId`、`settlement.attempts`（§5.2） |
| `src/rooms/types.ts` | 修改 | `Settlement` 加 `attempts`；`RoomHost.settleXiangqi` 改为接收 `XiangqiGameSettlement` 与回调（§5.2） |
| `src/rooms/registry.ts` | 修改 | 持有 `XiangqiSettler`；`host.settleXiangqi` 委托给它；删除 `withRetry`；`create()` 时清除该房间号残留的测试故障；`stop()` 调用 `settler.reportUnsettled('shutdown')` |
| `src/app.ts` | 修改 | 注册排行榜路由 |
| `src/main.ts` | 修改 | 未捕获异常退出前调用 `reportUnsettled('crash')`（SIGTERM/SIGINT 已经经 `app.close()` 走到 `stop()`） |
| `src/testhooks/routes.ts` | 修改 | 新增 `POST /api/test/xiangqi/{roomId}/settlement-fault`（§7.2） |
| `web/lobby.html`、`web/lobby.js`、`web/lobby.css` | 修改 | 页签、排行榜视图、侧栏链接、我的名次条、加载中/失败（§6.1） |
| `web/xiangqi.js`（必要时 `web/xiangqi.css`） | 修改 | 结果框“结算中”文案与说明，去掉“结算暂未完成”（§6.2） |
| `docs/api.md` | 修改 | 增补 §4、§7.2、§7.3 的内容；`Settlement` 含义按 K5 改写（“实现补充”表中 `Settlement.pending` 一行同步改） |
| `docs/dependencies.json` | 修改 | 只改两段文字（见开头） |
| `test/unit/xiangqi-settlement.test.ts` | 新增 | §8.1 |
| `test/integration/helpers.ts` | 修改 | `faultyPool` 增加象棋结算的“提交前失败（数据库不可用）”与“提交后抛错（确认丢失）”两种注入，德扑原有注入不变 |
| `test/integration/xiangqi-settlement.test.ts` | 新增 | 复现测试与幂等、持续重试、AC9 日志（§8.1） |
| `test/integration/leaderboard.test.ts` | 新增 | 名次、上榜范围、我的名次、权限（§8.1） |
| `test/integration/xiangqi.test.ts` | 修改 | 只加断言：结算完成后 `attempts ≥ 1`、`game.gameId` 为 UUID；原有断言不放宽 |
| `e2e/support/api.ts` | 修改 | 加 `xiangqiSettlementFault()`、`setScore()`、`leaderboard()` 辅助函数 |
| `e2e/leaderboard.spec.ts` | 新增 | AC1～AC5 |
| `e2e/xiangqi-settlement.spec.ts` | 新增 | AC6～AC8 |
| `.ai-delivery/features/002-v1/runtime/deployment.json` | 新增 | 开发者命令 |

不改：`docs/deployment.json`、`Dockerfile`、`package.json` 与锁文件（不加依赖）、`scripts/probe/postgres.sh`、德扑全部代码、`/healthz`。

### 2.2 实现顺序（每步先写会失败的测试，再实现；每步完成后在本地提交一次）

1. **复现测试（缺陷修复，FR-026）**：先只改 `test/integration/helpers.ts` 与新增 `test/integration/xiangqi-settlement.test.ts` 的两条复现用例（§8.1 ①②），在**未改动的代码**上运行，确认两条都失败并把失败输出记进实现报告：①“数据库不可用约 2 秒后恢复，积分未计入”（旧代码 3 次重试约 0.4 秒后放弃，双方仍为 1000）；②“提交后确认丢失一次，积分被计两次”（旧代码重试再记一次，赢家 1020、输家 980）。
2. **结算幂等与持续重试（B）**：迁移 003、`settleXiangqiGame`、`XiangqiSettler`、`gameId`、`endGame` 改造、registry 接线、`main.ts`；补 §8.1 的单元测试与其余集成测试（幂等、并发、真实数据库报错后恢复、各局独立、AC9 日志）。第 1 步的两条复现用例转为通过。
3. **造数入口 `settlement-fault`（K9）**与 `docs/api.md` 的对应增补；集成测试覆盖参数校验与效果。
4. **结果框（B 的界面）**：`web/xiangqi.js`；新增 `e2e/xiangqi-settlement.spec.ts`，本地对着 `localhost` 运行。
5. **排行榜接口（A）**：`src/db/leaderboard.ts`、`src/leaderboard/routes.ts`、`app.ts`；`test/integration/leaderboard.test.ts`。
6. **排行榜界面（A）**：`web/lobby.*`；新增 `e2e/leaderboard.spec.ts`；本地截图对照原型第 2 轮（桌面 1366×900 与手机 390×844），截图不入库。
7. **收尾**：`docs/api.md`、`docs/dependencies.json` 文字；全量运行 lint、build、单元、集成测试与本次的端到端用例；写实现报告（含“实现中自定的事项”与“冒烟用例更新”）。

> 实现时的非实质调整（见实现报告）：第 3 步的 `docs/api.md` 增补并到第 7 步一次写；第 6 步的截图按平台要求存进 `reports/screenshots/`（每个观感检查点一张，LF-001～LF-006）；`XiangqiSettler` 另有只读方法 `faultOf(roomId)` 供造数入口响应读取当前注入状态；`e2e/support/api.ts` 的 `hook()` 对没有请求体的改变状态请求发送 `{}`（契约 §4.1 要求 JSON 内容类型，原来的 `DELETE` 清理一直被 415 拒绝）。

## 3. 数据模型

### 3.1 新表与索引（`src/db/migrations/003_xiangqi_game_settlements.sql`）

```sql
-- 联机象棋每局结算记录（编码计划 K1、K2）：主键 (game_id, user_id) 保证同一局对每名对局者只计入一次。
CREATE TABLE xiangqi_game_settlements (
  game_id       UUID        NOT NULL,
  user_id       BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id       TEXT        NOT NULL,
  game_no       INTEGER     NOT NULL,
  delta         INTEGER     NOT NULL,          -- 实际变化：赢家 +10；输家 −10，或对局前不足 10 分时为 −before
  score_before  INTEGER     NOT NULL,
  score_after   INTEGER     NOT NULL CHECK (score_after >= 0),
  settled_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, user_id)
);
-- 排行榜：取前 100 名与“积分比我高的人数”
CREATE INDEX users_xiangqi_score ON users (xiangqi_score DESC);
```

- 只新建表与索引，不改已有数据：上线时各账号积分保持原值，历史对局不补算（FR-025）。
- 不加数据保留或清理：每局 2 行，规模很小；没有获批准的保留要求。
- `users` 表不改。和棋与人机对局不写这张表（没有积分变化，FR-016）。

### 3.2 结算事务（`settleXiangqiGame`，一次事务）

```ts
export interface XiangqiGameSettlement { gameId: string; roomId: string; gameNo: number; winnerId: number; loserId: number }
export async function settleXiangqiGame(db: pg.Pool, input: XiangqiGameSettlement, opts?: { afterCommit?: () => void }): Promise<BalanceEntry[]>
```

1. `BEGIN`；`SELECT id, username, xiangqi_score FROM users WHERE id = ANY($1) ORDER BY id FOR UPDATE`（按 id 升序锁两行，避免死锁）。
2. 对赢家（+10）与输家（−10）依次：`after = max(0, before + d)`；`INSERT INTO xiangqi_game_settlements(...) VALUES (...) ON CONFLICT (game_id, user_id) DO NOTHING`。
   - 插入了 1 行：`UPDATE users SET xiangqi_score = after WHERE id = …`，返回 `{userId, username, before, after, delta: after − before}`。
   - 没插入（已记过）：读出该行，返回记下的 `score_before/score_after/delta`，不改 `users`。
   - 账号已不存在（测试清理删除了账号）：跳过该人。
3. `COMMIT`；之后调用 `opts.afterCommit?.()`（只给测试环境故障注入用，沿用现有 `tx()` 的写法）。
- 返回顺序固定为“赢家、输家”，与现有 `settleXiangqi` 一致，页面不需要改取数方式。

### 3.3 排行榜查询（`xiangqiLeaderboard`，一条语句）

```sql
WITH ranked AS (
  SELECT id, username, xiangqi_score,
         RANK()   OVER (ORDER BY xiangqi_score DESC)    AS rank,
         COUNT(*) OVER (PARTITION BY xiangqi_score)     AS same
  FROM users)
SELECT id, username, xiangqi_score, rank, same
FROM ranked
WHERE rank <= 100 OR id = $1
ORDER BY rank, username COLLATE "C", id;
```

- 所有注册账号都参加（FR-004）；`rank` = 积分比他高的账号数 + 1（FR-006、AC3、AC4）；`rank ≤ 100` 恰好包含与第 100 名同分的全部账号（FR-007、AC2）。
- 请求者本人：结果中 `id = $1` 的那一行；它的 `rank > 100` 时只用于“我的名次”，不放进榜单行（FR-009、AC4）。
- 名次 ≤ 100 的行数可能超过 100（同分），全部返回（K7）。
- 一条语句，在同一个快照上执行（FR-011）。

### 3.4 内存状态（不持久化）

- `GameState` 加 `gameId: string`。
- `Settlement` 对象（挂在 `g.result` 上）加 `attempts: number`，后台重试成功时原地改写 `entries`、`applied`、`pending`、`attempts`（与德扑现有做法相同）。
- `XiangqiSettler.pending: Map<gameId, { input, attempts }>`：已分出胜负、尚未确认计入的联机对局；确认计入后删除。规模等于同时处于“结算中”的对局数。
- `XiangqiSettler.faults: Map<roomId, { outage: boolean; ackLoss: number }>`：只在测试环境由造数入口写入（K9、§7.2）；`RoomRegistry.create()` 新建房间时删除该房间号的残留项，避免房间号复用时影响新房间。

## 4. 接口契约（只列变化；其余见 `docs/api.md`）

通用约定、错误响应结构、Cookie 与登录态沿用现状 7.1 节。没有新增错误码。

### 4.1 新增接口：`GET /api/leaderboard/xiangqi`

- 需要登录（路由默认）。未登录 401 `UNAUTHENTICATED`；会话被替换 401 `SESSION_REPLACED`（FR-014，页面沿用 `DG.api` 现有的 401 处理，跳到登录页）。
- 无请求参数（有多余查询参数时忽略）。
- 数据库查询失败：500 `INTERNAL`（现有统一处理，写 error 日志）；页面显示“排行榜加载失败”（FR-015）。
- 响应 200：

```jsonc
{
  "generatedAt": 1796200000000,          // 服务端取数时刻（Unix 毫秒）；页面显示为“更新于 时:分”（FR-010）
  "rankLimit": 100,                       // 上榜条件：rank ≤ rankLimit
  "entries": [                            // 名次 ≤ 100 的全部账号，按 rank 升序、同分按用户名（码点）升序；可多于 100 行
    { "rank": 1,  "username": "qiwang_88", "xiangqiScore": 1460, "tied": false, "isMe": false },
    { "rank": 2,  "username": "Alpha车",   "xiangqiScore": 1420, "tied": true,  "isMe": false },
    { "rank": 2,  "username": "楚河汉界",  "xiangqiScore": 1420, "tied": true,  "isMe": true  },
    { "rank": 4,  "username": "blindmaster","xiangqiScore": 1390, "tied": false, "isMe": false }
  ],
  "me": {                                 // 请求者本人（与 entries 同一快照，FR-009、FR-011）
    "rank": 2, "username": "楚河汉界", "xiangqiScore": 1420,
    "inList": true                        // rank ≤ rankLimit（自己在 entries 中）
  },
  "tailTie": null                         // entries 多于 rankLimit 行时为 { "rank": 最后一个名次, "count": 该名次的人数 }（FR-008 的提示），否则 null
}
```

| 字段 | 类型 | 说明 | 指回 |
|---|---|---|---|
| `entries[].rank` | 整数 ≥ 1 | 积分比他高的注册账号数 + 1 | FR-006、AC3 |
| `entries[].username` | 字符串 | 用户名（与房间列表公开程度相同） | FR-002、意图假设 5 |
| `entries[].xiangqiScore` | 整数 ≥ 0 | 账号现有象棋积分（`users.xiangqi_score`，与 `/api/me` 同一个数） | FR-003、AC1 |
| `entries[].tied` | 布尔 | 与他同分的账号数 > 1（页面显示“并列”） | FR-006、LF-002 |
| `entries[].isMe` | 布尔 | 是请求者本人（页面高亮并标“我”） | FR-009、LF-003 |
| `me` | 对象 | 本人的名次、用户名、积分、是否在榜内 | FR-009、AC4 |
| `tailTie` | 对象或 null | 见上 | FR-008、LF-004 |

- 不返回 userId、注册时间、胜负场数或其他字段（FR-002、意图不做的事第 3 条）。
- 只读，不改任何数据；不缓存（JSON 响应已带 `Cache-Control: no-store`）。

### 4.2 `XiangqiSnapshot` 的变化（`GET /api/rooms/{id}/state`）

```jsonc
"game": {
  "gameId": "2b5e…-uuid",                // 新增：本局对局标识（K1），AC9 日志中的同一个值
  …（其余字段不变）,
  "result": null | {
    "winner": …, "reason": …,
    "settlement": {
      "rated": boolean,
      "applied": boolean,                // 积分已确认计入（和棋、人机对局为 true）
      "pending": boolean,                // 含义改变（K5）：已分出胜负、尚未确认计入期间一直为 true；计入后为 false
      "attempts": number,                // 新增：已尝试写库次数；不结算的局为 0，联机分出胜负的局 ≥ 1
      "entries": [ { "userId", "username", "before", "after", "delta" } ]   // applied=true 后为数据库确认值
    }
  }
}
```

- `pending=true` 时 `entries` 为结算前的积分、`delta=0`（与现状相同，页面不显示它们）。
- `POST /api/rooms/{id}/leave` 响应中的 `settlement` 同上：第一次写库成功时为确认值（与现状相同）；失败时为 `pending=true`，之后在后台计入。
- move / resign / draw-response / leave 的请求不再因为结算失败而多等最多 3 次重试；数据库不可用时，第一次尝试失败（最长受连接超时 5 秒限制，现状 5.1）后即返回。

### 4.3 服务端规则的变化

- 联机对局分出胜负：按 K2、K3 结算；同一局对每人只计一次；服务不重启时一直重试到计入。
- 一局还在结算中时：双方可以“再来一局”（双方准备即开局，与现状相同），新的一局有新的 `gameId`，各自结算（FR-019）；可以离开房间，房间关闭后仍继续结算（FR-023）。
- 结算中时顶栏、`/api/me`、排行榜都显示数据库中的当前积分，即结算前的积分（FR-022）。

## 5. 实现要点

### 5.1 `XiangqiSettler`（`src/xiangqi/settlement.ts`）

```ts
export class XiangqiSettler {
  constructor(attempt: (input: XiangqiGameSettlement, opts: { afterCommit?: () => void }) => Promise<BalanceEntry[]>, clock: Clock)
  /** 返回第一次尝试的结果：成功为确认值；失败为 null（已转入后台重试，计入后调用 cb.onApplied） */
  settle(input: XiangqiGameSettlement, cb: { onAttempt(n: number): void; onApplied(rows: BalanceEntry[]): void }): Promise<BalanceEntry[] | null>
  setFault(roomId: string, f: { outage?: boolean; ackLoss?: number }): void
  clearFault(roomId: string): void
  pendingCount(roomId?: string): number
  /** 对每个未计入的对局写一条 error（xiangqi_settlement_lost）并停止后台重试；可重复调用 */
  reportUnsettled(reason: 'shutdown' | 'crash'): void
}
```

- `settle()`：登记到 `pending` → 第 1 次尝试（`onAttempt(1)`）→ 成功则从 `pending` 删除、返回确认值；失败则写 error `xiangqi_settlement_failed`，返回 `null`，同时在后台循环：等 `backoffMs(k)` → 第 k+1 次尝试 → 失败写 warn `xiangqi_settlement_retry`（不再写 error，一次故障只报告一次，与德扑一致）→ 成功写 info `xiangqi_settlement_recovered`、从 `pending` 删除、调用 `onApplied(rows)`。
- 每次尝试前读故障注入：`outage` 为真时直接抛 `Error('simulated database outage')`，不连数据库；`ackLoss > 0` 时减 1 并传 `afterCommit` 抛 `Error('simulated ack loss')`。正式环境没有造数入口，`faults` 永远为空。
- 等待用注入的 `Clock`（单元测试用 `FakeClock` 推进）。
- `reportUnsettled()` 之后设置 `stopped`，后台循环在下一次醒来时退出，不再尝试；这样不会出现“日志说未计入、随后又计入”。已经发出、尚未返回的那一次尝试仍可能提交成功（时间窗口在毫秒级），因此日志文字写明“请按 gameId 核实”（§11.1 R3）。
- 日志字段只有：`event`、`roomId`、`gameId`、`gameNo`、`winnerId`、`loserId`、`attempt`/`attempts`、`reason`（`lost` 时）、`error`（错误的 `message` 摘要，`lost` 时不带）。不记用户名、积分以外的任何用户内容，不记连接信息（宪章“安全与隐私”、FR-024）。

### 5.2 `XiangqiRoom` 的改动（`src/xiangqi/game.ts`）

- `startGame()`：`gameId = randomUUID()`，写进 `GameState`，开局日志加 `gameId`。
- `endGame()`：
  1. 与现状相同地停表、设置 `g.result`（`settlement = { rated, applied:false, pending:true, attempts:0, entries: 结算前 }`）。和棋、人机对局照旧 `applied=true, pending=false`，直接返回。
  2. 联机分出胜负：**不先 bump**（避免正常情况下页面闪一下“结算中”），`await host.settleXiangqi({gameId, roomId, gameNo, winnerId, loserId}, { onAttempt: n => settlement.attempts = n, onApplied })`。
  3. 返回了确认值：写入 `entries`、`applied=true`、`pending=false`，`host.updateUserInfo` 更新缓存积分，bump。
  4. 返回 `null`（第一次失败）：保持 `pending=true`，bump，返回当前的 `settlement`。后台成功时 `onApplied` 做第 3 步同样的事：改写这个 `settlement` 对象、`updateUserInfo`、`bump()`（房间已关闭时 `bump()` 已有 `disposed` 判断，不推送）。
- 走子、认输、求和、离开仍 `await endGame()`，因此第一次尝试仍在请求内完成（K3）。
- `startGame()` 不需要等上一局结算：上一局的 `settlement` 对象由后台闭包持有，新局替换 `this.g` 不影响它（FR-019）。
- 后台成功时把 `updateUserInfo` 写入的缓存积分可能比别的请求刷新的稍旧：房间注册表的用户缓存在每次已登录请求时都从数据库刷新（现状 `src/app.ts:92-95`），长轮询下一次请求即纠正，不影响 `/api/me`、排行榜与结果框数值（它们分别读数据库与结算确认值）。

### 5.3 注册表与进程入口

- `RoomRegistry` 构造 `this.settler = new XiangqiSettler((input, o) => settleXiangqiGame(db, input, o), clock)`；`host.settleXiangqi = (input, cb) => this.settler.settle(input, cb)`；删除 `withRetry`。
- `create()`：`this.settler.clearFault(id)`。
- `stop()`：先 `this.settler.reportUnsettled('shutdown')`，再按现状清理。
- `main.ts`：保存 `app` 引用；`uncaughtException` 处理中，写 fatal 之后、`process.exit(1)` 之前调用 `app?.ctx.rooms.settler.reportUnsettled('crash')`（同步写日志）。SIGTERM/SIGINT 处理已调用 `app.close()` → `rooms.stop()`，不另改。

### 5.4 排行榜接口（`src/leaderboard/routes.ts`、`src/db/leaderboard.ts`）

- `xiangqiLeaderboard(db, viewerId)` 执行 §3.3 的语句，把行分成 `entries`（`rank ≤ 100`）与 `me`（`id = viewerId` 的行），计算 `tied = same > 1`、`isMe`、`tailTie`（`entries.length > 100` 时取最后一行的 `rank` 与 `same`）。
- 路由 `r.add('GET', '/api/leaderboard/xiangqi', async (req) => ({ body: { generatedAt: ctx.clock.now(), rankLimit: 100, ...await xiangqiLeaderboard(ctx.db, req.user!.id) } }))`。
- `me` 理论上总能取到（会话有效即账号存在）；取不到时（账号在请求期间被删除）返回 401 `UNAUTHENTICATED`，与现有会话失效处理一致。

## 6. 界面

画面以已批准原型第 2 轮为准（`prototype/index.html`、`prototype/result.html`）；原型顶部的“原型演示”控制条、“已定 Rn”标记、规则清单与说明文字不进入产品界面。样式沿用现有 `style.css` 的变量与组件（`.btn`、`.alert`、`.card`），新增样式按原型 `proto.css` 中 `.tabs`、`.lb-*`、`table.lb`、`.mybar`、`.rk`、`.tie`、`.metag`、`.spin`、`.skel` 的写法放进 `web/lobby.css`（`.spin` 放进 `web/xiangqi.css`）。

### 6.1 大厅（`web/lobby.html`、`web/lobby.js`，LF-001～LF-004）

- **页签**：主区域顶部 `<div role="tablist" aria-label="大厅内容">`，两个 `role="tab"` 按钮“房间列表”“♛ 积分排行榜”（♛ 放在 `aria-hidden` 的 span 中，可访问名称为“积分排行榜”），`aria-selected` 与 `aria-controls` 指向两个 `role="tabpanel"` 区域。现有工具栏、筛选与房间列表整体放进“房间列表”面板，内容不改。选中德州扑克时隐藏“积分排行榜”页签并回到房间列表（FR-001）。
- **侧栏链接**：“我的战绩”卡片中、筹码行下方加 `<a href="#leaderboard">♛ 查看象棋积分排行榜 →</a>`（可访问名称“查看象棋积分排行榜”）。点它：如当前选的是德州扑克，先切换到象棋，再打开排行榜页签（自定事项 S2）。
- **每次打开**排行榜页签或点“刷新”都重新请求 `GET /api/leaderboard/xiangqi`（FR-010）；打开期间不自动刷新。请求期间显示加载状态（8 行骨架 + 标题旁“正在加载排行榜…”，`data-testid="lb-loading"`）；失败（非 401）时清空表格，显示“排行榜加载失败，请稍后再试”与“重试”按钮，不保留旧数据（FR-015）；401 交给 `DG.api` 现有处理（FR-014）。刷新成功时同时用 `DG.loadMe()` 更新顶栏与“我的战绩”，使它们与榜单同一时刻（AC1）。
- **标题区**：`<h2>♛ 象棋积分排行榜</h2>`、说明“积分最高的前 100 名 · 积分相同名次并列 · 只算联机对局，和电脑下的不算”，右侧“更新于 HH:MM”（`generatedAt` 按本机时区显示，`data-testid="lb-updated"`）与“⟳ 刷新”按钮（`aria-label="刷新排行榜"`）（LF-002）。
- **同分提示**：`tailTie` 非空时，表格上方 `role="status"` 的提示“第 N 名有 X 人同分，已全部列出，可在列表中滚动查看。”（`data-testid="lb-tie-notice"`；X 按千分位显示）（FR-008、LF-004）。
- **表格**：`<table aria-label="象棋积分排行榜">`，表头“名次”“玩家”“象棋积分”（`<th scope="col">`），积分列右对齐；外层 `.lb-scroll`（`max-height: 560px`、窄屏 `62vh`，`overflow-y: auto`）+ `th { position: sticky; top: 0 }` 使滚动时表头可见（FR-008）。每行：名次（前三名金银铜底色，`tied` 时后面加“并列”）、头像首字 + 用户名、积分。本人那一行 `class="me"`、`data-testid="lb-me-row"`，用户名后加“我”标记（FR-009、LF-003）。行不可点击（FR-002）。所有文字用 `textContent`（沿用 `DG.h`）。
- **我的名次条**：表格下方 `<section aria-label="我的名次" data-testid="lb-mybar">`：“我的名次 · 第 N 名 · 用户名 · 积分 分”。
  - `me.inList=false`：右侧注明“未进入前 100 名 · 联机对局赢一局 +10 分”。
  - `me.inList=true`：右侧“定位到我”按钮，点它把本人那一行滚动到可视区域中间（`scrollIntoView({block:'center'})`）。
- **说明脚注**：表格下方一行灰字“积分相同的玩家名次相同，后面的名次跳号……同分玩家按用户名排列。排行榜显示打开或刷新时的积分。”（原型 `lbFoot` 的通用部分）。
- 窄屏（≤ 720px）按原型的 `@media` 规则收窄列宽、我的名次条换行，不出现横向滚动。
- 进入大厅默认仍显示“房间列表”（现状行为不变）。

### 6.2 象棋结果框（`web/xiangqi.js` 的 `renderResult()`，LF-005、LF-006）

- `settlement.pending=true`：显示 `<div class="score-change" data-testid="score-pending"><span class="spin" aria-hidden="true"></span>象棋积分结算中…</div>` 与 `<div class="alert alert-warn" role="status">服务暂时繁忙，这一局的积分会在恢复后自动计入（只计一次），无需任何操作。</div>`；“回到大厅”“再来一局”照常可用（FR-020）。
- `applied=true`：与现状相同，`data-testid="score-change"` 显示“象棋积分 前→后（±差值）”；0 分输家沿用现有说明（FR-021）。
- 删除“结算暂未完成，请稍后在顶栏查看积分。”这一行（FR-020）。
- 结果框重新渲染的键已包含 `pending`（`gameNo:p/d`），计入后长轮询拿到新快照即自动切换；同一快照的 `me` 来自已更新的缓存，`DG.updateWallet` 同步顶栏（AC8）。不改其他结果框文字。

### 6.3 关键控件的无障碍角色与可见名称（端到端用例与核验按此定位；现有的不变）

| 控件 | 角色 | 可访问名称 / 定位 |
|---|---|---|
| 页签 | `tab` | “房间列表”、“积分排行榜”（`aria-selected` 表示当前） |
| 页签面板 | `tabpanel` | “房间列表”、“积分排行榜”（`aria-labelledby` 指向页签） |
| 侧栏链接 | `link` | “查看象棋积分排行榜” |
| 排行榜标题 | `heading` | “象棋积分排行榜” |
| 刷新 | `button` | “刷新排行榜” |
| 更新时间 | — | `data-testid="lb-updated"`，文字“更新于 HH:MM” |
| 榜单 | `table` | “象棋积分排行榜”；表头 `columnheader` “名次”“玩家”“象棋积分”；数据行 `row` |
| 本人那一行 | `row` | `data-testid="lb-me-row"` |
| 同分提示 | `status` | `data-testid="lb-tie-notice"` |
| 我的名次条 | `region` | “我的名次”（`data-testid="lb-mybar"`） |
| 定位到我 | `button` | “定位到我” |
| 加载中 | — | `data-testid="lb-loading"` |
| 加载失败 | `button` | “重试”；文字“排行榜加载失败，请稍后再试” |
| 结果框结算中 | `status` | `data-testid="score-pending"`；说明文字见 §6.2 |
| 结果框积分变化 | — | `data-testid="score-change"`（现有） |
| 顶栏积分 | — | `data-testid="wallet-score"`（现有） |

## 7. 可测性约定

### 7.1 接口契约位置

`docs/api.md`（现状已有）。本次增补 §4.1 的新接口、§4.2 的快照字段与 K5 的含义变化、§7.2 的造数入口、§7.3 的观察点；“实现补充”表中 `Settlement.pending` 一行改为 K5 的含义。

### 7.2 造数与清理

- 默认走公开接口：账号经 `POST /api/auth/register` 自建（`t_` 前缀），房间经开房间接口自建，对局经准备、走子、认输等公开接口进行；结束时离开房间，用现有造数入口 `DELETE /api/test/users/{username}` 删除自建账号（结算记录随账号级联删除）。
- 现有只在测试环境开放的造数入口沿用：`PUT /api/test/users/{username}/balances`（设定象棋积分，用于排行榜的名次布置与 0 分输家）、`POST /api/test/xiangqi/{roomId}/position`（一步杀局面）。
- **新增一个只在测试环境开放的入口**（K9；条件与现有造数入口相同：注入了 `TEST_HOOKS_KEY` 且请求头 `X-Test-Hooks-Key` 相同，否则 404 `NOT_FOUND`）：

| 方法与路径 | 请求 | 作用 | 用于 |
|---|---|---|---|
| `POST /api/test/xiangqi/{roomId}/settlement-fault` | `{ outage: boolean }` 或 `{ ackLoss: 1…5 }`（二者恰好一个） | `outage: true`：这个房间号的联机对局结算尝试在接触数据库之前失败（模拟数据库不可用），一直到 `outage: false`；`ackLoss: N`：接下来 N 次结算尝试在提交成功之后被当作失败（模拟确认丢失）。两者都按 K3 自动重试。 | AC6、AC7、AC8、LF-005 |

  - 响应 200 `{ ok: true, roomId, outage: boolean, ackLoss: number, pending: number }`（`pending` 为该房间号仍未计入的对局数，房间关闭后也能读到，用于 FR-023 的“离开后才计入”）。
  - 房间不存在且该房间号没有未计入的对局：404 `ROOM_NOT_FOUND`；房间存在但不是象棋房间、或请求体不合法：400 `BAD_REQUEST`。
  - 每次调用写一条 info 日志（`event: "test_xiangqi_settlement_fault"`）。故障注入造成的第一次失败会写一条 `xiangqi_settlement_failed` 错误日志（预期，与德扑现有入口相同；实现报告写明）。
  - 用例结束时必须调用 `{ outage: false }`；新开同号房间时残留项被清除（§3.4）。
- 不另加“直接改库”的入口；集成测试在自己的临时模式中可以直接写 `users` 表布置排行榜数据（只限集成测试，模式测完删除）。

### 7.3 公开观察点（本次新增或含义改变的）

| 状态 | 从哪里读 | 取值 |
|---|---|---|
| 一局积分是否已确认计入 | `GET /api/rooms/{id}/state` 的 `room.game.result.settlement.pending`、`applied` | 结算中 `pending=true, applied=false`；计入后 `pending=false, applied=true` |
| 结算尝试次数 | 同上 `settlement.attempts` | 整数；不结算的局 0，联机分出胜负 ≥ 1；确认丢失或数据库不可用后 ≥ 2 |
| 本局对局标识 | 同上 `room.game.gameId` | UUID |
| 某房间号仍未计入的对局数（含已关闭的房间） | 造数入口 `settlement-fault` 的响应 `pending`（只在测试环境） | 整数 ≥ 0 |
| 排行榜名次、积分、上榜与否 | `GET /api/leaderboard/xiangqi` 的 `entries`、`me`、`tailTie`；页面 `lb-*` 控件 | §4.1 |
| 积分 | `GET /api/me` 的 `user.xiangqiScore`；顶栏 `wallet-score`（现有） | 整数 ≥ 0 |
| 未计入对局的记录 | 服务日志：`level=error`、`event=xiangqi_settlement_lost`（退出时）与 `xiangqi_settlement_failed`（第一次失败时），字段 `roomId`、`gameId`、`gameNo`、`winnerId`、`loserId` | 见 §5.1；日志只在服务端，独立核验在测试环境中读不到（§8.1 AC9 行） |

### 7.4 端到端用例怎么运行

沿用现状：Playwright 1.65.1 + 预装 Chromium；`baseURL` 取 `AIDH_SERVICE_DEONGAME_URL`，造数口令取 `AIDH_SECRET_TEST_HOOKS_KEY`（没有时，依赖造数入口的用例 `test.skip` 并写明由集成测试证明）；每个用例自建自删账号、互不依赖、可重复执行。

- `e2e/leaderboard.spec.ts` 用 `test.describe.configure({ mode: 'serial' })` 在一个 worker 中顺序执行：它把自建账号的积分设到“当前榜首积分 + 1000”以上的专用区间，保证这些账号占据前列、名次可确定；其他用例文件的账号都在 1000 附近，不受影响也不影响它。
- 单个文件：`npx playwright test -c e2e/playwright.config.ts e2e/leaderboard.spec.ts`。

## 8. 怎么证明做对

### 8.1 验收标准与测试对照（只列本次新增或修改的测试；现有测试全部保留并继续通过）

集成测试连 `AIDH_DEP_POSTGRES_*` 的真实 PostgreSQL dev 实例（临时模式 `it_<随机>`）；端到端用例对着测试环境（真实 PostgreSQL test 实例）。数据库“不可用”在端到端里用 K9 的造数入口造出（数据库本身是真实的），在集成测试里另有一条用**真实数据库报错**（把结算表临时改名）造出的用例（④），两者互补。

| 验收标准 | 单元测试（`test/unit`） | 集成测试（`test/integration`） | 端到端用例（`e2e/`） |
|---|---|---|---|
| **AC1** 打开榜单，全部账号参加，每行名次/用户名/积分，积分与顶栏一致 | — | `leaderboard.test.ts`：未登录 401；新注册（1000 分）账号与改过积分的账号都在 `entries` 中，`xiangqiScore` 等于各自 `/api/me` 的值；每行只有 §4.1 的 5 个字段 | `leaderboard.spec.ts`：账号 A 的积分设在专用区间内，大厅点“积分排行榜”页签（与点侧栏链接各走一次）：看到标题、说明、更新时间、三列表头；A 那一行高亮带“我”，积分等于顶栏 `wallet-score`；新注册的账号 N（1000 分）打开榜单，“我的名次”条显示 1000 分；选中德州扑克后没有“积分排行榜”页签 |
| **AC2** 只列前 100 名，第 100 名同分全部列出 | — | 临时模式中直接写入：99 个不同的高分 + 3 个同为 X + 1 个 X−1：`entries` 102 行，最后 3 行 `rank=100`，X−1 不在其中，`tailTie={rank:100,count:3}`；恰好 100 人时 `tailTie=null`；1,850 人同为 1000 分（前面 99 人更高）时全部返回、`tailTie.count=1850` | 布置 99 个不同的专用区间分数 + 3 个同分 + 1 个低 5 分的账号 L（共 103 个，经注册接口创建、造数入口设分）：表格中专用区间的行恰好 102 行，最后三行名次都是 100 并标“并列”，L 不在表中；同分提示显示“第 100 名有 3 人同分” |
| **AC3** 同分并列跳号 | — | 1030、1020、1020、1010 → `rank` 1、2、2、4，`tied` 为 false、true、true、false；同分两人按用户名码点排序 | 专用区间内布置 +30、+20、+20、+10 四个账号：表格依次显示 1、2 并列、2 并列、4 |
| **AC4** 不在前 100 名时下方显示自己的名次与积分 | — | 上面 AC2 的数据中以 X−1 的账号请求：`me={rank:103, inList:false}`；以榜内账号请求：`me.inList=true` 且该行 `isMe=true` | 以 L 登录打开榜单：“我的名次”条显示“第 103 名”、L 的用户名与积分、“未进入前 100 名”；以榜内账号登录：条上有“定位到我”，点后本人行在可视区域内 |
| **AC5** 人机对局不改变榜单；联机分胜负后按规则更新 | — | 人机对局玩家将死电脑后，`/api/leaderboard/xiangqi` 中本人 `rank`、`xiangqiScore` 与对局前相同；联机将死后赢家 +10、输家 −10，名次按新积分重算 | `leaderboard.spec.ts`：专用区间账号 H 下一局人机（造数入口一步杀）赢，刷新榜单：积分与名次不变；专用区间账号 W、Lo 下一局联机（一步杀），刷新榜单：W +10、Lo −10，名次为“专用区间中积分比他高的账号数 + 1” |
| **AC6** 数据库暂不可用，恢复后（不重启）计入双方 | `xiangqi-settlement.test.ts`（假时钟）：连续失败 3 次后成功，尝试 4 次，间隔 200、400、800 毫秒，`onApplied` 只调用一次；连续失败 20 次仍在重试（没有上限），间隔封顶 5,000 毫秒；`outage` 期间不调用写库函数，解除后计入；日志为 1 条 `xiangqi_settlement_failed`（error）、若干 `xiangqi_settlement_retry`（warn）、1 条 `xiangqi_settlement_recovered`（info） | `xiangqi-settlement.test.ts`：<br>① **复现测试 1**（`faultyPool` 让涉及 `xiangqi_score` 的事务在接触数据库时失败，持续约 2 秒后恢复）：一步杀分出胜负，等待后双方 `/api/me` 为 1010 / 990。**在旧代码上失败**（3 次重试约 0.4 秒后放弃，双方仍为 1000），第 1 步记录失败输出。<br>④ 真实数据库报错：在临时模式中把 `xiangqi_game_settlements` 改名，分出胜负后 `pending=true`、`attempts ≥ 2`，此时 `/api/me` 与排行榜仍为 1000（FR-022）；改回表名后自动计入 1010 / 990。<br>⑤ 结算中“再来一局”（FR-019）：故障期间第 1 局将死、双方准备开第 2 局并认输结束；恢复后两局都计入、各一次，表中 2 个 `gameId` 各 2 行。<br>⑥ 结算中双方离开、房间关闭（FR-023）：恢复后照样计入 | `xiangqi-settlement.spec.ts`：联机开局、一步杀局面，`settlement-fault {outage:true}` 后红方将死：双方结果框显示“象棋积分结算中…”与说明，没有“结算暂未完成”，顶栏仍为 1000；3 秒后仍为结算中；`{outage:false}` 后 10 秒内结果框自动变为“1000→1010（+10）”/“1000→990（−10）”，顶栏同步，`attempts ≥ 2`。另一用例：故障期间双方点“回到大厅”，入口响应 `pending=1`；解除后 `pending` 变 0，大厅“我的战绩”与刷新后的排行榜显示新积分 |
| **AC7** 同一局只算一次（含确认丢失） | 同上文件：`ackLoss` 时传入 `afterCommit`，抛错后重试 | ② **复现测试 2**（`faultyPool` 让涉及 `xiangqi_score` 的事务提交成功后抛错一次）：将死后双方为 1010 / 990，不是 1020 / 980。**在旧代码上失败**（重试再记一次），第 1 步记录失败输出。<br>③ 同一 `gameId` 直接调用 `settleXiangqiGame` 两次：第二次返回相同的 `before/after`，积分不变，表中每人一行；并发两次（`Promise.all`）只变化一次；0 分输家记 `delta=0, score_after=0`。<br>⑧ 造数入口 `ackLoss: 2`：`attempts=3`，积分只变化一次；参数校验（无口令 404、空体或两者都给 400、`ackLoss` 为 0 或 6 时 400、房间不存在 404、房间关闭但有未计入对局时 200） | `xiangqi-settlement.spec.ts`：`settlement-fault {ackLoss:2}` 后将死：等 `attempts ≥ 3` 且 `applied` 后，双方 `/api/me` 恰好 1010 / 990；再等 6 秒（超过最长重试间隔）数值不变 |
| **AC8** 结算完成后结果框“前→后”与双方顶栏一致 | — | `xiangqi.test.ts`（补断言）：结算完成后快照 `entries[].after` 等于各自 `/api/me` | `xiangqi-settlement.spec.ts` 两个用例中都断言双方 `score-change` 的“后”等于同页 `wallet-score`；现有 `xiangqi-online.spec.ts` 0 分输家“0→0（±0）”用例保留 |
| **AC9** 恢复前服务重启未计入：一条标明哪一局的 error 日志，不含机密与客户内容 | 同上文件：`reportUnsettled('shutdown')` 对每个未计入对局各写一条 `xiangqi_settlement_lost`（error），字段恰为 §5.1 所列；已计入的不写；之后推进时钟不再尝试 | ⑦ 单独启动一个服务实例，用内存日志器收集日志；故障期间将死后调用 `app.close()`（与 SIGTERM 处理同一路径）：恰好 1 条 `level=error, event=xiangqi_settlement_lost`，`gameId` 等于快照中的 `game.gameId`，`roomId`、`winnerId`、`loserId` 正确；整行不含用户名、口令、令牌、Cookie、连接地址；解除故障后等 6 秒，双方积分仍为 1000 | 无法从公开入口验证（测试环境不能由用例重启服务，也读不到服务日志）：第 9 步按 `test-gap` 判定，以集成测试⑦与单元测试为证据 |
| LF-001～LF-006 | — | — | 第 7 步本地截图对照原型第 2 轮（桌面与 390×844），截图不入库；第 9 步核验按原型判定。端到端用例另断言 390×844 下排行榜页 `document.documentElement.scrollWidth ≤ innerWidth`（不出现横向滚动） |

缺陷修复的“先失败再通过”只针对 ①② 两条复现测试：修改前运行一次（记失败输出），修改后运行一次（通过），两次结果都写进实现报告与结果信封总结。

### 8.2 开发者命令（Feature 目录 `runtime/deployment.json`）

| 类别 | 命令 | 全量运行一次大致用时 |
|---|---|---|
| 准备 | `npm ci --no-audit --no-fund` | 约 30 秒（无缓存） |
| `staticAnalysis` | `npm run lint` | 约 15 秒 |
| `build` | `npm run build` | 约 10 秒 |
| `developerTests` | `npm run test:unit` | 约 25 秒 |
| `integrationTests` | `npm run test:integration`（需要 `AIDH_DEP_POSTGRES_*` 的 dev 实例） | 约 1.5 分钟（现状约 16 秒，加上故障恢复与 AC9 的等待、1,850 行同分数据） |
| `functionalTests` | `npm ci --no-audit --no-fund && npx playwright test -c e2e/playwright.config.ts e2e/leaderboard.spec.ts e2e/xiangqi-settlement.spec.ts e2e/xiangqi-online.spec.ts e2e/xiangqi-ai.spec.ts e2e/lobby.spec.ts`（对着 `AIDH_SERVICE_DEONGAME_URL`） | 约 4～5 分钟（排行榜用例要注册约 110 个账号；结算用例含两次 6～10 秒的等待） |

`functionalTests` 只列本次新增与受改动影响的用例文件（大厅页、象棋结果框）；其余老功能由平台执行的冒烟集覆盖，全量仍可用 `npm run test:e2e`。

## 9. 依赖与部署

- **依赖声明**（`docs/dependencies.json`）：仍只有 `postgres` 一项；形态（推荐 `container`，`postgres:17`）、接入字段、`realInstance`（dev、test 均为真实实例）、探测脚本 `scripts/probe/postgres.sh`、`sharing` 的隔离做法都不变。只改两段文字：`purpose` 增加“联机象棋每局结算记录（保证每局积分只计入一次）与象棋积分排行榜的只读查询”；`sharing.description` 的表清单增加 `xiangqi_game_settlements`。探测脚本已检查 public 模式的建表权限，新表与索引不需要新的权限。
- **应用机密**：`TEST_HOOKS_KEY` 不变（只在 test 环境、非必需），新的故障注入入口也用它。它留在依赖声明的 `secrets` 中而不是 `testIdentities`，因为服务本身要读到它才开放造数入口（`testIdentities` 不注入服务）；端到端用例与核验从同名的 `AIDH_SECRET_TEST_HOOKS_KEY` 读取（平台对 `functionalTests` 注入应用机密的 test 值）。
- **部署声明**（`docs/deployment.json`）：不改。仍是 1 个服务 `deongame`，`Dockerfile` 构建，端口 8080，健康检查 `/healthz`，对外，只能 1 个实例（内存状态，现状第 12 节）。`testIdentities` 仍为空：测试账号由用例经公开注册接口自建自删，不需要预置账号或令牌。
- **错误日志规则**：新增日志都用现有日志器（单行 JSON、小写 `level`、消息字段 `msg`），现有规则 `app-error-log`（`level ∈ {error, fatal}`，`messageField: msg`）已能识别，不新增规则：
  - `error` `xiangqi_settlement_failed`：联机对局第一次结算写库失败（将持续重试）。
  - `warn` `xiangqi_settlement_retry`：之后每次重试失败（不触发问题报告，避免故障期间每 5 秒报告一次）。
  - `info` `xiangqi_settlement_recovered`：重试成功。
  - `error` `xiangqi_settlement_lost`：服务退出或崩溃时仍未计入的对局（AC9），消息为“象棋对局积分未计入（服务退出前数据库仍不可用），请按 gameId 在 xiangqi_game_settlements 中核实后人工处理”。
  - `info` `test_xiangqi_settlement_fault`：测试环境调用故障注入入口。
  - 原来的 `settlement_failed`（象棋，3 次失败后）不再出现；德扑的同名日志不变。
- **迁移**：003 在服务启动时由现有 `migrate.ts` 自动执行，只新建表与索引，可直接在已有库上部署；回退到旧版本时旧代码不读这张表，不影响运行。
- 不加运行时依赖，不改 `Dockerfile`、`package.json`。

## 10. 安全与隐私（宪章“安全与隐私”）

- 排行榜接口需要登录，只返回用户名、积分、名次与“是否本人”，不返回 userId 或其他资料（FR-002、FR-014、意图假设 5）。
- 新日志只记房间号、对局标识、账号编号、尝试次数与错误摘要；不记用户名、口令、会话、Cookie、连接信息（FR-024）。现有日志器的敏感字段过滤继续生效。
- 数据库凭据仍只从注入的环境变量读取；代码、日志、测试与制品中不出现任何连接信息或机密值。
- 故障注入入口与其他造数入口一样，只在注入了 `TEST_HOOKS_KEY` 的环境存在，口令用常量时间比较（现状 7.3）；正式环境不注入，入口返回 404。
- 排行榜查询用参数化语句（`$1` 为会话中的 userId），没有来自请求的输入拼进 SQL。

## 11. 风险、待验证假设与自定事项

### 11.1 风险

| # | 风险 | 影响 | 处理 |
|---|---|---|---|
| R1 | **健康检查依赖数据库**：`/healthz` 在数据库不可用时返回 503（现状 5.3）。如果正式运行环境把它当作存活探针，数据库长时间不可用会让平台重启服务，“结算中”的对局就从 AC6 的情形变成 AC9 的情形（不计入、只记日志）。 | AC6 在“服务没有重启”的前提下仍成立；但实际效果取决于运行环境如何使用健康检查。 | 本计划不改 `/healthz`（现有部署定义不改，需求没有要求）。技术负责人如认为需要，可在批准时决定把 `/healthz` 改为只反映进程存活（另提或并入本次），这不改变产品行为。 |
| R2 | 端到端里的“数据库不可用”是造数入口在应用内模拟的（数据库本身真实），不是真的停掉测试库。 | 第 9 步核验看到的是模拟故障下的行为。 | 平台不允许用例停掉共享的依赖实例；用真实数据库报错的情形由集成测试④覆盖（真实 PostgreSQL 返回“表不存在”错误后恢复），两者合起来证明 AC6。 |
| R3 | 退出时“正在进行中的那一次写库”可能在写下 `xiangqi_settlement_lost` 之后才提交成功。 | 日志说未计入，实际已计入（只可能出现在毫秒级窗口内）。 | 日志消息写明“请按 gameId 在 xiangqi_game_settlements 中核实”；表中有该 `gameId` 的行即已计入。不为这个窗口另加机制。 |
| R4 | 进程被强制杀死（SIGKILL、内存耗尽）时来不及写 `xiangqi_settlement_lost`。 | AC9 的“一条 error 记录”此时只能是第一次失败时写的 `xiangqi_settlement_failed`（字段相同）。 | K4(a) 保证每个曾经失败的对局至少有这一条 error；运维以“有 failed、没有 recovered”识别。见 §11.3。 |
| R5 | 排行榜不截断同分（R2 已定）：极端情况下（例如几万个 1000 分账号都在第 100 名）一次响应会有几万行，页面渲染变慢。 | 规模大时打开排行榜变慢；现在没有获批准的人数上限或响应时间要求（规格“性能”一节）。 | 按规格全部列出。1,850 人同分（原型的示例规模）约 120 KB，在集成测试中验证；规模变大时另提需求再定分批显示。 |
| R6 | 排行榜每次请求对 `users` 全表计算 `RANK()`。 | 账号很多时查询变慢。 | 当前规模很小（现状“规模很小”）；加了 `xiangqi_score` 索引。没有性能要求，不提前优化。 |
| R7 | `e2e/leaderboard.spec.ts` 依赖“专用区间”里只有它自己的账号；如果中途失败而清理没执行，会留下高分 `t_` 账号，影响下一次运行的名次布置。 | 偶发的端到端失败。 | 每个用例开始时以“当前榜首积分 + 1000”为区间起点，残留账号只会更低；`afterEach` 中删除自建账号。 |

### 11.2 待验证假设

| # | 假设 | 依赖它的决定 | 验证不了时的后备 |
|---|---|---|---|
| H1 | 测试环境注入了 `AIDH_SECRET_TEST_HOOKS_KEY`（现状已声明为非必需的 test 机密）。 | 端到端 AC2～AC7 的布置与故障注入 | 没有时这些用例 `test.skip` 并写明原因，AC6、AC7 由集成测试①～⑥证明；第 9 步核验在 `asks` 中请技术负责人提供该机密 |
| H2 | 平台对 `functionalTests` 的 4 个 worker 并发不超出测试环境资源（排行榜用例一次注册约 110 个账号，scrypt 哈希占 CPU）。 | 端到端用时 | 注册改为每批 8 个并发；仍超时则把 `leaderboard.spec.ts` 的布置账号数降到 AC2 所需的最少（103 个） |

### 11.3 规格问题（供技术负责人判断是否退回规格）

- FR-024 / AC9 写的是“服务重启”时有一条 error 记录。进程被强制杀死时，应用无法在退出那一刻写日志；本计划以“第一次失败时就写一条带同样定位信息的 error”兜底（K4、R4）。这是对 FR-024 的实现方式说明，不改变规格的产品承诺；技术负责人如认为 AC9 要求的必须是退出时那一条，请在批准时指出。
- FR-008 的“很多时”没有给出数量。本计划在榜单多于 100 行（即与第 100 名同分的人使列表超出 100 行）时显示同分提示（自定事项 S1）。

### 11.4 实现中自定、规格未写明的事项（实现报告“实现中自定的事项”中需要再列出）

| # | 事项 | 理由 |
|---|---|---|
| S1 | 同分提示在 `entries` 多于 100 行时显示（`tailTie`） | FR-008 未给阈值；多于 100 行正是“已全部列出”需要解释的时候 |
| S2 | 选中德州扑克时点侧栏“查看象棋积分排行榜”，先切换到象棋再打开排行榜 | 原型侧栏链接一直可见；排行榜页签只在象棋下存在（FR-001） |
| S3 | 同分先后按用户名码点（`COLLATE "C"`），再按账号编号 | A-001；环境无关、可断言 |
| S4 | 排行榜“刷新”同时刷新顶栏与“我的战绩” | AC1“积分与顶栏相同”在同一时刻成立 |
| S5 | 结果框“结算中”说明在 `pending=true` 期间一直显示（不区分第一次写库进行中与失败后重试） | FR-020 原文；第一次写库在请求内完成且不提前推送，正常情况下玩家看不到这个状态 |
| S6 | 快照新增 `game.gameId`、`settlement.attempts` | 公开观察点（§7.3）与 AC9 日志对照 |
| S7 | 第一次结算失败写 error、之后写 warn、恢复写 info | 与德扑现有做法一致；保证强制杀死时也有 error 记录（R4） |
| S8 | 排行榜行的头像首字（原型样式）与前三名金银铜名次底色 | 原型第 2 轮画面；规格“按这类产品的惯例做” |

## 12. 拆分建议

不拆分。改动集中在一个服务内：1 个迁移、2 个新模块、象棋结算与大厅页面的局部修改，一次实现可以完成；两部分（A 排行榜、B 结算修复）按 §2.2 的顺序分步提交，B 在前（排行榜的 AC5 依赖修好的结算）。

## 13. 需要决定的事项

没有阻塞实现的事项。批准时请技术负责人留意 §11.1 R1（健康检查与数据库耦合）与 §11.3 两条规格说明；如无意见，按本计划执行。
