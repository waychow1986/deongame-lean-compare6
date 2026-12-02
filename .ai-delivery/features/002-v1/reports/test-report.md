# 独立测试报告：象棋积分排行榜与积分漏算修复（002-v1）

- 轮次：第 2 轮。`recheck` 的 `basis` 与 `items` 均为空，验证范围 `full`：全部验收标准与观感检查点在本轮候选上重新亲手验证，不沿用第 1 轮结论。第 1 轮证据保留在 `evidence/`（`api/`、`ui/`、`proto/`），本轮证据全部放在 `evidence/r2/`。
- 测试环境：`AIDH_SERVICE_DEONGAME_URL`（候选提交 8c88d267），服务 `deongame` 健康（`/healthz` 200）。造数口令 `AIDH_SECRET_TEST_HOOKS_KEY` 已注入。
- 本轮变化依据：实现报告“验收退回后补充”写明本轮只改 `functionalTests` 与实现报告、没有改产品代码；但候选镜像已更换，按 `full` 全部重验。
- 依据：意图第 2 版 AC1～AC9、规格 `spec.md`（FR-001～FR-026、LF-001～LF-006）、已批准原型第 2 轮（`prototype/`，截图见 `evidence/proto/`）、编码计划 `plan.md` §4（接口契约）与 §7（可测性约定）、系统现状。
- 方法：只经浏览器（Playwright 驱动 Chromium，脚本放在仓库外 `/tmp/vfy`、用完即弃）与公开接口操作；测试数据经公开注册接口与可测性约定中的造数入口准备，账号一律 `t_vfy2_` 前缀，测完删除。测试环境原有账号（此前端到端运行留下的 `t_` 账号，最高 1040 分）未改动；本测试自建账号布置在远高于它们的区间，使名次可确定。

## 要判定的条目

| 编号 | 考什么 | 风险 |
|---|---|---|
| AC1 | 登录后在大厅打开排行榜；全部账号参加排名（含 1000 分新账号）；每行名次/用户名/积分；积分与本人顶栏相同 | 高（核心、信息可见范围） |
| AC2 | 多于 100 名只列前 100 名；第 100 名同分全部列出 | 高（界限） |
| AC3 | 同分同名次、跳号（1030/1020/1020/1010 → 1/2/2/4） | 高（计算） |
| AC4 | 不在前 100 名时榜单下方显示本人名次与积分，名次 = 积分更高的账号数 + 1 | 高（计算） |
| AC5 | 人机对局后积分名次不变；联机分胜负后双方按 +10/−10（最低 0）更新 | 高（金额类） |
| AC6 | 分出胜负时数据库暂不可用，恢复后（不重启）计入双方，顶栏与榜单都变 | 高 |
| AC7 | 同一局只算一次（含确认丢失后重试） | 高 |
| AC8 | 结果框“前→后”在结算完成后与双方顶栏一致 | 高 |
| AC9 | 恢复前服务重启未计入时有一条标明哪一局的 error 日志、不含机密 | 中 |
| LF-001 | 页签“房间列表/积分排行榜”、侧栏链接、德扑无页签 | 观感 |
| LF-002 | 标题、说明、更新于、刷新、三列表头、积分右对齐、“并列” | 观感 |
| LF-003 | 我的名次条；不在榜内注明“未进入前 100 名”；在榜内“定位到我”、本人行高亮带“我” | 观感 |
| LF-004 | 大量同分提示，列表可滚动、表头保持可见 | 观感 |
| LF-005 | 结果框“结算中”文字与按钮，无“结算暂未完成” | 观感 |
| LF-006 | 结果框“前 → 后（±）”与顶栏同数；0 分输棋“0 → 0（±0）”及说明 | 观感 |

## 进度

- 已验：AC1～AC9、LF-001～LF-006（全部）
- 剩余：无
- 下一步：无，已提交结果信封

## 逐条结论

操作步骤：排行榜条目见 `evidence/r2/steps-leaderboard.md`，结算条目见 `evidence/r2/steps-settlement.md`。

### AC1 打开排行榜，全部账号参加排名，每行名次/用户名/积分，积分与本人顶栏相同 — 达标

