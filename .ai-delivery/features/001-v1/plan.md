# DeonGame V1 编码计划（验收退回后修订）

依据：意图第 5 版（AC1～AC17，意图假设 1～11）、规格 `spec.md`（本次改动的条款：FR-036、FR-040、FR-041、FR-044、FR-048、FR-060～FR-068、A-11～A-14、LF-010、LF-012～LF-017、AC12、AC15、AC16、AC17、AC21、AC24）、已批准原型第 5 轮（`prototype/`，提交 99f8936）、项目宪章。

**现状依据**：仓库中还没有 `.ai-delivery/system-current.md`，现状按仓库代码判断。现有接口契约在 `docs/api.md`；首版的架构决定（单服务、内存房间状态、长轮询、服务端判定规则、造数入口、日志规则等）写在首版编码计划中（提交 ac90e7e 中的本文件）。这些都**沿用，不在本计划中重写**。本计划只写这次改什么。

本次只做三件事（意图第 5 版，验收退回意见 admin 第 1～3 条）：

| # | 改动 | 规格 | 验收标准 |
|---|---|---|---|
| A | 德扑结算每手只记一次：结算写库加幂等键，并改为持续重试；补一条复现“重试导致重复记账”的测试 | FR-044、FR-048、A-11、LF-016 | AC16、AC23 |
| B | 德扑电脑玩家补位：房主加入、移除；电脑玩家自动行动；人数按真人加电脑合计；没有真人时牌桌关闭 | FR-010、FR-011、FR-015、FR-040、FR-041、FR-060～FR-068、A-12～A-14、LF-010、LF-014、LF-015、LF-017 | AC12、AC15、AC21、AC24（AC10、AC11 中有关电脑玩家的部分） |
| C | 象棋房间页的提示横幅移到标题行下方、占用正常版面，棋盘按剩余高度重新计算；短暂提示放到屏幕底部；德扑页横幅同样移到标题行下方 | FR-036、LF-006、LF-012、LF-013 | AC17 |

本计划随附写出（或修改）的非生产文件：

- `docs/dependencies.json`：只改 `postgres` 一项的 `purpose` 与 `sharing.description` 两段文字，写明新增的结算记录表。接入字段、形态、探测脚本都不变。
- `docs/deployment.json`：不改。服务、端口、健康检查、错误日志规则都沿用；新增的日志仍按现有的 `level`/`msg` 写法，见 §9。
- `.ai-delivery/features/001-v1/runtime/deployment.json`：命令不变，只在 §8.2 更新用时。

## 1. 关键决定

| # | 决定 | 理由（指回） |
|---|---|---|
| R1 | **每手结算用幂等键**：每手开始时生成一个随机的手标识 `handId`（UUID v4）。结算事务先把每名真人的结算记录写进新表 `poker_hand_settlements`（主键 `(hand_id, user_id)`，冲突时不写入），只有记录确实是本次新写入的，才改 `users.poker_chips`。同一 `handId` 不论重试多少次、并发几次，每人的账户筹码只变化一次。 | FR-048、AC16“写库已成功但未收到确认而重试时不再变化”。只有数据库里能留下“这一手已经记过”的事实，才能在“提交成功但确认丢失”时判断出已经记过。内存标记做不到这一点，因为失败时内存并不知道提交其实已经成功。 |
| R2 | **结算持续重试**：失败后按 0.2、0.4、0.8 … 秒退避重试，最长间隔 5 秒，直到成功，不设次数上限。每次重试用同一个 `handId`。确认计入之前，快照中 `settlementPending=true`，页面显示本手盈亏，账户筹码“结算后”显示“结算中…”。 | A-11“系统持续自动重试，直到这一手的盈亏确认计入；不会出现先多扣再改回”。首版重试 3 次就放弃，会留下“没计入”的一手，与 FR-048“恰好一次”不符。 |
| R3 | **象棋积分结算不改**，仍用首版的 3 次重试。 | 规格范围外边界写明“象棋积分结算同样保证每局只记一次：建议，未纳入”。本次不扩大范围，见风险 K4。 |
| R4 | **牌桌关闭时结算未结束这一手里已离桌的真人**：牌桌因最后一名真人离开而关闭时，如果有一手还在进行（只剩电脑玩家在打），就立即按同一 `handId` 结算已离桌真人的盈亏（等于其已投入额的负数）。电脑玩家之间不再继续打。 | FR-048“本手中途离桌……的真人玩家，这一手的盈亏同样恰好计入一次”。有电脑玩家后，真人离桌时这一手可能还没结束，而牌桌关闭会清掉定时器（FR-068）。离桌者已经弃牌，其盈亏在离桌时已经确定，提前结算不改变数值。 |
| R5 | **电脑玩家只存在于牌桌内存中**：座位记录区分真人与电脑（`kind`），电脑玩家没有账户，不写库，编号按本桌加入顺序递增（“电脑 1”“电脑 2”……，移除后编号不复用）。 | FR-061、FR-065、A-12；首版房间状态本来就只在内存中。 |
| R6 | **电脑玩家的决策函数只接收自己能看到的信息**：自己的底牌、已发出的公共牌、底池、需跟注额、可选动作范围。它拿不到牌桌、牌堆或别人的底牌。动作一律经与真人相同的 `act()` 校验。 | FR-043“任何途径都无法提前得知”（电脑玩家也不能）；FR-064“符合规则的行动”。 |
| R7 | **电脑玩家 1～3 秒内行动**：轮到电脑时排一个随机 1,000～3,000 毫秒的定时器，到时决策并行动。电脑玩家的回合不设 30 秒限时，快照中 `actionDeadline=null`。决策出错时（理论上不会）改为能过牌就过牌、否则弃牌，并写 `error` 日志。 | FR-064、AC24“1～3 秒内行动，不会超时”。 |
| R8 | **“真人玩家”按房间成员计**：牌桌在没有真人成员（已入座或未入座的真人）时关闭，沿用首版房间注册表“成员为空即关闭”的做法。离桌确认框在离开者是最后一名真人成员时，给出 FR-068 的提示。 | FR-015、FR-068、A-13。电脑玩家不是成员，所以不会阻止牌桌关闭，也不会成为房主。 |
| R9 | **象棋横幅放进正常版面**：`#banner` 移到 `<main>` 中房间标题行与状态行之间，去掉 `position: fixed`。横幅内容每次变化（出现、消失、换文字）后，都按棋盘上沿到可视区域底部的实际高度重新计算格宽并重画棋盘。去掉桌面宽度下格宽“至少 44 像素”的高度下限，只保留绝对下限 30 像素。 | FR-036、LF-006、LF-012。首版为了不挤占棋盘高度让横幅浮在上方，结果盖住了标题。按实际剩余高度计算，才能同时满足“不遮挡”和“一屏内”。 |
| R10 | **象棋页的短暂提示（toast）放到屏幕底部**（只改象棋页，其他页面不变）。 | FR-036“短暂提示显示在屏幕底部”。 |
| R11 | **测试环境造数入口新增一个“结算确认丢失”故障注入**（`POST /api/test/poker/{roomId}/settlement-fault`）：指定这张牌桌接下来 N 次结算事务在提交成功之后，由服务端当作失败处理并重试。和首版的造数入口一样，只在注入了 `TEST_HOOKS_KEY` 时存在。 | AC16 的情形（提交成功但确认丢失）在测试环境里无法自然出现，属于“罕见状态”。没有这个入口，端到端用例和第 9 步独立核验都无法在测试环境中复现它。这是为可测性增加的唯一能力。 |

