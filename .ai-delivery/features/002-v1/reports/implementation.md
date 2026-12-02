# 实现报告：象棋积分排行榜与积分漏算修复

依据：编码计划 `plan.md`（已批准）、意图第 2 版、规格 `spec.md`、原型第 2 轮。

## 进度

- 已完成（全部 7 步）：
  1. 复现测试 ①②，已在未改动的代码上确认失败（见“缺陷复现”）。
  2. 结算幂等与持续重试：迁移 003、`settleXiangqiGame`、`XiangqiSettler`、`gameId`、`endGame` 改造、注册表接线、`main.ts` 崩溃时记录；①② 转为通过。
  3. 造数入口 `POST /api/test/xiangqi/{roomId}/settlement-fault`。
  4. 结果框“结算中”（LF-005），`e2e/xiangqi-settlement.spec.ts`。
  5. 排行榜接口 `GET /api/leaderboard/xiangqi`。
  6. 排行榜界面（LF-001～LF-004），`e2e/leaderboard.spec.ts`；截图对照原型第 2 轮，改了一轮。
  7. `docs/api.md` 增补；`docs/dependencies.json` 已含计划要求的文字（依赖步骤已写入，本次不改）；全量验证；最终截图。
- 正在做：无。
- 剩余：无。
- 关键决定：按计划 K1～K10。与计划的非实质偏离（已同步写进 `plan.md` §2.2 末尾）：
  - `docs/api.md` 的增补并到第 7 步一次写。
  - 截图按平台要求存进 `reports/screenshots/`（计划原写“不入库”）。
  - `XiangqiSettler` 多一个只读方法 `faultOf(roomId)`，供造数入口响应读取当前注入状态。
  - `e2e/support/api.ts` 的 `hook()` 修正（见“端到端用例改动”）。
- 下一步：交测试环境部署与核验。

## 缺陷复现（FR-026）

修改前（提交 d6d69f9 的代码）运行 `npx vitest run test/integration/xiangqi-settlement.test.ts`：

```
× ① 数据库不可用约 2 秒后恢复：服务未重启，这一局积分照常计入双方
  AssertionError: expected [ 1000, 1000 ] to deeply equal [ 1010, 990 ]
× ② 提交成功但确认丢失一次：积分只计一次（1010 / 990，不是 1020 / 980）
  AssertionError: expected [ 1020, 980 ] to deeply equal [ 1010, 990 ]
Tests  2 failed (2)
```

根因：
1. `src/rooms/registry.ts` 的 `withRetry` 只重试 3 次（间隔 200 毫秒），之后 `endGame()` 记 `settlement_failed` 并把 `pending` 置为 `false`，这一局从此不再尝试计入（漏算）。
2. `settleXiangqi` 没有按对局去重的记录，提交已成功但确认丢失时，重试会把同一局再计一次（重复计入）。

修改后同一命令：`Tests  11 passed (11)`（文件内 ①～⑧ 与造数入口用例全部通过；① 约 2.5 秒、② 约 1.3 秒）。

## 测试与验证（本会话实际运行）

| 类别 | 命令 | 结果 | 用时 |
|---|---|---|---|
| 静态检查 | `npm run lint` | 通过 | < 1 秒 |
| 构建 | `npm run build` | 通过 | < 1 秒 |
| 单元测试 | `npm run test:unit` | 9 个文件 72 条全部通过（新增 `xiangqi-settlement.test.ts` 6 条） | 16 秒 |
| 集成测试 | `npm run test:integration`（dev 实例真实 PostgreSQL，临时模式） | 9 个文件 72 条全部通过（新增 `xiangqi-settlement.test.ts` 11 条、`leaderboard.test.ts` 8 条；`xiangqi.test.ts` 只加断言） | 44 秒 |
| 端到端（本次新写） | `npx playwright test -c e2e/playwright.config.ts e2e/leaderboard.spec.ts e2e/xiangqi-settlement.spec.ts`，对着本机 `localhost:8080`（dev 实例、本机临时生成的造数口令） | 7 条全部通过 | 17 秒 |

没有运行：既有端到端用例（`e2e/xiangqi-online.spec.ts`、`e2e/xiangqi-ai.spec.ts`、`e2e/lobby.spec.ts` 等）与冒烟集——按规定由平台在准备测试环境时执行。已静态核对 `e2e/lobby.spec.ts` 的定位方式（`main` 内的“开房间”按钮、房间卡片、搜索框）在新增页签后仍成立（房间列表仍是默认页签）。测试环境上的运行结果尚无。

## 观感检查（截图 `reports/screenshots/`）

本地对照原型第 2 轮 `prototype/index.html`、`prototype/result.html`：