- 预期：已登录玩家在大厅能打开榜单；按积分从高到低；新注册 1000 分账号也参加排名；每行名次、用户名、积分三项；每人榜单积分 = 本人顶栏积分；未登录或会话被替换时看不到榜单数据。
- 看到：
  - t_vfy2_tie2a 登录后点“积分排行榜”页签显示榜单，地址变为 `/lobby#leaderboard`；表头“名次 / 玩家 / 象棋积分”，102 行按积分降序（`evidence/r2/ui/d2-leaderboard-1440.png`、`evidence/r2/ui/ui1-log.txt`）。接口逐行核对“名次 = 同榜积分更高行数 + 1、按积分降序同分按用户名、tied、isMe、字段只有 rank/username/xiangqiScore/tied/isMe”全部成立（`evidence/r2/api/lb-setup1-log.txt` 中 `ok=true`）。
  - 积分一致：tie2a 榜单本人行 9020 = 顶栏“象棋积分 9020” = 我的战绩 9020（`d2-leaderboard-1440.png`）；out103 我的名次条 8700 = 顶栏 8700（`evidence/r2/ui/m3-mybar-390.png`、`d7-out103-1440.png`）；c100y 刷新后本人行、我的名次条、顶栏都为 8950（`evidence/r2/ui/s2-after-refresh-1440.png`）；接口 `me.xiangqiScore` 与 `/api/me` 相同（`lb-setup1-log.txt`）。
  - 新账号参加排名：t_vfy2_low999（999 分）名次 618；注册 t_vfy2_new1000 后变为 619；new1000 以 1000 分参加排名，名次 207（`lb-setup1-log.txt` [new1000] 行、`evidence/r2/api/s1b-t_vfy2_new1000.json`）。
  - 行内没有链接（`links in table 0`），不显示其他资料。
  - 未登录：`/lobby` 302 到 `/login`，浏览器打开 `/lobby#leaderboard` 落到登录页（`evidence/r2/ui/unauth-lobby-1440.png`）；接口 401 `UNAUTHENTICATED`；会话被新登录替换后 401 `SESSION_REPLACED`（`evidence/r2/ui/ui2-log.txt`）。
  - 桌面 1440 与手机 390 均无横向滚动（scrollWidth = clientWidth），无报错或调试信息。
- 证据：`evidence/r2/ui/d2-leaderboard-1440.png`、`evidence/r2/ui/m2-leaderboard-390.png`、`evidence/r2/ui/ui1-log.txt`、`evidence/r2/ui/ui2-log.txt`、`evidence/r2/api/lb-setup1-log.txt`、`evidence/r2/api/s1b-t_vfy2_new1000.json`、`evidence/r2/ui/unauth-lobby-1440.png`。

### AC2 多于 100 名只列前 100 名，第 100 名同分全部列出 — 达标

- 预期：布置一（第 100 名 3 人同分）→ 102 行，名次 103 的 out103 不出现；布置二（第 100 名只 1 人）→ 正好 100 行，名次 101 的 c100y、c100z 不出现。
- 看到：布置一接口与页面均 102 行，末 3 行“100 并列”c100x/y/z，out103 不在行中（`evidence/r2/api/s1-t_vfy2_out103.json`、`evidence/r2/ui/d3-scrolled-bottom-1440.png`）；布置二接口与页面均 100 行，末行“100 t_vfy2_c100x 8800”，c100y/z 不在行中，无同分提示，`tailTie:null`（`evidence/r2/api/s2-t_vfy2_c100y.json`、`evidence/r2/ui/s2-rank101-bottom-1440.png`、`ui2-log.txt`）。c100y 升到 8950 并刷新后，c100x 变为第 101 名随即不再列出，仍 100 行（`ui2-log.txt` [refresh] 行）。
- 证据：同上。

### AC3 同分同名次、跳号 — 达标

- 预期：9030、9020、9020、9010 → 1、2、2、4（与 AC3 的 1030/1020/1020/1010 同结构，平移以避开环境原有账号）；同分按用户名先后（tie2a 在 tie2b 前）。
- 看到：页面前四行“1 t_vfy2_top 9030 / 2 并列 t_vfy2_tie2a 9020 / 2 并列 t_vfy2_tie2b 9020 / 4 t_vfy2_four 9010”（`evidence/r2/ui/d2-leaderboard-1440.png`、`evidence/r2/ui/m2-leaderboard-390.png`）；刷新后“53 / 54 并列 / 54 并列 / 56”同样跳号（`evidence/r2/ui/s2-after-refresh-1440.png`）；整张榜每行名次 = 同榜积分更高行数 + 1（`lb-setup1-log.txt`）。
- 证据：同上。

### AC4 不在前 100 名时榜单下方显示自己的名次和积分 — 达标