## 2. 改哪些文件与顺序

### 2.1 文件清单

| 文件 | 新建/修改 | 改什么 |
|---|---|---|
| `src/db/migrations/002_poker_hand_settlements.sql` | 新建 | §3 的结算记录表 |
| `src/db/users.ts` | 修改 | `applyPokerDeltas` 改为 `settlePokerHand(db, { handId, roomId, handNo, entries }, opts?)`（§5.1），`opts.afterCommit` 只供故障注入使用；`tx()` 在 `COMMIT` 成功后调用 `afterCommit`。`settleXiangqi` 不改 |
| `src/poker/settlement.ts` | 新建 | `settleWithRetry`：按 R2 退避、持续重试；用 `Clock` 计时（单元测试可用假时钟）；记录尝试次数；按 §9 写日志 |
| `src/rooms/types.ts` | 修改 | `RoomHost.applyPokerDeltas` 改为 `settlePokerHand(input, opts?)`；`Timing` 增加 `botDelayMinMs`、`botDelayMaxMs`；`RoomSummary` 增加 `bots` |
| `src/rooms/registry.ts` | 修改 | 提供新的 `settlePokerHand`（直接调用 `db/users.ts`，**不再套 `withRetry`**，重试由 `settlement.ts` 负责）；象棋仍用 `withRetry` |
| `src/app.ts` | 修改 | `AppOptions` 增加 `botDelayMinMs`、`botDelayMaxMs`（只在测试代码中传入，正式值 1,000/3,000） |
| `src/poker/hand.ts` | 修改 | `SeatIn`、`HPlayer` 的 `userId` 改为 `number \| null`，增加 `botNo: number \| null`；`deltas()` 带上 `botNo`。规则不变 |
| `src/poker/bot.ts` | 新建 | 电脑玩家决策（§5.3） |
| `src/poker/table.ts` | 修改 | 座位区分真人与电脑；加入、移除电脑玩家；开局条件；电脑玩家行动定时器；`handId`；结算改用 `settleWithRetry`；`dispose()` 时按 R4 结算；快照与摘要增加字段（§4） |
| `src/poker/routes.ts` | 修改 | 新增 `POST /api/rooms/{id}/poker/bots`、`POST /api/rooms/{id}/poker/bots/remove` |
| `src/xiangqi/game.ts` | 修改 | `summary()` 返回 `bots: 0`（类型要求），其他不改 |
| `src/testhooks/routes.ts` | 修改 | 新增 `POST /api/test/poker/{roomId}/settlement-fault` |
| `web/poker.html` `web/poker.js` `web/poker.css` | 修改 | 横幅移到标题行下方；电脑玩家座位、加入与移除按钮、补位按钮、人数标签；移除确认框；最后一名真人离桌的提示；结算框写明手号、“只记一次”、电脑玩家说明、结算中状态（§6） |
| `web/lobby.html` `web/lobby.js` `web/lobby.css` | 修改 | 德扑卡片：电脑玩家座位圆点为蓝色、注明“其中电脑玩家 N 名”；开房间弹窗的德扑说明（LF-004、LF-015） |
| `web/xiangqi.html` `web/xiangqi.css` `web/xiangqi.js` | 修改 | 横幅位置与重算棋盘（R9）、底部短暂提示（R10）、求和相关横幅（§6.1） |
| `docs/api.md` | 修改 | 同步 §4、§7 的契约变化 |
| `test/unit/poker-bot.test.ts` | 新建 | §8.1 |
| `test/unit/poker-settlement-retry.test.ts` | 新建 | §8.1 |
| `test/unit/poker-table-bots.test.ts` | 新建 | 假时钟加假 `RoomHost` 测试牌桌：电脑玩家 1,000～3,000 毫秒内行动、不设 30 秒限时、加入与移除的时机、开局条件（§8.1 AC24、K6） |
| `test/unit/poker.test.ts` | 修改 | 含电脑玩家的手：每手 `Σdelta = 0` |
| `test/integration/helpers.ts` | 修改 | 增加 `faultyPool(pool)`：包装连接池，可设定“下一次涉及 `poker_chips` 的事务在 `COMMIT` 成功后抛错” |
| `test/integration/poker-settlement.test.ts` | 新建 | **复现测试**与幂等测试（§8.1） |
| `test/integration/poker-bots.test.ts` | 新建 | §8.1 |
| `e2e/poker-bots.spec.ts` | 新建 | §8.1 |
| `e2e/poker-settlement.spec.ts` | 新建 | §8.1 |
| `e2e/xiangqi-banner.spec.ts` | 新建 | §8.1 |
| `e2e/support/api.ts` | 修改 | 增加加入/移除电脑玩家、故障注入、取快照等辅助函数 |
| `e2e/poker.spec.ts` | 修改 | 只改“牌桌已满”弹窗文字的断言（文字改为含“真人与电脑玩家合计”）；其他断言不动 |
| `e2e/xiangqi-online.spec.ts` | 修改 | （实现时补列）“求和被拒后继续……”用例中“对手拒绝了求和”的断言位置从 `#toast` 改为 `#banner`（§5.4 按 FR-036 改为横幅）；其他断言不动 |
| `test/integration/poker.test.ts` | 修改 | （实现时补列）只改“最多 9 人入座”用例中 `ROOM_FULL` 的 `message` 断言为 §4.1 的新文字；其他断言不动 |

不改：持续集成、`Dockerfile`、`package.json` 的依赖与脚本、`docs/deployment.json`、探测脚本、象棋规则与电脑对手、账号与大厅的其他接口。

### 2.2 实现顺序（每步先写会失败的测试，再实现；每步完成后在本地提交一次）