| 检查点 | 文件 | 视口 | 内容 |
|---|---|---|---|
| LF-001 | `LF-001.png` | 桌面 1366×900 | 大厅“房间列表 / ♛ 积分排行榜”页签，左侧“查看象棋积分排行榜”链接 |
| LF-002 | `LF-002.png` | 桌面 | 标题、说明、更新时间、刷新；三列表头、金银铜名次、并列、本人行高亮带“我”、我的名次条“定位到我” |
| LF-003 | `LF-003.png` | 手机 390×844 | 不在前 100 名：“我的名次 第 N 名 …… 未进入前 100 名” |
| LF-004 | `LF-004.png` | 手机 | 第 82 名 330 人同分提示，列表滚动时表头仍可见 |
| LF-005 | `LF-005.png` | 桌面 | 结果框“象棋积分结算中…”与说明，“回到大厅”“再来一局”，无“结算暂未完成” |
| LF-006 | `LF-006.png` | 手机 | 结算完成后“1000 → 990（−10）”，顶栏同为 990 |

第一轮发现并修改：同分提示的“ℹ”在窄屏单独占一行（改为图标与文字同行）；选中德州扑克时页签的 `hidden` 被全局按钮样式覆盖仍可见（端到端用例发现，补 `[hidden]` 样式）。修改后重新截图。LF-004 中的大量同分来自 dev 实例里上一次交付遗留的 1000 分测试账号（见下）。

## 端到端用例改动

- `e2e/support/api.ts` 的 `hook()`：对没有请求体的 `POST`/`PUT`/`DELETE` 发送 `{}`。理由：契约要求改变状态的请求带 `Content-Type: application/json`（`docs/api.md` §4.1），原写法的 `DELETE /api/test/users/{username}` 一直被 415 拒绝、`cleanup()` 又吞掉了错误，所以既有用例与本次用例的测试账号都没有被删除（dev 实例里有约 500 个 2026-12-01 遗留的 `t_` 账号）。这是用例辅助函数的错误，不是产品错误；修改只让清理真正生效，不改变任何断言。本会话自己运行留下的 419 个账号已删除，修正后再次运行端到端与截图脚本，残留为 0；上一次交付遗留的账号不是本会话创建的，未删除。
- 本次新写的用例在自己的调试中改过两处（均为用例自身的错误，不涉及产品）：`bulk()` 按完成顺序收集账号导致名次断言错位，改为按积分顺序返回；“回到大厅”用例原先断言本人行在榜内，测试环境中 1010 分不一定进前 100 名，改为断言“我的名次”条上的积分。

## 实现中自定的事项

- S1 同分提示在 `entries` 多于 100 行时显示（`tailTie`），文字“第 N 名有 X 人同分，已全部列出，可在列表中滚动查看。”，X 按千分位。
- S2 选中德州扑克时点侧栏“查看象棋积分排行榜”，先切到象棋再打开排行榜页签。
- S3 同分先后按用户名码点（`COLLATE "C"`），再按账号编号。
- S4 排行榜加载或刷新成功时同时刷新顶栏与“我的战绩”。
- S5 结果框“结算中”说明在 `pending=true` 期间一直显示；第一次写库在请求内完成且不提前推送，正常情况下看不到这个状态。
- S6 快照新增 `game.gameId`、`settlement.attempts`（只读，契约已写明）。
- S7 第一次结算失败写 error（`xiangqi_settlement_failed`），之后每次重试失败写 warn，恢复写 info；退出时仍未计入写 error（`xiangqi_settlement_lost`）。测试环境使用故障注入入口时会产生预期的 `xiangqi_settlement_failed` 错误日志，按现有规则 `app-error-log` 会被识别为问题（与德扑的故障注入相同）。
- S8 排行榜行的头像首字与前三名金银铜名次底色（原型第 2 轮画面）。
- 按这类产品惯例补的辅助显示与操作：页签支持左右方向键 / Home / End 切换（ARIA 页签惯例）；直接访问 `/lobby#leaderboard` 打开排行榜页签，打开排行榜时地址带 `#leaderboard`，刷新页面停留在排行榜；加载期间“刷新”按钮不可点；用户名过长时省略并在悬停提示中显示全名；结果框与骨架行的动画在“减少动态效果”设置下关闭。
- 数值：上榜条件名次 ≤ 100（意图）；后台重试间隔 0.2、0.4、0.8 … 秒、最长 5 秒、不设上限（计划 K3，沿用德扑）；造数入口 `ackLoss` 取 1～5（计划 §7.2）。
- 不得不偏离原型之处：无（原型的“原型演示”控制条、“已定 Rn”标记与规则清单不进入产品界面，按计划 §6 处理）。

## 冒烟用例更新

无。本次没有使冒烟集（SMK-001、SMK-002）中任何用例不再成立；`e2e/support/api.ts` 的 `hook()` 修正只让这些用例的清理步骤真正删除测试账号。