- 预期：out103（8700）名次 103 = 积分更高的 102 个账号 + 1；c100y（8790，布置二）名次 101 = 100 + 1。
- 看到：out103 手机与桌面“我的名次 第 103 名 t_vfy2_out103 · 8700 分 未进入前 100 名 · 联机对局赢一局 +10 分”，榜单中没有本人行、没有“定位到我”（`evidence/r2/ui/m3-mybar-390.png`、`evidence/r2/ui/d7-out103-1440.png`）；c100y“第 101 名 · 8790 分 · 未进入前 100 名”（`evidence/r2/ui/s2-rank101-bottom-1440.png`）；接口 `me` 分别 rank 103 / 101、`inList:false`。
- 证据：同上、`evidence/r2/ui/ui1-log.txt`。

### LF-001 页签与侧栏链接 — 达标

- 预期（原型 `index.html`，`evidence/proto/index-1440.png`）：象棋下主区域上方“房间列表 / ♛ 积分排行榜”两个页签；“我的战绩”卡片在象棋积分、德扑筹码下方有“查看象棋积分排行榜”链接；德州扑克下没有排行榜页签。
- 看到：进入大厅默认“房间列表”选中，两个页签并排（`evidence/r2/ui/d1-lobby-default-1440.png`）；侧栏链接位置与原型一致；选德州扑克后只剩“房间列表”页签（`evidence/r2/ui/d5-poker-selected-1440.png`）；在德扑下点侧栏链接切回象棋并打开排行榜（`evidence/r2/ui/d6-sidelink-from-poker-1440.png`，申报的 S2）；点“房间列表”回到房间列表（`ui1-log.txt`）。手机 390 宽下页签可见可点（`evidence/r2/ui/m2-leaderboard-390.png`）；手机宽度不显示“我的战绩”卡片，原型 390 宽同样不显示（`evidence/proto/index-390.png`）。

### LF-002 标题区与表格 — 达标

- 预期：标题“象棋积分排行榜”，说明“积分最高的前 100 名 · 积分相同名次并列 · 只算联机对局，和电脑下的不算”，右侧“更新于 时:分”与“刷新”；三列“名次”“玩家”“象棋积分”，积分右对齐；同分名次旁“并列”。
- 看到：与原型一致（`evidence/r2/ui/d2-leaderboard-1440.png` 对照 `evidence/proto/index-1440.png`；手机 `m2-leaderboard-390.png`）；积分列 `text-align: right`；“更新于 11:23”；点“刷新”后数据与“更新于 11:24”更新（`ui2-log.txt`）。

### LF-003 我的名次条 — 达标

- 预期：表格下方“我的名次 第 N 名 · 用户名 · 积分”；不在榜内注明“未进入前 100 名”；在榜内有“定位到我”，本人行高亮带“我”。
- 看到：在榜内（tie2a）“我的名次 第 2 名 t_vfy2_tie2a · 9020 分 [定位到我]”，本人行高亮带“我”（`d2-leaderboard-1440.png`）；列表滚到底后点“定位到我”，本人行回到可视区（`d3-scrolled-bottom-1440.png` → `d4-locate-me-1440.png`，`me-row in view true`）；不在榜内（out103）注明“未进入前 100 名”，无“定位到我”（`m3-mybar-390.png`）。

### LF-004 大量同分提示与表头固定 — 达标

- 预期：表格上方“第 N 名有 X 人同分……已全部列出”，列表可滚动，滚动时表头可见。
- 看到：布置三提示“第 51 名有 52 人同分，已全部列出，可在列表中滚动查看。”，接口 `tailTie {rank:51,count:52}`、102 行；列表滚到 3/4 处表头仍在滚动框顶部（thTop = boxTop，桌面 257/257、手机 320/320）（`evidence/r2/ui/lf4-bigtie-scrolled-1440.png`、`evidence/r2/ui/lf4-bigtie-scrolled-390.png`、`evidence/r2/api/s3-bigtie.json`、`ui2-log.txt`）。布置一（第 100 名 3 人同分）同样显示提示（`d2-leaderboard-1440.png`）。

### AC5 人机对局不改变榜单；联机分出胜负后双方积分与名次按规则更新 — 达标