| 步 | 内容 | 先写的测试 | 验收标准 |
|---|---|---|---|
| 1 | **复现缺陷**：先写 `poker-settlement.test.ts` 的复现用例和 `faultyPool`，在**未修改的代码**上运行，确认它失败（账户筹码变化了两倍的盈亏），并把失败输出摘要记进实现报告 | 复现用例 | AC16 |
| 2 | 结算幂等：迁移 002、`settlePokerHand`、`settleWithRetry`、牌桌接入 `handId`、`dispose()` 时结算（R4）、故障注入入口 | 复现用例转为通过；幂等、并发、持续重试单元测试 | AC16、AC23 |
| 3 | `hand.ts` 支持电脑座位；`bot.ts` 决策 | `poker-bot.test.ts`、`poker.test.ts` 增补 | AC15（规则部分） |
| 4 | 牌桌控制与接口：加入、移除、开局条件、电脑行动定时器、关闭、快照与摘要字段 | `poker-bots.test.ts` | AC12、AC15、AC21、AC24 |
| 5 | 德扑页与大厅页界面（含横幅移到标题行下方、结算框） | `poker-bots.spec.ts`、`poker-settlement.spec.ts` | AC15、AC16、AC24，LF-010、LF-013～LF-017 |
| 6 | 象棋横幅与短暂提示 | `xiangqi-banner.spec.ts` | AC17，LF-006、LF-012 |
| 7 | 全量回归：单元、集成测试，以及在本地启动的服务上跑全部端到端用例（含首版用例）；在 1280×720、390×844 下截图，对照原型第 5 轮核对 LF-010、LF-012～LF-017 | — | 全部 |

第 1 步必须在其他改动之前完成，这样复现测试“在旧代码上失败”有据可查（技能 tdd）。

## 3. 数据模型

### 3.1 新表（`src/db/migrations/002_poker_hand_settlements.sql`）

```sql
CREATE TABLE poker_hand_settlements (
  hand_id       UUID        NOT NULL,                 -- 每手开始时由服务生成（crypto.randomUUID），同一手的所有重试共用
  user_id       BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id       TEXT        NOT NULL,                 -- 牌桌房间号（只用于排查，房间号会复用，不参与唯一性）
  hand_no       INTEGER     NOT NULL,                 -- 本桌手号（与页面“第 N 手”一致）
  delta         BIGINT      NOT NULL,                 -- 本手盈亏
  chips_before  BIGINT      NOT NULL,                 -- 计入前的账户筹码
  chips_after   BIGINT      NOT NULL,                 -- 计入后的账户筹码 = chips_before + delta
  settled_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (hand_id, user_id)
);
```

- 每名真人玩家每手一行。电脑玩家没有账户，不写入。
- 表只给结算幂等用，不对外提供查询接口。对局记录与回放属于意图范围外。
- `users`、`sessions` 表不变。`users.poker_chips` 仍是账户筹码的唯一来源，`/api/me`、顶栏、大厅都从它读取。
- 删除测试账号时（造数入口），这些行随 `ON DELETE CASCADE` 一起删除。

### 3.2 结算事务（`settlePokerHand`，一次事务）

输入：`{ handId: string(UUID), roomId: string, handNo: number, entries: { userId: number, delta: number }[] }`（只含真人）。

按 `userId` 升序，对每一项执行：

1. `SELECT poker_chips FROM users WHERE id = $1 FOR UPDATE`：账号不存在（已被删除）就跳过。
2. `INSERT INTO poker_hand_settlements(hand_id, user_id, room_id, hand_no, delta, chips_before, chips_after) VALUES (…, before, before + delta) ON CONFLICT (hand_id, user_id) DO NOTHING`。
3. 插入了 1 行时，执行 `UPDATE users SET poker_chips = before + delta WHERE id = $1`，返回 `{ before, after, alreadyApplied: false }`。插入了 0 行时（这一手已经记过），不改 `users`，读出已有记录的 `chips_before`、`chips_after`，返回 `{ alreadyApplied: true }`。

`COMMIT` 成功后返回 `BalanceEntry[]`（字段与首版相同：`userId`、`username`、`before`、`after`、`delta`）。并发的两次同 `handId` 结算会在第 1 步的行锁上排队，后到的一次在第 2 步看到冲突，不重复计入。

### 3.3 内存中的牌桌状态（`src/poker/table.ts`）

```
SeatPlayer =
  | { kind: 'human', userId: number, stack: number, waitingNextHand: boolean, timeoutStreak: number }
  | { kind: 'bot',   botNo: number,  stack: number, waitingNextHand: boolean, removing: boolean }
PokerTable 新增：nextBotNo（从 1 起递增）、handId（当前一手）、settlement: { handId, attempts, pending, applied } | null、
                settlementFault（剩余的“确认丢失”注入次数，只由造数入口设置）
```

## 4. 接口契约（只列变化；其余见 `docs/api.md`）

实现时把本节同步写进 `docs/api.md`。只新增接口和字段，已有字段的含义不变；唯一改变的是 `hand.result.deltas` 不再包含电脑玩家（首版也没有电脑玩家）。

### 4.1 新增错误码

| HTTP | code | 何时 |
|---|---|---|
| 403 | `NOT_OWNER` | 非房主加入或移除电脑玩家，`message`：“只有房主可以加入或移除电脑玩家” |
| 404 | `BOT_NOT_FOUND` | 要移除的座位上没有电脑玩家 |

`ROOM_FULL`（409）沿用，`message` 改为“牌桌已坐满 9 人（真人与电脑玩家合计）”。真人入座、真人加入、加入电脑玩家三处共用。

### 4.2 新增接口

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/rooms/{id}/poker/bots` | `{ seat?: 0…8 }`（省略时取座位号最小的空位） | 201 `{ version, seat, botNo, name: "电脑 N" }`。没有进行中的一手时立即计入在座人数（满 2 人且至少 1 名真人在座，就按首版规则 5 秒后开局，FR-063）。有进行中的一手时 `waitingNextHand=true`，从下一手开始参与 | 403 `NOT_IN_ROOM`/`NOT_OWNER`；409 `ROOM_FULL`/`SEAT_TAKEN`；400 `BAD_REQUEST`（座位号不合法） |
| `POST /api/rooms/{id}/poker/bots/remove` | `{ seat: 0…8 }` | 200 `{ version, removed: "now" \| "after_hand" }`。这名电脑玩家不在进行中的一手里时立即离座（`now`）；在里面时标记 `removing=true`，打完这一手后离座（`after_hand`，FR-067）。对已标记的电脑玩家重复调用，同样返回 `after_hand` | 403 `NOT_IN_ROOM`/`NOT_OWNER`；404 `BOT_NOT_FOUND`；400 `BAD_REQUEST` |

两个接口都按首版通用约定执行：必须是 JSON，校验 Origin，必须已登录。

### 4.3 `PokerSnapshot` 的变化（`GET /api/rooms/{id}/state`）

```
"me":     { …首版字段, "isOwner": boolean },                        // 新增：页面据此显示加入/移除电脑玩家的按钮
"counts": { "seated": number, "bots": number, "humanMembers": number },  // 新增：在座人数（含电脑）、其中电脑数、房间里的真人成员数
"seats": [ { "seat", "player": null | {
    "kind": "human" | "bot",                                        // 新增
    "userId": number | null,                                        // 电脑玩家为 null
    "botNo": number | null,                                         // 新增；真人为 null
    "username": string,                                             // 电脑玩家为 "电脑 N"
    "removing": boolean,                                            // 新增；电脑玩家已被移除、打完本手后离座
    …其余首版字段不变（电脑玩家 connected 恒为 true，timeoutStreak 恒为 0，isOwner 恒为 false） } } ],
"hand": null | {
    …首版字段,
    "withBots": boolean,                                            // 新增：本手有电脑玩家参与（结算框说明用，FR-066）
    "actionDeadline": number | null,                                // 轮到电脑玩家时为 null（R7）
    "result": null | {
      "pots": …首版,
      "deltas": [ { "userId", "username", "before", "after", "delta", "applied" } ],   // 只含真人；applied=true 后 before/after 为数据库确认值
      "settlementPending": boolean,                                 // 首版已有：仍在写库或重试中
      "settlementAttempts": number } }                              // 新增：本手结算已尝试写库的次数（≥1），公开观察点
```

- 他人底牌规则不变：电脑玩家的底牌与真人一样，只在摊牌亮出后出现在 `shown`，弃牌后从不出现（FR-043）。
- 日志 `hand.log` 中的手号行“第 N 手”沿用；电脑玩家入座、离座各写一行，例如“电脑 1 入座（电脑玩家，每手按 1,000 参与）”“电脑 2 打完本手后离座”。

### 4.4 `RoomSummary` 的变化（`GET /api/rooms`）

- 新增 `bots: number`（德扑为在座电脑玩家数，象棋恒为 0）。
- `players` 为在座人数（真人加电脑），`status`、`joinable` 按它计算：`players ≥ 9` 时为 `full`，`joinable=false`。计算规则与首版相同，只是在座人数含电脑玩家（FR-010、FR-011）。

### 4.5 牌桌规则的变化（服务端，`table.ts`）

- 开新一手的条件（FR-041）：在座人数 ≥ 2，**且至少 1 名真人在座**（掉线中的真人算在座，A-13）。条件满足时按首版规则 5 秒后开始；到时不满足就回到 `waiting`。
- 每手开始时：电脑玩家的桌上筹码重置为 1,000（FR-065）；真人桌上筹码为 0 时自动再带入（首版 FR-045，不变）；标记 `removing` 的电脑玩家此前已在上一手结束时离座。
- 每手结束时（顺序）：(1) 桌上筹码回写座位；(2) 启动结算（R1、R2），只含真人；(3) 移走 `removing` 的电脑玩家；(4) 首版的连续 2 手超时自动离桌；(5) 安排下一手。
- 最后一名真人成员离开房间时，由首版注册表关闭房间。关闭时 `dispose()` 清掉所有定时器（含电脑玩家行动定时器）；有进行中的一手时，按 R4 立即结算这一手中真人的盈亏（同一 `handId`）。

## 5. 实现要点

### 5.1 结算幂等与重试（A：FR-044、FR-048、A-11）

- `table.ts` 在 `startNextHand()` 中生成 `handId = randomUUID()`，与 `handNo` 一起保存。
- `onHandEnd()`：`entries` 取 `hand.result.deltas` 中 `userId !== null` 的项（只含真人），然后调用 `settleWithRetry({ handId, roomId, handNo, entries })`。这一手的 `settlement` 状态先置为 `{ pending: true, attempts: 0 }`，每次尝试写库前 `attempts++` 并推送新快照。成功后用数据库返回的 `before/after` 填 `deltas`，`applied=true`，`pending=false`，再用 `host.updateUserInfo` 更新顶栏缓存。
- `settleWithRetry(fn, clock)`：第 k 次失败后等待 `min(200 × 2^(k−1), 5000)` 毫秒再试，直到成功；不设次数上限。房间被关闭后也继续重试，直到成功，因为结算不依附于房间。进程退出时停止（见风险 K3）。
- 故障注入（R11）：牌桌的 `settlementFault > 0` 时，本次尝试传 `opts.afterCommit = () => { throw new Error('simulated ack loss') }`，并把 `settlementFault` 减 1。`tx()` 在 `COMMIT` 返回之后调用它，模拟“提交已成功、调用方收到失败”。正常运行时 `settlementFault` 恒为 0，不传该参数。
- `dispose()`（R4）：如果 `hand && !hand.result`，就对这一手中 `left=true` 的真人，以 `delta = −committed` 调用同一个 `settleWithRetry`（同一 `handId`）。按 R8，关闭时房间里已没有真人成员，所以这一手中的真人都已离桌。
- 象棋：`registry.ts` 中的 `settleXiangqi` 照旧用 `withRetry`（R3）。

### 5.2 电脑玩家的加入、移除与行动（B：FR-060～FR-068）

- `addBot(uid, seat?)`：`uid !== ownerId` 时抛 `NOT_OWNER`；在座人数 ≥ 9 时抛 `ROOM_FULL`；指定的座位有人时抛 `SEAT_TAKEN`。成功后把 `{ kind:'bot', botNo: nextBotNo++, stack: 1000, waitingNextHand: handActive(), removing: false }` 放进座位，写一行本手记录，调用 `maybeScheduleNext()`，推送新快照。
- `removeBot(uid, seat)`：先检查房主，再找这个座位上的电脑玩家；不在进行中的一手里时立即清空座位（`seated < 2` 或没有真人在座时取消下一手）；在里面时只置 `removing=true`。
- `maybeScheduleNext()` 与 `startNextHand()` 的条件改为 §4.5 的“≥ 2 人且至少 1 名真人在座”。
- 行动调度：`armActionTimer()` 发现 `toAct` 是电脑座位时，不设 30 秒限时（`actionDeadline=null`），改排一个随机延时 `randomInt(botDelayMinMs, botDelayMaxMs + 1)` 的定时器。定时器到点后检查 `handNo` 与 `actionSeq` 没变，就调用 `decideBot(view)`，再经 `act()` 执行。如果 `act()` 抛错（不应发生），改为能过牌就过牌、否则弃牌，并写 `error` 日志（事件 `poker_bot_error`）。
- 真人行动、超时、离桌的处理不变，`timeoutStreak` 只对真人计。

### 5.3 电脑玩家决策（`src/poker/bot.ts`，FR-064，一种策略水平）

```
decideBot(view: { hole: [string,string], board: string[], phase, pot: number, toCall: number, stack: number,
                  bigBlind: number, options: Options }, rnd = Math.random): { action: ActionKind, amount?: number }