- 预期：人机对局认输后 ga 积分 8805 不变、名次 51 不变；联机 ga（8805，名次 51）认输给 gb（8795，名次 104）→ ga 8795、gb 8805；名次按新积分：gb 第 51 名，ga 第 104 名（积分更高的 50 + gb + 52 个 8800 分 = 103 → 104）；5 分输家 → 0；0 分输家 → 0；和棋不变。
- 看到（浏览器）：
  - 人机：对局前“第 51 名 · 8805 分”→ 认输 → 结果框“8805 → 8805（±0）和电脑对战不计积分，积分保持不变。”→ 回到大厅打开排行榜仍“第 51 名 · 8805 分”，`/api/me` 8805（`evidence/r2/ui/ac5-ai-lb-before-1440.png`、`evidence/r2/ui/ac5-ai-result-1440.png`、`evidence/r2/ui/ac5-ai-lb-after-1440.png`、`evidence/r2/ui/ui4-log.txt`）。
  - 联机：对局前 gb“第 104 名 · 8795 分 · 未进入前 100 名”；ga 认输后回到大厅打开排行榜：ga“第 104 名 · 8795 分 · 未进入前 100 名”、gb“第 51 名 · 8805 分”，本人行高亮（`evidence/r2/ui/ac5-online-lb-after-A-1440.png`、`evidence/r2/ui/ac5-online-lb-after-B-390.png`、`ui4-log.txt`）；快照 `settlement` +10/−10、`attempts:1`。
  - 接口复核（`evidence/r2/api/g1-settlement-log.txt`）：5 分输家 5 → 0（delta −5）、赢家 2000 → 2010；0 分输家 0 → 0、赢家 +10；对局结束后再次认输 409 `GAME_NOT_ACTIVE`、积分不变；协议和棋双方 2000 不变；人机认输 `rated:false`、积分与排行榜 3000 不变。
- 证据：上列文件；步骤 `evidence/r2/steps-settlement.md`。

### LF-006 结果框“已计入” — 达标

- 预期（原型 `result.html` “赢了/输了 · 已计入”“积分已为 0”）：“象棋积分 前 → 后（+10 / −10 / ±0）”，与同画面顶栏同数；0 分输棋“0 → 0（±0）”并说明“积分最低为 0，已为 0 时输棋不再扣分”。
- 看到：输家桌面“8805 → 8795（−10）”、顶栏“象棋积分 8795”（`evidence/r2/ui/ac8-online-loser-result-1440.png`）；赢家手机“8795 → 8805（+10）”、顶栏 8805（`evidence/r2/ui/ac8-online-winner-result-390.png`）；0 分输家手机“0 → 0（±0）”及说明原文、顶栏 0，赢家“1000 → 1010（+10）”、顶栏 1010（`evidence/r2/ui/lf6-zero-loser-390.png`、`evidence/r2/ui/lf6-zero-winner-1440.png`、`evidence/r2/ui/ui6-log.txt`）。手机宽度无横向滚动，“回到大厅”“再来一局”在 390 宽可见可点。

### LF-005 结果框“结算中” — 达标

- 预期（原型 `result.html` “赢了 · 结算中”，`evidence/proto/result-1440.png`）：“象棋积分结算中…”与说明“服务暂时繁忙，这一局的积分会在恢复后自动计入（只计一次），无需任何操作。”，下方“回到大厅”“再来一局”；不出现“结算暂未完成，请稍后在顶栏查看积分”。
- 看到：经造数入口对房间设 `outage:true` 后在页面点“认输 → 确认认输”，输家（桌面）与赢家（手机）结果框都显示转圈图标 +“象棋积分结算中…”、说明原文、“回到大厅”“再来一局”；两页 HTML 中都没有“结算暂未完成”（`evidence/r2/ui/lf5-pending-loser-1440.png`、`evidence/r2/ui/lf5-pending-winner-390.png`、`evidence/r2/ui/ui5-log.txt`）。与原型一致；手机宽度无横向滚动。（日志中 `status alert none` 为脚本定位方式未匹配，说明文字在两张截图中可见，已在日志中注明。）

### AC6 数据库暂时不可用、恢复后（不重启）这一局计入双方 — 达标