```

- 牌力：翻牌前按底牌打分（对子、同花、连张、高张），分为强、中、弱三档；翻牌后用 `best7(hole + board)` 的牌型类别分档：两对及以上为强，一对为中，高牌为弱。
- 动作：
  - 强牌：可以下注就下注，可以加注就加注，金额约为底池的 1/2～1 倍，并限制在 `[minRaiseTo, maxRaiseTo]` 内；不能下注或加注时跟注。
  - 中等牌：可以过牌就过牌；需跟注额不超过底池的一半时跟注，否则弃牌。
  - 弱牌：可以过牌就过牌；需跟注额不超过 2 个大盲时，以 30% 的概率跟注，否则弃牌；能免费下注时有 10% 的概率按最小额诈唬。
  - 算出的金额等于 `maxRaiseTo` 时用 `allin`。
- 只用 `view` 中的信息（R6）；`rnd` 可注入，便于单元测试固定结果。
- 不追求打得好：意图假设 6 和规格 FR-064 只要求一种策略水平，并且行动符合规则。

### 5.4 象棋横幅（C：FR-036、LF-006、LF-012）

- `web/xiangqi.html`：删除 `<body>` 下的 `#banner`；在 `<main>` 中 `.roomhead` 之后、`#status` 之前放 `<div id="banner" class="xq-banner" role="region" aria-label="提示"></div>`。
- `web/xiangqi.css`：删除 `#banner { position: fixed … }` 那两条规则；增加原型第 5 轮 `xiangqi.html` 中的 `.xq-banner` 样式（空时 `display:none`，`.alert` 内为弹性布局，按钮靠右；窄屏下按钮换到下一行、字号 12）。在本页把 `.toast` 改为 `top:auto; bottom:22px`。
- `web/xiangqi.js`：
  - `banner(kind, nodes)` 在内容变化后调用 `relayout()`，即 `computeSize(); drawGrid(); renderBoard();`。内容与上次相同时不重画，避免每 250 毫秒的倒计时导致闪烁。倒计时数字只更新 `[data-countdown]`，不重建横幅。
  - `computeSize()`：`hLimit = (innerHeight − 棋盘上沿 − 8) / 10.6`；`CELL = max(30, floor(min(84, 可用宽度 / 9.6, hLimit)))`，去掉首版“桌面至少 44”的下限（R9）。`resize` 事件在宽度或高度变化时都重算（首版只看宽度）。
  - 横幅内容（文字沿用原型第 5 轮）：对手求和时显示“🤝 对手 {名} 请求和棋。同意后对局结束，双方积分不变。”和按钮“同意和棋”“拒绝”；自己求和后显示“🤝 已向对手发出求和，等待对方回应…”；对手拒绝时显示“对手拒绝了求和，对局继续。”和按钮“知道了”（首版用短暂提示，现在改为横幅，与 FR-036 一致）；即将超时、对手掉线、对手已重新连接、自己回到对局的横幅沿用首版文字。
  - “还没轮到你走”、走法不对、只能走自己的棋子等提示仍用 `DG.toast`，按上面的样式显示在屏幕底部。
- `web/poker.html`、`web/poker.css`：`#banner` 同样移到 `<main>` 中 `.roomhead` 之后、`#table` 之前（LF-013）。德扑牌桌按宽度计算大小，与高度无关，不需要重算。

## 6. 界面

以原型第 5 轮为准（`prototype/poker.html`、`poker.js`、`lobby.html`、`xiangqi.html`）。首版已有的页面结构不改，只增加或调整下面的元素。

### 6.1 德扑页（LF-010、LF-013、LF-014、LF-016、LF-017）

- 标题行：人数标签为“x/9 人”，有电脑玩家时加“ · 含电脑 N”。房主另有按钮“🤖 加入电脑玩家”，坐满 9 人时禁用，提示文字为“已坐满 9 人”。横幅在标题行下方。
- 座位：电脑座位加类名 `bot`（蓝色边框），名字为“🤖 电脑 N”，副标签为“电脑玩家”；`removing` 时副标签为“本手结束后离座”；轮到它时显示“思考中…”，不显示倒计时条。房主视角下，电脑座位左上角有“×”按钮。空座位上：房主看到“＋ 电脑玩家”按钮；还没入座的真人看到首版的“坐这里”；房主自己还没入座时两个按钮都有。
- 中央：在座人数 < 2 时显示“至少 2 人入座才会开始发牌（当前 x/9，含电脑玩家）”；房主看到时，另有“🤖 加入电脑玩家补位”按钮。
- 移除确认框 `mBotRm`：有进行中的一手且这名电脑玩家在其中时，写“电脑 N 会把这一手打完，本手结束后离座。”；否则写“电脑 N 将立即离座。”。按钮为“取消”“移除”。
- 离桌确认框：`counts.humanMembers === 1` 时，另加一段提示“你是桌上最后一名真人玩家。离开后牌桌关闭，桌上的电脑玩家一并移出，大厅不再显示这张牌桌。”（FR-068）；有电脑玩家时提示中带上数量。
- “牌桌已满”弹窗：文字为“这张牌桌已经坐满 9 人（真人与电脑玩家合计），无法入座。”
- 结算框：标题为“第 N 手结算”（首版已有）。框内增加一行“每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。”。`hand.withBots` 时再加一行“和电脑玩家的输赢照常计入你的账户筹码；电脑玩家没有账户，每手按 1,000 参与。”。`settlementPending` 时也弹出结算框，“账户筹码”一行显示“{before} → 结算中…（自动重试中）”，等 `applied` 后更新为确认后的数值（A-11）。去掉首版“结算暂未完成，请稍后在顶栏查看”的提示，因为现在会持续重试。

### 6.2 大厅（LF-004、LF-015）

- 德扑房间卡片：座位圆点前 `players − bots` 个为真人色，接着 `bots` 个为蓝色（`i.bot`）；`bots > 0` 时人数旁注明“其中电脑玩家 N 名”。
- 游戏卡片与开房间弹窗：德扑小字改为“2～9 人 · 可加电脑补位”。德扑设置行改为“座位数：9（真人与电脑合计，至少 2 人入座开始）”，并增加一行“电脑玩家：进桌后由房主加入或移除”。

### 6.3 关键控件的无障碍角色与可见名称（端到端用例与核验按此定位；首版已有的不变）

| 控件 | 角色 | 可见名称 / 无障碍名称 |
|---|---|---|
| 标题行加入电脑玩家 | `button` | “🤖 加入电脑玩家”（`aria-label`：“加入电脑玩家”） |
| 中央补位按钮 | `button` | “🤖 加入电脑玩家补位”（`aria-label`：“加入电脑玩家补位”） |
| 空座位加电脑 | `button` | “＋ 电脑玩家”（`aria-label`：“在座位 {n} 加入电脑玩家”，n 为 1～9） |
| 电脑座位 | `region` | `aria-label`：“座位 {n} · 电脑 {N}” |
| 移除电脑玩家 | `button` | “×”（`aria-label`：“移除 电脑 {N}”） |
| 移除确认框 | `dialog` | `aria-label`：“移除电脑玩家”；按钮“取消”“移除” |
| 结算框中的“只记一次”说明 | 文本 | `data-testid="settle-once-note"` |
| 结算框中的账户筹码 | 文本 | `data-testid="settle-account"`（首版已有） |
| 象棋横幅区域 | `region` | `aria-label`：“提示”（`#banner`） |
| 象棋房间标题 / 房间号 | 文本 | `#roomTitle`、`#roomNo`（首版已有） |
| 对手求和横幅按钮 | `button` | “同意和棋”“拒绝” |
| 对手拒绝横幅按钮 | `button` | “知道了” |
| 象棋底部短暂提示 | `status` | `#toast`（首版已有，位置改到底部） |

## 7. 可测性约定

### 7.1 接口契约位置

`docs/api.md`。本次在其中增补 §4 与 §7.2 的内容。

### 7.2 造数与清理

- 默认仍走公开接口：账号经注册接口自建，牌桌经开房间接口自建，电脑玩家经 §4.2 的公开接口加入，结束时离开房间并用首版造数入口删除 `t_` 账号。电脑玩家随牌桌关闭一并移出，不需要单独清理。
- 首版已有的只在测试环境开放的造数入口沿用（固定牌序与庄家位、缩短当前行动限时、设定账户筹码等）。固定牌序对含电脑玩家的手同样有效：电脑玩家按座位顺序拿牌，与真人相同。
- **新增一个只在测试环境开放的入口**（R11；条件与首版相同：注入了 `TEST_HOOKS_KEY`，并且请求头 `X-Test-Hooks-Key` 相同，否则 404 `NOT_FOUND`）：

| 方法与路径 | 请求 | 作用 | 用于 |
|---|---|---|---|
| `POST /api/test/poker/{roomId}/settlement-fault` | `{ ackLoss: 1…5 }` | 这张牌桌接下来 `ackLoss` 次结算写库在提交成功之后被当作失败处理，然后按 R2 重试 | AC16（在测试环境复现“已提交但没收到确认”的重试） |

响应 200 `{ ok: true, ackLoss }`；房间不存在时 404 `ROOM_NOT_FOUND`；不是德扑牌桌或 `ackLoss` 不合法时 400 `BAD_REQUEST`。

### 7.3 公开观察点（本次新增或含义扩展的）

| 状态 | 从哪里读 | 取值 |
|---|---|---|
| 结算是否确认计入、尝试了几次 | `GET /api/rooms/{id}/state` 的 `room.hand.result.settlementPending`、`settlementAttempts`、`deltas[].applied/before/after` | `true`/`false`；整数 ≥ 1 |
| 账户筹码（只记一次后的数值） | `GET /api/me` 的 `user.pokerChips`（首版已有） | 整数，可为负 |
| 座位是真人还是电脑、是否待离座 | `room.seats[].player.kind`、`botNo`、`removing` | `human`/`bot` |
| 在座人数、电脑数、真人成员数 | `room.counts.seated/bots/humanMembers`；大厅 `GET /api/rooms` 的 `players`、`bots`、`status` | 整数；`waiting`/`open`/`full` |
| 当前是不是房主 | `room.me.isOwner` | `true`/`false` |
| 本手有没有电脑玩家 | `room.hand.withBots` | `true`/`false` |
| 电脑玩家行动 | `room.hand.toActSeat` 指向电脑座位时 `actionDeadline=null`；行动后 `actionSeq` 加 1，`seats[].player.lastAction` 更新 | 首版取值 |
| 牌桌已关闭 | 大厅列表中不再出现；`GET /api/rooms/{id}/state` 返回 404 `ROOM_NOT_FOUND` | — |

### 7.4 端到端用例怎么运行

沿用首版：Playwright 1.65.1 + 预装 Chromium；`baseURL` 取 `AIDH_SERVICE_DEONGAME_URL`，造数口令取 `AIDH_SECRET_TEST_HOOKS_KEY`；每个用例自建账号与牌桌，互不依赖。`npm run test:e2e` 运行全部；单个文件如 `npx playwright test -c e2e/playwright.config.ts e2e/poker-bots.spec.ts`。新用例按需在用例内设置视口（`test.use({ viewport })`），不改全局配置。

## 8. 怎么证明做对

### 8.1 验收标准与测试对照（只列本次新增或修改的测试；首版的测试全部保留并要继续通过）