- 说明：按可测性约定（`plan.md` §7.2），“数据库暂时不可用”用测试环境的造数入口 `settlement-fault {outage:true}` 在应用内模拟，数据库本身是真实测试库；服务未重启。
- 预期：结算中双方顶栏、`/api/me`、排行榜保持对局前（fa 8965 第 39 名，fb 8955 第 50 名，FR-022）；恢复后无需操作，fa 8955、fb 8965，顶栏与排行榜都变化；离开房间后才恢复的也计入（FR-023）；结算中“再来一局”的第二局也计入（FR-019）。
- 看到：
  - 浏览器两人对局（`evidence/r2/ui/ui5-log.txt`）：故障期间约 12 秒，快照 `pending:true, applied:false`，`attempts` 17 → 19 持续重试（`evidence/r2/api/ac6-state-pending.json`）；双方顶栏 8965 / 8955，`/api/me` 与排行榜 `me` 不变；第三名玩家 t_vfy2_top 打开排行榜看到 fa“39 并列 · 8965”（`evidence/r2/ui/ac6-lb-during-pending-1440.png`）。
  - 设 `outage:false` 后约 3.3 秒，双方结果框自动变为“前 → 后”，顶栏变为 8955 / 8965（`evidence/r2/ui/ac8-after-recover-loser-1440.png`、`evidence/r2/ui/ac8-after-recover-winner-390.png`）；快照 `applied:true, attempts:20`，+10 / −10（`evidence/r2/api/ac6-state-applied.json`）；第三名玩家的榜单未刷新前仍显示 fa 8965（打开期间不自动变化，FR-010），点“刷新”后 fb“39 并列 · 8965”、fa“50 并列 · 8955”（`evidence/r2/ui/ac6-lb-after-recover-1440.png`）；排行榜 `me`：fa 第 50 名、fb 第 39 名；3 秒后再读仍 8955 / 8965。
  - 结算中再来一局 + 双方离开后恢复（`evidence/r2/api/g2-fault-log.txt` [rematch2]/[leave2]，两局均由 B 认输）：两局 `gameId` 不同，第二局同样结算中，造数入口 `pending:2`；双方离开、房间关闭后仍 `pending:2`、积分与排行榜 3000/3000；恢复后房间不存在（404），`/api/me` 与排行榜均为 A 3020 / B 2980（两局各计一次）。同日志中第一组 [rematch]/[leave] 用例设计有误（两局输家不同，净变化为 0），不作为证据，已在日志注明。
  - 故障叠加确认丢失（[outage+ackLoss]）：恢复后 2000→2010、5→0，只计一次。
- 证据：上列文件；步骤 `evidence/r2/steps-settlement.md`。

### AC7 同一局只算一次（含写库已成功但确认丢失后再次尝试） — 达标

- 预期：`ackLoss: N`（接下来 N 次结算在提交成功后被当作失败）时，赢家只 +10、输家只 −10（最低 0），`attempts` = N + 1；并发与重复认输不会多计。
- 看到（`evidence/r2/api/g2-fault-log.txt`）：N = 1、3、5 三局，`attempts` 分别 2、4、6，双方都是 2000 → 2010 / 1990，`/api/me` 与排行榜一致；故障 + `ackLoss:2` 叠加 `attempts:8` 仍 2010 / 0；同一局三个认输请求并发：一个 200、两个 409，积分 4010 / 3990 只计一次；对局结束后重复认输 409、积分不变（`evidence/r2/api/g1-settlement-log.txt`）。AC6 浏览器那局尝试 20 次后也只变化一次（8965→8955 / 8955→8965，3 秒后再查不变，`evidence/r2/ui/ui5-log.txt`）。
- 证据：上列文件。

### AC8 结算完成后结果框“前 → 后”与双方顶栏一致 — 达标

- 预期：正常结算与“结算中 → 恢复”两种情况下，结果框“后”= 同画面顶栏象棋积分（双方）。
- 看到：正常结算：输家“8805 → 8795（−10）”/ 顶栏 8795，赢家“8795 → 8805（+10）”/ 顶栏 8805（`evidence/r2/ui/ac8-online-loser-result-1440.png`、`evidence/r2/ui/ac8-online-winner-result-390.png`）；0 分输家“0 → 0（±0）”/ 顶栏 0，赢家“1000 → 1010”/ 顶栏 1010（`evidence/r2/ui/lf6-zero-loser-390.png`、`evidence/r2/ui/ui6-log.txt`）；结算中期间顶栏保持对局前，恢复后结果框自动变为“8965 → 8955（−10）”“8955 → 8965（+10）”，顶栏同步为 8955 / 8965，“结算中”消失（`evidence/r2/ui/ac8-after-recover-loser-1440.png`、`evidence/r2/ui/ac8-after-recover-winner-390.png`、`evidence/r2/ui/ui5-log.txt`）。
- 证据：上列文件。