| 验收标准 | 单元测试（`test/unit`） | 集成测试（`test/integration`，真实 PostgreSQL dev 实例） | 端到端用例（`e2e/`，对着测试环境） |
|---|---|---|---|
| **AC16** 每手只记一次 | `poker-settlement-retry.test.ts`：假时钟下 `settleWithRetry` 连续失败 3 次后成功，尝试 4 次，间隔依次为 200、400、800 毫秒；失败期间 `pending=true`；超过 5 秒的间隔封顶 | `poker-settlement.test.ts`：<br>① **复现测试**：用 `faultyPool` 启动服务，设定“下一次涉及 `poker_chips` 的事务提交后抛错”。两名真人打一手（一人弃牌），等结算完成后，`/api/me` 中两人的 `pokerChips` 分别恰好等于 `0 + delta`。**这条在首版代码上失败**（变成 `2 × delta`），第 1 步要确认并记录。<br>② 同一 `handId` 直接调用 `settlePokerHand` 两次：第二次返回相同的 `before/after`，`users.poker_chips` 不变，表中每人只有一行。<br>③ 同一 `handId` 并发调用两次（`Promise.all`）：账户只变化一次。<br>④ 故障注入入口 `ackLoss: 2`：`settlementAttempts` = 3，账户只变化一次。<br>⑤ 真人在一手中途离桌、只剩电脑玩家时最后一名真人离开、牌桌关闭（R4）：离桌者的账户恰好减去已投入额一次 | `poker-settlement.spec.ts`：开牌桌，两名真人入座，用 `settlement-fault` 设 `ackLoss: 1`；打一手到结束后，结算框显示“只记一次”说明，账户一行先显示“结算中…”或直接显示确认值；等 `settlementAttempts ≥ 2` 且 `settlementPending=false` 后，`/api/me` 与顶栏的账户筹码等于入局前加本手盈亏；再等 6 秒，数值不变 |
| **AC15** 一名真人加电脑补位、能开局、电脑行动到结算 | `poker-bot.test.ts`：随机生成 5,000 个局面，`decideBot` 的输出都能被 `act()` 接受；只有电脑玩家参与的 2～9 人局自动打 2,000 手，每手都能结束，并且 `Σdelta = 0`；`decideBot` 的参数类型中没有别人的底牌和牌堆（类型检查保证），并断言传入的 `view` 只含自己的两张底牌与公共牌 | `poker-bots.test.ts`（电脑延时设为 50～100 毫秒，手间隔 200 毫秒）：房主一人入座，加 1 名电脑后按间隔开局；电脑轮到时 `actionDeadline=null`，在延时窗口内行动；一手打到 `result`；房主账户变化等于其本手 delta；他人快照中看不到电脑底牌（摊牌前 `shown` 中没有电脑座位） | `poker-bots.spec.ts`：房主入座后点“🤖 加入电脑玩家补位”，人数标签变为“2/9 人 · 含电脑 1”，座位显示“🤖 电脑 1”；约 5 秒后发牌；轮到电脑时 1～3 秒内行动（记录 `toActSeat` 指向电脑到 `actionSeq` 变化的间隔，断言 ≤ 3.5 秒，测量误差见 K6）；房主跟注或过牌直到结算，结算框出现电脑玩家说明，顶栏账户筹码等于结算后数值 |
| **AC12** 最多 9 人（含电脑）、满后不能入座或加电脑、至少 2 人开局 | — | 房主加 8 名电脑后：再加电脑返回 409 `ROOM_FULL`；第 2 名真人 `join` 返回 409 `ROOM_FULL`；大厅中 `status=full`、`bots=8`；只有房主加 0 名电脑时不开局 | `poker-bots.spec.ts`：房主入座并加 8 名电脑，“加入电脑玩家”按钮禁用，空位上没有“＋ 电脑玩家”；第二名玩家在大厅看到这张牌桌“人数已满”并且没有入座按钮；直接打开牌桌页时看到“牌桌已满（真人与电脑玩家合计）” |
| **AC24** 权限、加入与移除时机、让位、关闭 | `poker-table-bots.test.ts`（假时钟）：电脑在 999 毫秒时未行动、3,000 毫秒时已行动；电脑回合 `actionDeadline=null`，推进 60 秒也不会超时弃牌；只有电脑在座（房主未入座）时不开局；一手中移除的电脑本手结束后离座 | 非房主调用加入或移除返回 403 `NOT_OWNER`；一手进行中加入的电脑 `waitingNextHand=true`，下一手才拿牌；一手进行中移除的电脑返回 `after_hand`，这一手照常行动，结束后座位变空；满 9 人时电脑不自动让位，移除一名后真人可以入座；最后一名真人离开后 `/api/rooms` 中没有这张牌桌，状态接口返回 404 | `poker-bots.spec.ts`：非房主页面上没有加入或移除按钮；牌局中点“×”时确认框写着“打完这一手”，本手结束后座位变空；房主离桌时确认框写着“你是桌上最后一名真人玩家……”，确认后回到大厅，刷新后列表中没有这张牌桌 |
| AC21（房间列表含电脑） | — | `RoomSummary.players` 含电脑，`bots` 正确 | `poker-bots.spec.ts`：大厅卡片注明“其中电脑玩家 N 名”，蓝色圆点个数为 N |
| AC10、AC11（含电脑的手） | `poker.test.ts`：含电脑座位的手，盲注、发牌顺序、分池与只有真人时相同 | 指定牌序，房主与 1 名电脑打到摊牌：分池正确，房主账户按盈亏计入一次 | 由 `poker-bots.spec.ts` 的“打到结算”覆盖 |
| **AC17** 象棋横幅不遮挡、棋盘一屏内 | — | — | `xiangqi-banner.spec.ts`：视口 1280×720 与 390×844 各跑一遍，依次造出“对手求和”“已发出求和”“对手拒绝”“即将超时”（用造数入口设 `msFromNow: 9000`）“对手掉线”（关闭对手页面，等横幅出现，最多 15 秒）“自己回到对局”（重新加载页面）。每种横幅出现时断言：横幅可见；`#roomTitle`、`#roomNo` 的矩形与横幅矩形不相交，并且 `elementFromPoint`（取它们的中心点）命中它们自身；棋盘第 0 行和第 9 行的落点 `[role=gridcell]` 的矩形都在 `[0, innerHeight]` 内，`scrollY = 0`。另外在没轮到自己时点自己的棋子，断言短暂提示的矩形在棋盘上沿以下并靠近视口底部，不与标题行相交 |
| LF-010、LF-013～LF-017 | — | — | 第 7 步在本地截图对照原型第 5 轮核对（电脑座位、补位按钮、人数标签、移除确认框、最后一名真人离桌确认框、结算框文字、德扑横幅位置），截图不入库；第 9 步核验按原型判定 |

### 8.2 开发者命令（Feature 目录 `runtime/deployment.json`，命令不变）

| 类别 | 命令 | 全量运行一次大致用时 |
|---|---|---|
| 准备 | `npm ci --no-audit --no-fund` | 约 30 秒 |
| `staticAnalysis` | `npm run lint` | 约 15 秒 |
| `build` | `npm run build` | 约 10 秒 |
| `developerTests` | `npm run test:unit` | 约 45 秒（首版约 30 秒，加上电脑玩家自对弈 2,000 手） |
| `integrationTests` | `npm run test:integration`（需要 `AIDH_DEP_POSTGRES_*` 的 dev 实例；临时模式 `it_<随机>`，测完删除） | 约 90 秒 |
| `functionalTests` | `npm ci --no-audit --no-fund && npm run test:e2e`（对着 `AIDH_SERVICE_DEONGAME_URL`） | 约 9～11 分钟（首版 6～8 分钟，加上电脑玩家、结算、象棋横幅三组用例；两种视口下的横幅用例要等对手掉线，各约 20 秒） |

## 9. 依赖与部署

- **依赖声明**（`docs/dependencies.json`）：仍只有 `postgres` 一项，形态、接入字段、探测脚本、`realInstance` 都不变。只改两段文字：`purpose` 增加“德扑每手结算记录（保证每手盈亏只计入一次）”；`sharing.description` 的表清单增加 `poker_hand_settlements`。应用机密 `TEST_HOOKS_KEY` 不变，新的故障注入入口也用它。
- **部署声明**（`docs/deployment.json`）：不改。仍是 1 个服务 `deongame`，端口 8080，健康检查 `/healthz`，对外。`testIdentities` 仍为空：测试账号由用例经公开注册接口自建自删。
- **新增的日志**按现有日志器写法（单行 JSON，`level` 小写，消息字段 `msg`），现有两条错误日志规则（`app-error-log` 按 `level ∈ {error, fatal}`，`node-fatal-error`）已能识别，不需要新增规则：
  - 结算第一次失败时写 `error`（`event: "settlement_failed"`，带 `roomId`、`handNo`、尝试次数、错误摘要），之后每次重试失败写 `warn`（`event: "settlement_retry"`），重试成功后写 `info`（`event: "settlement_recovered"`）。这样一次数据库故障只报告一次问题，不会每 5 秒报告一次。
  - 故障注入造成的失败同样按上面写（核验时可以看到 1 条 `error`，这是预期的）。实现报告要写明“测试环境用 `settlement-fault` 时会出现 `settlement_failed`”，方便判断。
  - 电脑玩家决策出错：`error`（`event: "poker_bot_error"`）。
  - 加入、移除电脑玩家：`info`（`event: "poker_bot_added"`、`"poker_bot_removed"`）。