### AC9 恢复前服务重启、这一局未计入时有一条标明哪一局的 error 日志 — 无法验证（测试缺口 `test-gap`）

- 预期：服务日志中有 `level=error` 记录，含房间与对局标识、双方账号编号，不含密码、会话等机密与客户内容。
- 无法验证的原因：判定需要（1）在结算中让服务重启，（2）读取服务日志。独立核验只能经浏览器和公开接口操作测试环境，不能重启服务，也读不到服务日志；可测性约定 `plan.md` §7.3 明写“日志只在服务端，独立核验在测试环境中读不到”（§8.1 AC9 行指向开发者测试）。公开入口能看到的只有前置部分：故障期间快照给出本局 `gameId`、`attempts` 持续增加、积分保持对局前（`evidence/r2/api/ac6-state-pending.json`），但这不能证明日志的存在与内容。需由开发者测试（集成测试）与产品负责人在验收时确认。
- 证据：`evidence/r2/api/ac6-state-pending.json`、`evidence/r2/steps-settlement.md`。

## 未申报的自定事项

未发现。看到的规格以外的行为都已在实现报告“实现中自定的事项”或已批准编码计划中写明：同分提示在榜单多于 100 行时出现（S1，3 人同分即显示，`evidence/r2/ui/d2-leaderboard-1440.png`）；德扑下点侧栏链接切回象棋（S2，`d6-sidelink-from-poker-1440.png`）；同分按用户名先后（S3）；刷新排行榜时顶栏同步刷新（S4，`ui2-log.txt` [refresh] 行）；快照新增 `gameId`、`attempts`（S6）；前三名金银铜底色与头像首字（S8）；打开排行榜时地址带 `#leaderboard`（S8 后列的惯例项）；“未进入前 100 名 · 联机对局赢一局 +10 分”文字（计划 §6.1）。

## 观察（不判定）

- 测试环境中有约 600 个此前端到端运行留下的 `t_` 账号（积分最高 1040），本测试未改动；它们使“参加排名不足 100 人”这一边界在测试环境中无法直接布置，本测试以“新注册 1000 分账号使其他账号名次 +1”验证全部账号参加排名。
- 排行榜加载失败（FR-015）在测试环境中没有可触发的公开入口，未验；它不对应单独的验收标准或观感检查点。
- 手机宽度（390）下大厅不显示“我的战绩”卡片及其中的排行榜链接，原型 390 宽同样如此，可经“积分排行榜”页签进入。
- 对局结束后玩家重新登录时被带回原房间页，结果框不再显示、只剩“离开”（`evidence/r2/ui/ac5-online-B-reopen-room-390.png`）；这是现有房间页行为，规格没有要求，不判定。
- “更新于 时:分”按本机时区显示（测试浏览器为 UTC）。

## 冒烟的挑选与确认

- 候选（本次端到端用例中覆盖主路径、单独运行用时短的两条）：
  - 象棋积分排行榜（AC1～AC4 主路径）：`npx playwright test -c e2e/playwright.config.ts e2e/leaderboard.spec.ts`
  - 象棋结算中→恢复后只计一次（AC6～AC8 主路径）：`npx playwright test -c e2e/playwright.config.ts e2e/xiangqi-settlement.spec.ts`
  - 说明：实现报告写明测试环境没有造数口令时这两个文件中依赖造数入口的用例会 `test.skip`；本轮核验环境注入了 `AIDH_SECRET_TEST_HOOKS_KEY`，冒烟执行时是否注入由平台决定。
- 冒烟用例更新：实现报告（含验收退回后补充）写明“无”；本次没有改变 SMK-001（德扑电脑玩家补位）、SMK-002（德扑每手只记一次）所测的老功能，无需确认更新或去掉。

## 汇总

| 编号 | 结论 |
|---|---|
| AC1 | 达标 |
| AC2 | 达标 |
| AC3 | 达标 |
| AC4 | 达标 |
| AC5 | 达标 |
| AC6 | 达标 |
| AC7 | 达标 |
| AC8 | 达标 |
| AC9 | 无法验证（测试缺口：需重启服务并读服务日志，公开入口无法观察） |
| LF-001～LF-006 | 达标 |

不达标 0 条；无法验证 1 条（AC9，`test-gap`，交验收时由产品负责人确认）。本轮测试数据（132 个 `t_vfy2_` 账号）已全部删除（`evidence/r2/api/cleanup-log.txt`）。