- 数据库迁移 002 在服务启动时由首版的 `migrate.ts` 自动执行，只新建表，不改已有数据，可以在已有库上直接部署。

## 10. 安全与隐私（宪章“安全与隐私”）

- 加入、移除电脑玩家只允许房主（服务端检查 `ownerId`），并且必须是房间成员；页面隐藏按钮只是展示，不作为权限控制。
- 电脑玩家的决策函数拿不到别人的底牌和牌堆（R6）；快照对电脑座位的底牌裁剪规则与真人相同（FR-043）。
- 结算记录表只存用户 id 与金额，没有密码、令牌或客户内容。日志不记录底牌、牌堆与请求体（首版约定不变）。
- 故障注入入口只在注入了测试口令的环境存在，只影响指定牌桌接下来最多 5 次结算的“确认”，不会改变金额。正式环境不提供该口令，入口返回 404。

## 11. 风险、待验证假设与自定事项

### 11.1 风险

| # | 风险 | 应对 |
|---|---|---|
| K1 | 结算在“一手结束”到“写库成功”之间服务进程退出（重新部署、崩溃）时，这一手的重试随进程一起消失，盈亏没有计入。已提交的不会重复（R1）。 | 与首版风险“重启丢失进行中的对局”同类（房间状态只在内存中）。规格只要求“只记一次”和“自动重试”，没有要求跨重启补记；要做到需要把待结算的一手先写库，会增加明显工作量。本次不做，实现报告中写明 |
| K2 | 遇到不会自愈的写库错误（例如代码缺陷导致约束冲突）时，会每 5 秒重试一次，一直到进程退出 | 只在第一次失败时写 `error`（会触发错误日志规则，生成问题报告），之后写 `warn`，不刷屏；单元测试与集成测试覆盖正常与“确认丢失”两种情况 |
| K3 | 结算记录表 `poker_hand_settlements` 每手每名真人增加一行，没有清理 | 每行几十字节，娱乐规模下增长很小。规格没有保留期要求，本次不做清理；以后需要时可以只保留最近 N 天 |
| K4 | 象棋积分结算仍用首版的 3 次重试，在“提交成功但确认丢失”时同样可能重复计分 | 规格范围外边界明确“未纳入，待产品负责人决定”（R3）。本次不改，实现报告中提醒 |
| K5 | 电脑玩家策略简单，可能被真人轻易利用 | 意图假设 6 和 FR-064 只要求一种策略水平、行动合规；单元测试保证合规且每手都能结束 |
| K6 | 端到端用例在测试环境中测“1～3 秒内行动”时，长轮询的传输延迟会让测得的间隔偏大或偏小 | 端到端只断言上限 ≤ 3.5 秒。精确的 1,000～3,000 毫秒窗口由单元测试 `poker-table-bots.test.ts` 用假时钟断言：1,000 毫秒前不行动，3,000 毫秒时一定已行动 |
| K7 | 象棋横幅出现时棋盘会变小（例如 1280×720 下格宽从约 53 降到约 49 像素） | 规格 FR-036 明确写了“横幅出现或消失时，棋盘随之调整大小”；按原型第 4、5 轮的做法实现 |
| K8 | 首版快照中 `seats[].player.userId` 一定是数字，页面多处拿它与自己的 id 比较；电脑座位为 `null` 后，若有遗漏的比较可能出错 | 页面改动时逐处检查；端到端用例覆盖含电脑的完整一手 |

### 11.2 待验证假设

| # | 假设 | 依赖它的决定 | 不成立时的做法 |
|---|---|---|---|
| H1 | 测试环境的服务容器能收到应用机密 `AIDH_SECRET_TEST_HOOKS_KEY`（首版第 9 步核验已用造数入口取得证据，例如 `evidence/AC11-AC19-api.jsonl`，可以认为已经成立） | AC16 端到端用例使用 `settlement-fault` | AC16 仍由集成测试的复现测试（真实 PostgreSQL）证明；端到端只验证正常结算只记一次 |

本次没有做一次性实验：`ON CONFLICT DO NOTHING` 与 `SELECT … FOR UPDATE` 的语义是 PostgreSQL 的文档化行为；“提交后抛错”的故障注入只是包装连接池，复现测试本身就会在第 1 步验证它。

### 11.3 规格问题（供技术负责人判断是否退回规格）

没有发现与意图矛盾或无法实现的条款。有一处需要说明对齐方式：FR-036 把“对手拒绝求和”列为横幅，首版用的是短暂提示。本计划按规格改为横幅（§5.4），不需要退回。

### 11.4 实现中自定、规格未写明的事项（实现报告“实现中自定的事项”中需要再列出）

- **S8**：电脑玩家编号按本桌加入顺序递增，移除后编号不复用（A-12“按加入的先后编号”）。
- **S9**：标题行或补位按钮加入电脑玩家时，放到座位号最小的空位。
- **S10**：电脑玩家的策略细节（§5.3）。
- **S11**：结算重试的退避间隔（0.2 秒起翻倍，最长 5 秒）与日志级别（§9）。
- **S12**：“最后一名真人”按房间里的真人成员计（含未入座的真人），与首版“房间没有成员即关闭”一致（R8）。
- **S13**：结算确认之前就弹出结算框，账户一行显示“结算中…（自动重试中）”（A-11 允许先显示本手盈亏）。
- **S14**：牌桌因最后一名真人离开而关闭时，进行中的一手不再打完，已离桌真人的盈亏立即结算（R4）。
- **S15**：轮到电脑玩家时不显示 30 秒倒计时，座位上显示“思考中…”。

## 12. 拆分建议

不建议拆分。三项改动相互独立，总量适中（生产代码约 1,000～1,300 行，测试约 900 行），可以在一次实现中按 §2.2 顺序完成。如果技术负责人希望先交付风险最低的部分，可以按 C（象棋横幅）、A（只记一次）、B（电脑玩家）的先后拆成三个交付，每个都能独立验收（分别对应 AC17、AC16、AC12/AC15/AC24）；B 依赖 A 中“牌桌关闭时结算”（R4）的做法。

## 13. 需要决定的事项

没有阻塞事项。拆分（§12）由技术负责人在批准时决定；K1（跨重启补记）与 K4（象棋积分只记一次）是范围外的已知限制，需要时另提交付。
