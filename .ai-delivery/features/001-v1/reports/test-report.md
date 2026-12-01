# DeonGame V1 独立测试报告（第 9 步 · 第 3 轮复验）

- 测试环境：`AIDH_SERVICE_DEONGAME_URL`（https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com），第 1 轮候选提交 `ac90e7e2dd0b561ae4e881a995766a5f8968c44f`；第 2 轮复验候选提交 `78c8f5fe1250b6082d62312693dd4ed0a7688e02`（镜像 `deongame@sha256:c39dbef1…6324`）
- 第 2 轮范围：按 `recheck` 只重验 AC17、LF-009，其余条目沿用第 1 轮结论（下文各条未改动）
- 第 3 轮复验候选提交 `65cab0ea4cd8ddc92ab3ab6d714e7910061fc1ef`（镜像 `deongame@sha256:6b2252d3…c1ef`）；按 `recheck` 只重验 LF-009，其余条目沿用此前结论
- 依据：意图第 3 版 AC1～AC14、规格 AC15～AC20 与 FR、观感检查点 LF-001～LF-011、原型第 3 轮、编码计划 §4（接口契约）、§6.1、§7（可测性约定）
- 方法：用仓库外的临时 Playwright 脚本驱动 Chromium（桌面 1440×900、手机 390×844），多人场景用独立浏览器上下文；纯数据规则经公开接口验证；造数入口只用于计划 §7.2 写明的用途（指定局面、缩短截止时间、指定牌序、设定积分/筹码、删除测试账号）。每个条目用自建 `t_` 开头的测试账号。
- 证据目录：`evidence/`（截图 `*.png`、接口记录 `*.jsonl`/`*.json`、步骤说明 `*-steps.md`）。接口记录中不含 Cookie 与造数口令。

## 判定条目与预期结果

| 编号 | 考什么 | 风险 | 预期结果（判定依据） |
|---|---|---|---|
| AC1 | 注册、登录、错误密码被拒 | 高 | 新账号注册 201 并进大厅；退出后用正确密码登录进大厅；错误密码 401“用户名或密码错误”，留在登录页，不能进大厅（FR-001～FR-003） |
| AC2 | 开房间、他人看到并加入、互相可见 | 高 | A 开象棋房/德扑桌，B 刷新列表可见并加入；房间内双方看到对方用户名（象棋含积分）（FR-010～FR-014） |
| AC3 | 将帅明摆、30 子盖住、随机 | 高 | 开局 e0 帅、e9 将明摆，其余 30 子 hidden 且页面/接口均无种类；连开多局真实排列不全相同（FR-022、FR-023、A-03） |
| AC4 | 暗子按位置走法、走后翻开 | 高 | 马位暗子走非马步被拒（提示“只能按马的走法走”）；按马步走后翻开为真实种类，双方可见，其余暗子仍盖（FR-024） |
| AC5 | 翻开后按真实种类走 | 高 | 翻开子按真实种类走法成功，按其他走法被拒并提示（FR-026） |
| AC6 | 士象过河、士出九宫 | 高 | 翻开的象过河、士出九宫成功；已在对方阵地的士象继续走成功；将帅仍限九宫（FR-027） |
| AC7 | 联机同步、轮流、将死/困毙 | 高 | A 走后 B 棋盘出现同一步；非轮到方走子被拒“还没轮到你走”；将死、困毙时对局结束双方显示胜负（FR-029、FR-030） |
| AC8 | 人机对局 | 高 | 开人机局玩家执红，电脑自动应合法着，可进行到分出胜负（FR-021） |
| AC9 | 积分 1000/±10/下限 0/人机不计 | 高 | 新号 1000；联机赢 1000→1010、输 1000→990；0 分输后仍 0；人机胜负后积分不变；顶栏与个人信息一致（FR-033、FR-005） |
| AC10 | 德扑发牌、四轮下注、摊牌、底牌保密 | 高 | 每人 2 张底牌，公共牌 3/4/5 张依次出现，按牌型判赢家分池；他人未亮底牌、未发公共牌在页面与接口中都不可见（FR-042、FR-043） |
| AC11 | 账户筹码可负、负数可入座、不影响积分 | 高 | 输牌后账户为负并显示负号；负数账户入座得 1,000；再输继续扣；象棋积分不变（FR-040、FR-044） |
| AC12 | 最多 9 人、至少 2 人、无电脑 | 高 | 1 人不发牌显示“等待其他玩家入座”；第 2 人后约 5 秒开局；坐满 9 人后第 10 人“牌桌已满”；无电脑玩家（FR-040、FR-041） |
| AC13 | 象棋 60 秒判负、德扑 30 秒自动弃牌 | 高 | 象棋超时一方判负“超时判负”并 ±10；德扑超时自动弃牌并提示本人（FR-035、FR-047） |
| AC14 | 掉线限时内重连回到原对局 | 高 | 对方看到“掉线中”；限时内重新登录直接回到原对局且局面一致可继续；超限按超时处理（FR-050～FR-053） |
| AC15 | 注册格式、重复、注册后自动登录 | 中 | 用户名 2/17 位、非法字符、密码 5/33 位、确认不一致、重复用户名均被拒且对应项旁说明；3/16 位、中文、6/32 位密码可注册；注册后直接进大厅顶栏 1000/0（FR-001、FR-002） |
| AC16 | 准备开局、红黑随机、再来一局 | 中 | 只一方准备不开局；双方准备后开局，红方先走；结束后双方再准备开新局、暗子重新随机；人机执红、可直接再来一局（FR-020、FR-021、FR-034） |
| AC17 | 认输、求和、中途离开 | 高 | 认输方负 ±10；求和被拒继续、同意为和棋积分不变；对局中离开（确认后）判负 ±10（FR-031、FR-033） |
| AC18 | 列表状态、房间关闭、房主移交 | 中 | 对局中象棋房、满员德扑桌没有加入按钮；进行中有空位的德扑桌可入座、下一手开始参与；无人后房间消失；房主离开后剩下的人成房主（FR-011、FR-015） |
| AC19 | 盲注 5/10、5 秒自动开局、自动再带入 | 高 | 盲注 5/10；满 2 人约 5 秒、每手结束约 5 秒开下一手；输光者下一手桌上 1,000 且账户不因再带入变化（FR-041、FR-042、FR-045、A-07） |
| AC20 | 中途离桌视为弃牌、连续 2 手超时离桌 | 高 | 本手中离桌视为弃牌，已下注不退，账户扣已投入额；连续 2 手超时自动弃牌后座位变空（FR-046、FR-047） |
| LF-001 | 登录/注册页观感 | 中 | 见规格 LF-001，并对照原型 login.html、register.html |
| LF-002 | 顶栏与个人信息 | 中 | 见规格 LF-002，对照原型 common.js / lobby.html |
| LF-003 | 大厅布局 | 中 | 见规格 LF-003，对照原型 lobby.html |
| LF-004 | 开房间弹窗 | 中 | 见规格 LF-004，对照原型 lobby.html |
| LF-005 | 象棋棋盘与棋子样式 | 中 | 见规格 LF-005，对照原型 xiangqi.html |
| LF-006 | 棋盘放大、一屏内 | 中 | 见规格 LF-006（1440×900 下整盘在一屏内） |
| LF-007 | 象棋信息栏 | 中 | 见规格 LF-007 |
| LF-008 | 象棋结果框 | 中 | 见规格 LF-008 |
| LF-009 | 德扑牌桌布局 | 中 | 见规格 LF-009，对照原型 poker.html |
| LF-010 | 德扑标题行与操作区 | 中 | 见规格 LF-010 |
| LF-011 | 手机宽度排布 | 中 | 见规格 LF-011（390 宽无横向滚动） |

## 逐条结论

（按判定顺序追加）

### AC1 注册、登录、错误密码被拒 — 达标（met）

- 预期：新账号注册成功；退出后用正确密码登录进大厅；错误密码被拒，留在登录页，不能进大厅。
- 看到：未登录打开 `/lobby` 被带到 `/login`；注册 `t_o8njclln` 后进入 `/lobby`，顶栏积分 1000、筹码 0；退出登录回到登录页；错误密码与不存在的用户名都提示“用户名或密码错误，请重新输入。”并停留在登录页，此时直接打开 `/lobby` 仍被带回登录页；正确密码登录进入大厅，积分 1000、筹码 0 未变（FR-004）。接口：错误密码 401 `INVALID_CREDENTIALS`，随后 `/api/me` 401；正确密码 200。
- 证据：`evidence/AC1-steps.md`、`evidence/AC1-api.jsonl`、`evidence/AC1-01-visitor-lobby-redirect.png`、`evidence/AC1-04-lobby-after-register.png`、`evidence/AC1-06-after-logout.png`、`evidence/AC1-07-wrong-password.png`、`evidence/AC1-08-login-ok-lobby.png`

### AC15 注册格式、重复用户名、注册后自动登录 — 达标（met）

- 预期：用户名 2 位/17 位/含非法字符、密码 5 位/33 位、两次密码不一致、未填、重复用户名均被拒且在对应项旁说明原因、不创建账号；3 位、16 位、中文用户名，6 位、32 位密码可注册；注册后直接进大厅，顶栏 1000/0。
- 看到：上述 8 种无效输入在界面上都停留在 `/register`，在对应输入框下方显示原因（“用户名需为 3～16 位中文、字母、数字或下划线”“密码需为 6～32 位”“两次输入的密码不一致”“请输入用户名/请输入密码/请再输入一次密码”“该用户名已被注册，换一个试试”）；接口返回 400 `VALIDATION_FAILED` / 409 `USERNAME_TAKEN`，随后用同样的用户名和密码登录均 401（未创建账号）。有效边界 `tj2`（3 位）、16 位用户名配 32 位密码、中文用户名注册 201；界面注册中文用户名“玩家s4k4”后直接进入大厅，顶栏积分 1000、筹码 0。
- 证据：`evidence/AC15-steps.md`、`evidence/AC15-api.jsonl`、`evidence/AC15-01-short-username.png`、`evidence/AC15-02-bad-chars.png`、`evidence/AC15-03-short-password.png`、`evidence/AC15-04-mismatch.png`、`evidence/AC15-05-empty.png`、`evidence/AC15-06-duplicate.png`、`evidence/AC15-08-lobby-after-register.png`

### AC2 开房间、他人看到并加入、互相可见 — 达标（met）

- 预期：A 在大厅选游戏开房间；B 在大厅看到并加入；双方在房间内看到对方（象棋含积分）。
- 看到：象棋：A 用“开房间”弹窗选“中国象棋 · 盲棋 / 联机对战”，填房间名“AC2象棋frl”创建，进入 `/xiangqi?room=8553` 显示“等待对手加入”；B 在大厅看到卡片“AC2象棋frl 等待中 房间号 8553 · 房主 t_23t2gmhn（积分 1000） 1/2 加入”，点“加入”进入同一房间，双方页面信息栏与“双方已就位”卡片都显示对方用户名与“积分 1000”。德扑：P 选“德州扑克”开“AC2牌桌61t”（房间号 4184），确认“带入 1,000 入座”后坐下；Q 在大厅德扑列表看到卡片“等待中 … 1/9 入座”，点“入座”、确认并坐下后，双方牌桌上都在对应座位看到对方用户名与 1,000。
- 证据：`evidence/AC2-steps.md`、`evidence/AC2-poker-steps.md`、`evidence/AC2-api.jsonl`、`evidence/AC2-poker-api.jsonl`、`evidence/AC2-02-create-dialog-filled.png`、`evidence/AC2-04-B-lobby-sees-room.png`、`evidence/AC2-05-B-in-room.png`、`evidence/AC2-06-A-sees-B.png`、`evidence/AC2-09-Q-lobby-sees-table.png`、`evidence/AC2-10-Q-seated-sees-P.png`、`evidence/AC2-11-P-sees-Q.png`

### AC12 最多 9 人、至少 2 人开局、无电脑玩家 — 达标（met）

- 预期：1 人在座不发牌、显示“等待其他玩家入座”；第 2 人入座后 5 秒开第一手；9 人坐满后第 10 人无法入座并提示“牌桌已满”；桌上没有电脑玩家。
- 看到：1 人在座时 `status=waiting`、`hand=null`，再等 6 秒仍未发牌，页面中央“等待其他玩家入座…（当前 1/9）”；第 2 人入座后 `nextHandAt` 为 4,998 ms 后，实测约 5.1 秒开始第一手；9 个座位全部为测试账号；第 10 人在大厅看到卡片“已满 … 9/9 人数已满”且无按钮，直接打开牌桌地址并点“带入 1,000 入座”后弹出“牌桌已满 / 这张牌桌已经坐满 9 人，无法入座。”与“回到大厅换一桌”；接口 `join` 返回 409 `ROOM_FULL`“牌桌已满”。座位上只有真人测试账号，没有电脑玩家。
- 证据：`evidence/AC12-steps.md`、`evidence/AC12-api.jsonl`、`evidence/AC12-01-one-player-waiting.png`、`evidence/AC12-02-two-players-hand-started.png`、`evidence/AC12-03-nine-seated.png`、`evidence/AC12-04-lobby-full-card.png`、`evidence/AC12-06-10th-table-full.png`

### AC18 房间列表状态、房间关闭与房主移交 — 达标（met）

- 预期：已有 2 人的象棋房间、坐满的德扑牌桌没有可点的加入按钮，只显示“对局进行中”/“人数已满”；牌局进行中有空位的牌桌可入座、从下一手开始拿牌；房主离开后剩下的人成为房主；没人后房间从列表消失。
- 看到：已有 2 人的象棋房间卡片为“对局中 … 2/2 对局进行中”，置灰、无按钮，接口加入 409 `ROOM_NOT_JOINABLE`；坐满牌桌卡片“已满 … 9/9 人数已满”、无按钮（见 AC12）；牌局进行中的牌桌卡片“可入座 … 2/9 入座 / 牌局进行中，入座后从下一手开始参与”，R 入座后座位显示“下一手参与”，本手 `waitingNextHand=true`、`myHole=null`，第 2 手开始后 R 拿到两张底牌、`inHand=true`；房主 A 离开后 B 的信息栏显示“房主”，大厅卡片房主变为 B、状态回到“等待中 1/2 加入”；B 也离开后刷新大厅该房间卡片消失，接口搜索 total=0，取状态 404。
- 证据：`evidence/AC18-steps.md`、`evidence/AC2-poker-steps.md`、`evidence/AC18-api.jsonl`、`evidence/AC18-01-C-lobby-xiangqi-full-room.png`、`evidence/AC18-02-poker-open-in-hand.png`、`evidence/AC18-03-R-seated-waiting-next-hand.png`、`evidence/AC18-04-R-next-hand-has-cards.png`、`evidence/AC18-06-B-now-owner.png`、`evidence/AC18-07-lobby-owner-B.png`、`evidence/AC18-08-lobby-room-gone.png`、`evidence/AC12-04-lobby-full-card.png`

### AC3 将帅明摆、30 子盖住且随机打乱 — 达标（met）

- 预期：开局 e0 帅、e9 将明摆；其余 30 子（每方 15）盖在标准开局位置，页面与接口都不显示种类；连开多局排列不全相同。
- 看到：4 局联机对局开局时，明子只有 `e0 红帅`、`e9 黑将`，暗子 30 枚（红 15/黑 15）都在标准开局位置（a0 b0 c0 d0 f0 g0 h0 i0 b2 h2 a3 c3 e3 g3 i3 及黑方对称位置）。页面棋盘上 30 个“暗子”按钮全部显示“暗”，棋盘 DOM 中没有任何种类词；A 页面实际收到的 17 个 `state` 响应与每局玩家接口快照中，暗子都只有 `side`、`hidden:true`，没有 `type`。用造数入口 `layout`（只读，仅用于比较真实排列）对比 4 局：6 对两两都不同，且每局红方暗子只在红方开局位置、种类集合为车马相士炮各 2、兵 5（按方打乱，A-03）。
- 证据：`evidence/AC3-AC16-steps.md`、`evidence/AC3-layouts.txt`、`evidence/AC3-board-dom-game1.html`、`evidence/AC3-page-state-response-sample.json`、`evidence/AC3-AC16-api.jsonl`、`evidence/AC3-01-A-opening-board.png`、`evidence/AC3-02-B-opening-board.png`

### AC16 准备开局、红黑随机、再来一局 — 达标（met）

- 预期：只一方准备不开局；双方都准备后开局，红黑随机，红方先走；结束后双方再点“准备”开新局、暗子重新随机；人机玩家执红，可直接再来一局。
- 看到：只有 A 点“准备”时 `phase=ready`、`game=null`，页面显示 A“已准备”、B“未准备”；B 也点“准备”后立即开局，`turn=red`。4 局中红方分配依次为 B、A、A、B（随机，两人都执过红）。第 1 局结束后在结果框点“再来一局”并在房间点“准备”，双方都准备后开第 2 局（gameNo=2），排列与上局不同（见 AC3）。人机：创建后立即 `phase=playing`、玩家 `mySide=red` 先走，对手“电脑/黑”；认输后结果框点“再来一局”直接开第 2 局（gameNo=2），玩家仍执红，暗子排列与上局不同。
- 证据：`evidence/AC3-AC16-steps.md`、`evidence/AC3-AC16-api.jsonl`、`evidence/AC16-01-only-A-ready.png`、`evidence/AC16-02-B-sees-A-ready.png`、`evidence/AC16-03-A-game-ended.png`、`evidence/AC16-04-A-game2-started.png`、`evidence/AC16-06-ai-start.png`、`evidence/AC16-07-ai-ended.png`、`evidence/AC16-08-ai-rematch.png`

### AC4 暗子第一次按位置走法走、走后翻开 — 达标（met）

- 预期：暗子第一次只能按所在开局位置的种类走（含蹩腿、塞眼、隔子吃、未过河兵只能前进一步等限制），不符被拒并提示“这枚暗子在X位上，只能按X的走法走”，局面不变；走完翻开为真实种类，双方可见，其他暗子仍盖着；第一步可以吃子，被吃暗子翻开进被吃区（FR-024、FR-025）。
- 看到：界面：红方点 b0 暗子（马位，造数设定真实为车）只提示“走到 a2/c2/d1”三个马步；点 b1 弹出“这枚暗子在马位上，只能按马的走法走”，b0 仍为暗子；点“走到 c2”后红黑两方页面 c2 都显示“c2 红车”，同方 h0 仍为“h0 红暗子”，着法记录“红：马八进七（暗子·马位，翻开为【车】）”。接口规则用例（10 组 23 步）全部符合：车位/马位/象位/士位/炮位/兵位暗子按位置走法成功，违反时 422 `HIDDEN_PATTERN` 并给出对应位置种类；车位暗子不能越子、象位暗子塞眼、马位暗子蹩腿、兵位暗子横走/走两步/后退均被拒；黑方马位暗子同样；炮位暗子隔一子吃黑方马位暗子成功，被吃暗子翻开为马进入黑方被吃区。
- 证据：`evidence/AC4-AC6-rule-cases.md`、`evidence/AC4-AC6-api.jsonl`、`evidence/AC4-AC7-ui-steps.md`、`evidence/AC4-01-red-select-hidden-horse-pos.png`、`evidence/AC4-02-red-illegal-hidden-move-toast.png`、`evidence/AC4-03-red-after-reveal.png`、`evidence/AC4-04-black-sees-reveal.png`

### AC5 翻开后按真实种类走 — 达标（met）

- 预期：已翻开的棋子按真实种类的正常走法走，不符被拒并提示原因；走后自己被将、将帅照面的走子被拒（FR-026、FR-028）。
- 看到：马位暗子走 b0→c2 翻开为车后，c2→d4（马步）被拒“车只能直走”，c2→c7（车步）成功。明马走直线被拒、蹩腿被拒、日字成功；明炮斜走被拒、隔子吃成功；未过河兵横走/后退被拒、前进成功；过河兵后退被拒、横走成功；明车越子被拒；象塞眼被拒、走直线被拒；吃自己的子被拒“不能吃自己的棋子”；被牵制的车离开将线被拒“这样走后自己的将帅会被将，不能走”；帅走到与黑将同列无子照面被拒（第一批 AC6-7 中 e2→f2 对 f9 黑将）。将军后黑方快照 `inCheck=black`。
- 证据：`evidence/AC4-AC6-rule-cases.md`（含“补充”节）、`evidence/AC4-AC6-api.jsonl`、`evidence/AC4-AC6-api-part2.jsonl`

### AC6 士象过河、士出九宫 — 达标（met）

- 预期：翻开后在本方阵地的象、士可过河，士可出九宫；翻开时已在对方阵地的士、象可留在那里并继续按走法走；系统不以“不能过河/不能出九宫”拒绝；将帅仍只在九宫（FR-027）。
- 看到：红明象 c4→e6 过河成功；红明士 f2→g3→h4→g5 出九宫并过河成功；车位暗子（真实为象）a0→a7 过河后翻开为象，继续 a7→c9→e7→c5 成功；车位暗子（真实为士）a0→a7 翻开为士，继续 a7→b8→c7 成功；兵位暗子（真实为士）a3→a4 翻开后 a4→b5 斜走过河成功；黑明象 c5→e3 过河、黑明士 d7→c6 成功。士直走/斜走两步仍被拒“士只能斜走一步”，过河象仍受塞眼限制；帅 e2→e3、f2→g2，黑将 d9→c9 被拒“将帅不能走出九宫”。
- 证据：`evidence/AC4-AC6-rule-cases.md`、`evidence/AC4-AC6-api.jsonl`、`evidence/AC4-AC6-api-part2.jsonl`

### AC7 联机同步、轮流走子、将死/困毙判胜负 — 达标（met）

- 预期：一方走子后另一方棋盘出现同一步；非轮到方走子被拒“还没轮到你走”；将死或困毙时对局结束，双方看到胜负与原因。
- 看到：黑方在红方回合点 i9 再点 i8，页面提示“还没轮到你走”，接口 409 `NOT_YOUR_TURN`；红方 b0→c2 后黑方页面同步出现“c2 红车”；黑方 i9→i8 后红方页面 i8 出现“黑车”、i9 为空，状态栏“轮到你走”。将死：红方在界面上走 b1→b9，`result.reason=checkmate`，红方结果框“你赢了 / 你将死了对方 / 1000 → 1010（+10）”，黑方“你输了 / 你被将死了 / 1000 → 990（−10）”。困毙：第 2 局红方走 a8→b8 后黑方未被将军（`inCheck=null`）且无子可走，`reason=stalemate`，红方“你赢了 / 对方无子可走（困毙）990 → 1000（+10）”，黑方“你输了 / 你无子可走（困毙）1010 → 1000（−10）”。
- 证据：`evidence/AC4-AC7-ui-steps.md`、`evidence/AC4-AC7-ui-api.jsonl`、`evidence/AC7-01-black-not-your-turn.png`、`evidence/AC7-02-red-sees-black-move.png`、`evidence/AC7-04-red-checkmate-win.png`、`evidence/AC7-05-black-checkmate-lose.png`、`evidence/AC7-06-stalemate-red-win.png`、`evidence/AC7-07-stalemate-black-lose.png`

### AC8 和电脑下盲棋 — 达标（met）

- 预期：玩家能开人机对局（执红先走）；轮到电脑时自动走出符合盲棋规则的一步；对局能进行到分出胜负（FR-021）。
- 看到：在“开房间”弹窗选“和电脑对战”创建后立即开局，玩家执红、电脑执黑“一种难度 · 不计时”；玩家走 a3→a4 后约 1 秒电脑应着“黑：炮2进7（暗子·炮位，翻开为【卒】），吃【炮】”（炮位暗子按炮的走法隔子吃），状态回到“轮到你走”。之后玩家用随机合法着与电脑自动对弈，电脑共走 33 步全部被服务端接受，对局以 `perpetual_check`（电脑长将判负）结束。指定一步杀局面：玩家在界面走 b1→b9 将死电脑，显示“你赢了 / 你将死了对方 · 人机对战”；轮到电脑的一步杀局面，电脑走出杀着“车2进8”，玩家显示“你输了 / 你被将死了”。
- 证据：`evidence/AC8-steps.md`、`evidence/AC8-api.jsonl`、`evidence/AC8-random-game-moves.json`、`evidence/AC8-01-create-ai-dialog.png`、`evidence/AC8-02-ai-thinking.png`、`evidence/AC8-03-ai-replied.png`、`evidence/AC8-04-random-game-ended.png`、`evidence/AC8-05-player-mates-ai.png`、`evidence/AC8-06-ai-mates-player.png`

### AC9 象棋积分 1000、±10、最低 0、人机不计 — 达标（met）

- 预期：新号 1000；联机赢 +10、输 −10；0 分输后仍 0（结算前不足 10 扣到 0）；人机胜负积分不变；顶栏、个人信息与结算后数值一致。
- 看到：新注册账号顶栏与 `/api/me` 均为 1000（AC1、AC15）。联机将死 1000→1010 / 1000→990，困毙 990→1000 / 1010→1000，认输 1000→990 / 1000→1010（AC7、AC17）。积分设为 0 的玩家认输后结果框“0 → 0（±0）积分最低为 0，已为 0 时输棋不再扣分。”，顶栏 0，对手 1000→1010；积分 5 的玩家输后 5→0（−5）。人机赢、输、长将判负后积分均为 1000→1000（±0）并注明“和电脑对战不计积分”。赢家回大厅后顶栏“象棋积分 1010”，个人信息“象棋积分 1010 / 德扑账户筹码 0”，与接口一致。和棋时双方 1000 不变。
- 证据：`evidence/AC9-AC17-steps.md`、`evidence/AC9-AC17-api.jsonl`、`evidence/AC9-01-zero-score-lose.png`、`evidence/AC9-02-winner-profile.png`、`evidence/AC7-04-red-checkmate-win.png`、`evidence/AC7-05-black-checkmate-lose.png`、`evidence/AC8-05-player-mates-ai.png`、`evidence/AC8-06-ai-mates-player.png`

### AC17 认输、求和、对局中离开 — 达标（met）（第 2 轮复验）

- 预期：认输方判负并按 AC9 结算（1000→990 / 1000→1010）；求和被拒对局继续、求和方看到答复，同意为和棋、双方积分不变；对局中离开先弹确认框说明积分变化，确认后按认输判负并结算；按 FR-033，结算后结果框显示“结算前 → 结算后”与变化值，留在房间的一方也看到（FR-031、FR-033）。
- 第 1 轮不符：对局中一方离开后，留下的赢家页面立即变为“等待对手加入”，没有结果框与积分变化。
- 第 2 轮看到（离开）：A、B 新注册（1000），B 在大厅点房间卡片“加入”，双方点“准备”开局。A 点“离开”，确认框“对局进行中离开房间按认输处理：象棋积分 1000 → 990（−10）”，点“确认离开”后 A 回到大厅。B 页面在 A 离开后 0.4 s、1.5 s、3 s、6 s、12 s 都显示结果框“你赢了 / 对手在对局中离开，按认输处理 / 象棋积分 1000 → 1010（+10）/ 回到大厅、再来一局”，状态栏“对局结束”；B 收到的状态是 `phase=ended, reason=leave`，`settlement.applied=true`，前后积分 1000→1010 / 1000→990，之后没有再被 `waiting` 覆盖。`/api/me`：A 990、B 1010；B 顶栏“象棋积分 1010”。390 宽下结果框完整显示，`scrollWidth=390`。大厅中该房间显示 1 人、可加入；新玩家 C 加入后，B 的结果框关闭、状态栏变为“双方就位，等待准备”（实现报告已申报的行为）。
- 第 2 轮看到（认输、求和回归）：A 认输确认框“认输按输棋结算：象棋积分 1000 → 990（−10）”，确认后 A“你输了 / 你认输了 · 1000 → 990（−10）”，B“你赢了 / 对手认输 · 1000 → 1010（+10）”，接口一致。新房间中 A 求和，B 看到“同意/拒绝”，拒绝后 A 看到“对手拒绝了求和，对局继续”，`phase=playing`；再次求和、B 同意后双方“和棋 / 双方同意和棋 · 990 → 990（±0）”“1010 → 1010（±0）”，`reason=draw_agreed`，积分不变。
- 证据：`evidence/AC17-r2-leave-steps.md`、`evidence/AC17-r2-api.json`、`evidence/AC17-r2-01-A-playing.png`、`evidence/AC17-r2-02-A-leave-confirm.png`、`evidence/AC17-r2-03-B-400ms-after-A-left.png`、`evidence/AC17-r2-04-B-3000ms-after-A-left.png`、`evidence/AC17-r2-05-B-12000ms-after-A-left.png`、`evidence/AC17-r2-06-B-result-mobile.png`、`evidence/AC17-r2-07-B-after-C-joined.png`、`evidence/AC17-r2-resign-draw-steps.md`、`evidence/AC17-r2-08-A-resign-lose.png`、`evidence/AC17-r2-09-B-resign-win.png`、`evidence/AC17-r2-10-B-draw-offer.png`、`evidence/AC17-r2-11-A-draw-declined.png`、`evidence/AC17-r2-12-A-draw-agreed.png`；第 1 轮的不符证据保留在 `evidence/AC17-leave-recheck-steps.md`

### AC10 德扑发牌、四轮下注、摊牌分池、底牌保密 — 达标（met）

- 预期：每人 2 张底牌，公共牌按翻牌 3、转牌 1、河牌 1 依次发出，四轮依次下注；摊牌按牌型判定赢家并分池（含边池、退回未被跟注部分）；玩家看不到他人未亮的底牌与未发的公共牌，弃牌者底牌始终不显示（FR-042、FR-043）。
- 预期数值（用造数入口 next-hand 指定牌序，庄家座位 1）：第 1 手 座位1 Q♠Q♦、座位2 A♥K♥、座位3 7♣2♦，公共牌 K♦9♥4♠/3♣/8♥；座位1、2 跟注、座位3 过牌，翻牌座位2 下注 20、座位3 弃牌、座位1 跟注，转牌河牌都过牌 → 底池 70 归座位2（一对 K），盈亏 −30/+40/−10。第 2 手三人全下（桌上 970/1040/990），座位1 A♠A♦、座位3 K♠K♦、座位2 7♥2♣ → 主池 970×3=2,910 归座位1，边池 (990−970)×2=40 归座位3，座位2 多出的 50 退回；盈亏 +1,940/−990/−950。
- 看到：第 1 手 button=0、sb=1、bb=2，盲注 5/10；翻牌前每人页面只显示自己的两张牌（他人为“盖着的牌”），翻牌后公共牌 3 张、转牌 4 张、河牌 5 张依次出现；逐阶段检查三人的接口快照与页面牌名，均未出现他人底牌或未发公共牌。摊牌 `shown` 只含座位1、2，底池 70 归座位2“一对”，盈亏 −30/+40/−10 与预期一致；弃牌的座位3 底牌在摊牌后仍不出现在他人快照中。第 2 手结果 `pots=[2910 → 座位1, 40 → 座位3]`，结束后桌上筹码 2,910/50/40，账户盈亏 +1,940/−990/−950，与预期一致；页面摊牌时各座位显示牌型与“赢 2,910”“赢 40”。
- 证据：`evidence/AC10-steps.md`、`evidence/AC10-api.jsonl`、`evidence/AC10-01-preflop-seat0.png`、`evidence/AC10-01-preflop-seat1.png`、`evidence/AC10-01-preflop-seat2.png`、`evidence/AC10-02-flop-seat1.png`、`evidence/AC10-03-turn-seat0.png`、`evidence/AC10-04-river-seat2-folded.png`、`evidence/AC10-05-showdown-seat0.png`、`evidence/AC10-05-showdown-seat2.png`、`evidence/AC10-06-hand2-facing-allin-seat2.png`、`evidence/AC10-07-hand2-sidepots-seat1.png`

### AC11 账户筹码可为负、负数可入座、不影响积分 — 达标（met）

- 预期：输牌后账户为负并显示负号；负数账户可入座、获得 1,000 带入；结算后输赢计入账户，再输继续从负数扣；象棋积分不变（FR-040、FR-044、A-07）。
- 看到：AC10 中新账号输牌后账户 0→−30、0→−10，顶栏显示“−10”（红色）。账户预设 −2,350 的玩家 N：大厅顶栏“−2,350”；入座确认框显示“带入筹码 1,000（固定，不可修改）/ 你的账户筹码 −2,350 / 账户筹码为 0 或负数也可以入座 … 筹码不与真钱挂钩”；入座后桌上筹码 1,000。第 1 手在界面点“全下”输光，账户 −2,350→−3,350；第 2 手自动再带入后弃牌，账户 −3,350→−3,355；离桌后仍为 −3,355。全过程象棋积分 1000 不变，顶栏“−3,355 / 1000”，个人信息一致。
- 证据：`evidence/AC11-AC19-steps.md`、`evidence/AC11-AC19-api.jsonl`、`evidence/AC10-05-showdown-seat2.png`、`evidence/AC11-01-negative-account-lobby.png`、`evidence/AC11-02-sit-confirm-negative.png`、`evidence/AC11-03-negative-seated.png`、`evidence/AC11-05-hand1-N-busted.png`、`evidence/AC11-07-hand2-settlement.png`、`evidence/AC11-08-profile-negative.png`

### AC19 盲注 5/10、5 秒自动开局、自动再带入 — 达标（met）

- 预期：小盲 5、大盲 10；满 2 人 5 秒后开第一手，每手结束 5 秒后开下一手；桌上筹码为 0 的玩家下一手自动带 1,000 参与，账户不因再带入变化（FR-041、FR-042、FR-045、A-07）。
- 看到：三人桌 sb 下 5、bb 下 10；两人桌（单挑）庄家下小盲 5、对方大盲 10，第 2 手庄家轮转到另一人并由其下小盲。第 2 人入座到第一手开始约 5.1～5.2 秒（AC12、AC11），第 1 手结束到第 2 手开始约 5.15 秒。N 第 1 手输光（桌上 0）后，第 2 手开始时桌上筹码+下注合计 1,000、自动参与，账户仍为 −3,350（只在第 1 手结算时扣 1,000）。
- 证据：`evidence/AC11-AC19-steps.md`、`evidence/AC11-AC19-api.jsonl`、`evidence/AC12-steps.md`、`evidence/AC11-04-hand1-preflop-N.png`、`evidence/AC11-06-hand2-rebuy.png`、`evidence/AC10-01-preflop-seat0.png`

### AC13 象棋 60 秒超时判负、德扑 30 秒自动弃牌 — 达标（met）

- 预期：联机象棋轮到的一方 60 秒不走，对局结束判其负，双方看到“超时判负”，积分 ±10；剩余不到 10 秒有醒目提示；德扑轮到的玩家 30 秒不行动被自动弃牌，并告诉本人（FR-035、FR-047、A-06）。人机对局玩家超时判负、积分不变（FR-053）。
- 看到（真实等待，未用造数缩短）：象棋开局时红方截止时间为 59.8 秒后；剩余 8 秒时红方页面倒计时“0:08”变红，顶部提示“还剩不到 10 秒！60 秒内不走子将超时判负。”，黑方同时看到红方倒计时；到时 `reason=timeout`，红方“你输了 / 你 60 秒内未走子，超时判负 1000 → 990（−10）”，黑方“你赢了 / 对手 60 秒内未走子，超时判负 1000 → 1010（+10）”。德扑第 1 手行动者截止时间为 30.0 秒后，双方都看到行动者座位倒计时；到时 `lastAction=timeout_fold`、`folded=true`，本人页面提示“你已超时，被自动弃牌”，对手赢得底池。人机对局用 deadline 造数缩短后玩家超时判负，“1000 → 1000（±0）和电脑对战不计积分”。
- 证据：`evidence/AC13-steps.md`、`evidence/AC13-api.jsonl`、`evidence/AC13-01-poker-actor-countdown.png`、`evidence/AC13-02-poker-other-sees-countdown.png`、`evidence/AC13-03-poker-under-10s.png`、`evidence/AC13-04-poker-timeout-folded-self.png`、`evidence/AC13-05-poker-timeout-other.png`、`evidence/AC13-06-xq-red-under-10s.png`、`evidence/AC13-07-xq-black-sees-red-countdown.png`、`evidence/AC13-08-xq-red-timeout-lose.png`、`evidence/AC13-09-xq-black-timeout-win.png`、`evidence/AC13-10-ai-timeout.png`

### AC20 本手中离桌视为弃牌、连续 2 手超时自动离桌 — 达标（met）

- 预期：本手进行中离桌（确认后）视为弃牌，已下注不退回，本手结束时账户扣已投入额，座位释放，回到大厅；连续 2 手因超时被自动弃牌的玩家自动离桌，座位变空（FR-046、FR-047）。
- 预期数值：三人桌座位1 翻牌前加注到 50、两人跟注，翻牌时座位1 离桌 → 底池 150 只由座位2、3 争夺，座位1 本手 −50。
- 看到：座位1 在翻牌阶段点“离桌”，确认框“本手进行中离桌视为弃牌，本手已下注的筹码不退回。离桌后账户筹码 0”，点“离桌回大厅”后回到 `/lobby?game=poker`；牌桌上座位1 立即为空，底池 150、`eligibleSeats=[1,2]`；本手结束结算 −50/−50/+100，离桌玩家账户 −50。连续超时：N 第 1 手超时 `timeout_fold`、`timeoutStreak=1`，第 2 手再超时 `timeoutStreak=2`，第 3 手开始时 N 的座位已为空，牌桌只剩两人；N 页面提示“你连续 2 手超时被自动弃牌，已自动离桌，座位已释放。”（超时等待用 deadline 造数缩短为 0.5 秒；30 秒真实等待见 AC13）。
- 证据：`evidence/AC20-steps.md`、`evidence/AC20-api.jsonl`、`evidence/AC20-01-leave-confirm-mid-hand.png`、`evidence/AC20-02-after-leave-lobby.png`、`evidence/AC20-03-N-timeout-hand1.png`、`evidence/AC20-04-M-sees-seat-empty.png`、`evidence/AC20-05-N-auto-left.png`

### AC14 掉线后限时内重新登录回到原对局 — 达标（met）

- 预期：对局中掉线的玩家，对方看到“掉线中”与剩余重连时间；限时内重新登录直接回到原对局，看到当前局面并能继续；登录页提示有进行中的对局与剩余时间；对面看到已重连；超限按 AC13 处理（FR-050～FR-053）。
- 看到：象棋：红方走一步后轮到黑方（剩余 59 秒），关闭黑方浏览器约 11 秒后红方快照 `connected=false`，红方页面黑方名牌显示“掉线中”，顶部“对手 … 掉线了，正在等待重连：剩余 49 秒，超时未回来判对手负。”；黑方在新浏览器登录，登录页显示“你有一局进行中的对局（中国象棋 · 房间 5223），行动限时剩余 48 秒。正在回到对局…”，随后自动进入 `/xiangqi?room=5223`，棋盘与掉线前完全一致、着法记录在、剩余时间按原截止时间继续（43 秒），红方看到其恢复在线；黑方在界面走 a6→a5 成功。超限：红方在自己回合掉线，截止时间（deadline 造数缩短）到后 `reason=timeout`，黑方赢 +10、红方 −10；红方再登录后回到房间看到“你输了 / 超时判负 1000 → 990”。德扑：轮到 N 行动时关闭 N 浏览器，约 10 秒后 M 看到“掉线中”；N 重新登录，登录页提示“你有一局进行中的对局（德州扑克 · 房间 7438），行动限时剩余 20 秒”，自动回到牌桌，底牌（2♥3♣）、轮到自己、剩余时间、各人筹码与下注都与掉线前一致，点“过牌”继续到翻牌。
- 证据：`evidence/AC14-steps.md`、`evidence/AC14-api.jsonl`、`evidence/AC14-black-state-after-reconnect.json`、`evidence/AC14-01-red-sees-black-offline.png`、`evidence/AC14-02-black-login-notice.png`、`evidence/AC14-03-black-back-in-game.png`、`evidence/AC14-04-red-sees-black-reconnected.png`、`evidence/AC14-05-black-wins-red-offline-timeout.png`、`evidence/AC14-07-red-after-timeout-relogin.png`、`evidence/AC14-08-poker-M-sees-N-offline.png`、`evidence/AC14-09-poker-N-login-notice.png`、`evidence/AC14-10-poker-N-back.png`

### LF-001 登录页与注册页 — 达标（met）

- 预期：卡片居中，上方有“DeonGame”和“对战游戏大厅”，并列出两款游戏；没有找回密码或第三方登录入口（对照原型 login.html、register.html）。
- 看到：桌面与 390 宽度下，登录页与注册页都是一张居中卡片，上方“DeonGame / 对战游戏大厅”（注册页为“对战游戏大厅 · 注册新账号”），下方有“中国象棋 · 盲棋”“德州扑克”两个标签，版式与原型一致；页面上没有“找回密码”或第三方登录；两种宽度都没有横向滚动（scrollWidth = 视口宽度）。
- 证据：`evidence/LF-app-steps.md`、`evidence/LF-app-login-desktop.png`、`evidence/LF-app-register-desktop.png`、`evidence/LF-app-login-mobile.png`、`evidence/LF-app-register-mobile.png`、`evidence/LF-proto-login-desktop.png`、`evidence/LF-proto-register-desktop.png`

### LF-002 顶栏与个人信息 — 达标（met）

- 预期：顶栏左侧为标识与当前位置，右侧依次为象棋积分、德扑筹码（负数醒目）、头像；点头像显示用户名、积分、账户筹码、两者互不影响的说明和“退出登录”。
- 看到：大厅、象棋、德扑页顶栏左侧“DeonGame / 游戏大厅（中国象棋 · 盲棋、德州扑克）”，右侧“♜象棋积分 1000”“♠德扑筹码 −2,350”（红色）与头像加用户名；点头像弹出用户名、注册日期、象棋积分、德扑账户筹码（−2,350 红色）、说明“积分只在联机象棋中变化；德扑筹码只记德扑累计盈亏，可以为负，两者互不影响。”和“退出登录”，与原型一致。
- 证据：`evidence/LF-app-profile-desktop.png`、`evidence/LF-app-profile-mobile.png`、`evidence/LF-app-lobby-poker-desktop.png`、`evidence/LF-proto-lobby-state7-desktop.png`、`evidence/AC11-08-profile-negative.png`

### LF-003 大厅布局 — 达标（met）

- 预期：左侧两张游戏卡片（选中的高亮）与“我的战绩”；右侧标题、刷新、开房间、三种筛选；房间卡片网格显示房间名、状态、房间号、房主、座位圆点、人数和按钮；不能加入的卡片置灰、无按钮，只显示“对局进行中/人数已满”。
- 看到：桌面版式与原型 lobby.html 一致：左侧游戏卡片（选中的金色边框）、“我的战绩”（积分、德扑账户筹码、计分规则）；右侧“中国象棋 · 盲棋 房间/德州扑克 牌桌”、搜索、刷新、开房间，“全部/可加入/对局中/已满”筛选；卡片显示名称、状态标签、房间号、房主（象棋含积分）、座位圆点与人数、“加入/入座”；2 人象棋房与满员牌桌置灰，只显示“对局进行中”“人数已满”，没有按钮（AC18、AC12 截图）。
- 证据：`evidence/LF-app-lobby-xiangqi-desktop.png`、`evidence/LF-app-lobby-poker-desktop.png`、`evidence/AC18-01-C-lobby-xiangqi-full-room.png`、`evidence/AC12-04-lobby-full-card.png`、`evidence/LF-proto-lobby-desktop.png`

### LF-004 开房间弹窗 — 达标（met）

- 预期：弹窗用卡片选游戏；象棋用两张卡片选“联机对战（分出胜负计积分）/和电脑对战（立即开局；不计积分）”；德扑逐行列出座位数、盲注、带入、行动限时；底部房间名输入框和“取消/创建并进入”。
- 看到：与原型一致：游戏卡片“中国象棋 · 盲棋 / 德州扑克”；象棋时“联机对战 · 等待另一名玩家加入；分出胜负计积分”“和电脑对战 · 立即开局；不计积分”；德扑时逐行“座位数 9（至少 2 人入座开始）/ 盲注 小盲 5 / 大盲 10 / 每次入座带入 1,000（固定）/ 行动限时 30 秒，超时自动弃牌”；底部房间名（默认“用户名 的牌桌”）与“取消”“创建并进入”。手机宽度下同样完整显示。
- 证据：`evidence/LF-app-create-xiangqi-desktop.png`、`evidence/LF-app-create-xiangqi-ai-desktop.png`、`evidence/LF-app-create-poker-desktop.png`、`evidence/LF-app-create-poker-mobile.png`、`evidence/LF-004-01-create-dialog-poker.png`、`evidence/LF-proto-lobby-state6-desktop.png`

### LF-005 象棋棋盘与棋子样式 — 达标（met）

- 预期：木纹棋盘，有“楚河”“漢界”；木质立体棋子、刻字；暗子为红漆金圈/黑漆银圈；棋盘下方有图例。
- 看到：木纹底棋盘，河界写“楚 河 / 漢 界”；明子为浅木色立体棋子、带投影和刻字（帥、將、車、仕、傌、相等）；暗子红方为红漆金圈、黑方为黑漆银圈，标“暗”，一眼可分；棋盘下方有“红漆、黑漆的是暗子（红方/黑方）…”图例。与原型一致。
- 证据：`evidence/AC3-01-A-opening-board.png`、`evidence/LF-app-xiangqi-select-desktop.png`、`evidence/LF-app-xiangqi-mobile-full.png`、`evidence/LF-proto-xiangqi-state4-desktop.png`

### LF-006 棋盘放大且在一屏内 — 达标（met）

- 预期：棋盘按可用宽度与屏幕高度放大，常见电脑屏幕上整块棋盘在一屏内，不滚动就能点到最下一行；右侧为信息栏。
- 看到：1440×900 下棋盘 672×742，底边 y=880（视口 900），最下一行棋子底边 y=856，无需滚动即可点击（AC4、AC7 的走子都在此视口下点击完成）；棋子与提示点随棋盘缩放；信息栏在右侧。（原型第 3 轮该视口下棋盘超出一屏，实现按 LF-006 文字缩小到一屏内，实现报告已说明。）
- 证据：`evidence/LF-app-steps.md`、`evidence/LF-app-xiangqi-select-desktop.png`、`evidence/LF-proto-xiangqi-desktop.png`

### LF-007 象棋信息栏 — 达标（met）

- 预期：双方头像、用户名、红黑、积分（电脑显示“一种难度”）、倒计时、“轮到你走/思考中…”、掉线标记；人机电脑“不计时”；规则提示、被吃的棋子、着法记录、认输/求和（仅联机）/离开；点子后标出可走位置；被将军时棋盘上方醒目“将军”。
- 看到：信息栏包含上述全部内容；人机对局电脑卡片“电脑 · 黑 · 一种难度 · 不计时”，没有“求和”按钮；对手掉线时显示“掉线中”；选中棋子后棋盘出现蓝色可走点；被将军时棋盘中央红色大字“将 军”、状态栏“将军！你被将军了 · 轮到你走”。
- 证据：`evidence/LF-app-xiangqi-select-desktop.png`、`evidence/LF-app-xiangqi-check-black-mobile.png`、`evidence/AC16-08-ai-rematch.png`、`evidence/AC14-01-red-sees-black-offline.png`、`evidence/AC13-06-xq-red-under-10s.png`

### LF-008 象棋结果框 — 达标（met）

- 预期：对局结束弹出结果框：“你赢了/你输了/和棋”、原因与对手、“象棋积分 结算前 → 结算后（变化值）”；0 分输、和棋、人机各有说明；底部“回到大厅”“再来一局”（原型列出的赢、输、0 分时输、超时判负、和棋、人机分出胜负几种状态）。
- 看到：上述状态都弹出结果框，内容与原型一致：赢“1000 → 1010（+10）”、输“1000 → 990（−10）”、0 分输“0 → 0（±0）积分最低为 0，已为 0 时输棋不再扣分。”、超时“你 60 秒内未走子，超时判负”、和棋“和棋双方积分不变。”、人机“和电脑对战不计积分，积分保持不变。”，底部“回到大厅”“再来一局”。手机宽度下完整显示。（对局中对手离开时留下的一方没有结果框，已在 AC17 判不达标。）
- 证据：`evidence/AC7-04-red-checkmate-win.png`、`evidence/AC7-05-black-checkmate-lose.png`、`evidence/AC9-01-zero-score-lose.png`、`evidence/AC13-08-xq-red-timeout-lose.png`、`evidence/AC17-06-draw-agreed-A.png`、`evidence/AC8-06-ai-mates-player.png`、`evidence/LF-app-xiangqi-result-black-mobile.png`、`evidence/LF-proto-xiangqi-state5-desktop.png`

### LF-009 德扑牌桌布局 — 达标（met）（第 3 轮复验）

- 预期：绿色台面、木色边框椭圆牌桌，在标题行下方；9 个座位均匀分布、自己在正下方；手牌在座位框内名字上方；下注筹码在座位与公共牌之间；“D”标记；公共牌和底池在中央；**满 9 人、摊牌、全下时在电脑和手机宽度下都不互相遮挡**；“我的筹码”“本手记录”在牌桌下方（规格 LF-009）。
- 此前不符：第 1 轮手机 390 宽 9 人摊牌时分池标签伸出台面、被右侧座位压住（第 2 轮已修好）；第 2 轮桌面 1440 宽 9 人全下平分、4 个分池摊牌时，标签折成 3～6 行，A♠、10♠ 被上方座位框挡住，“边池 60 → …”被自己的座位框压住（`evidence/LF-009-r2b-desktop-overlap-zoom.png`、`evidence/LF-009-r2c-desktop-overlap-zoom.png`）。
- 第 3 轮做法：按第 2 轮同一造数重现两次——16 位用户名（规格允许的最长，桌 7636）与 10 位普通用户名（桌 3168）。9 人满桌；第 1 手除大盲外弃牌；第 2 手同一牌序，座位0/1/2 全下，形成“主池 2,995 / 边池 10”各 1 名赢家；第 3 手 9 人全下，公共牌 A♠ K♦ Q♥ J♣ 10♠，全员以公共牌顺子平分，形成 4 个池（45/40/6,860/60），每池 9/8/7/6 名赢家（接口结果与第 2 轮完全相同）。座位0、座位4 在 1440 宽、座位7 在 390 宽，摊牌前打开页面、摊牌后截图，并对 5 张公共牌与每个分池标签的四角和中心做“最上层元素”检查、与 9 个座位框做矩形相交检查。
- 第 3 轮看到：
  - 桌面 1440 宽第 3 手（两种用户名、座位0 与座位4 视角一致）：四个分池标签单行、两列两行排在公共牌下方（“主池 45 → 9 人平分”“边池 40 → 8 人平分”“边池 6,860 → 7 人平分”“边池 60 → 6 人平分”，标签 455～505 px），公共牌 369～447 px，全部在台面中央；5 张公共牌与 4 个标签的检查点全部为“ok”（无任何元素压在上面），与 9 个座位框都不相交，座位框彼此不相交，`scrollWidth=1440`。每个赢家座位框内显示“顺子 · 赢 …”，标签的提示文字列出该池全部赢家与牌型。
  - 桌面 1440 宽第 2 手（10 位用户名）：“主池 2,995 → t_4m7d1q8q（一对）”“边池 10 → t_an8jvz2n（一对）”两行，在台面内，不与座位相交，公共牌完整可见。
  - 手机 390 宽（座位7 视角）：第 2 手两个标签、第 3 手四个标签均单行在台面中央（121～269 px 内），公共牌完整可见，检查点全部“ok”，不与座位相交，`scrollWidth=390`。
  - 牌桌其余布局与此前一致：自己在正下方、“D”标记、手牌在座位框内名字上方、“我的筹码”“本手记录”在牌桌下方。
- 结论：满 9 人、全下、摊牌（含 4 个分池多人平分这一最拥挤情况）在电脑和手机宽度下都不互相遮挡，LF-009 达标。
- 证据：`evidence/LF-009-r3-steps.md`、`evidence/LF-009-r3b-steps.md`、`evidence/LF-009-r3-hand3-seat0-desktop.png`、`evidence/LF-009-r3-hand3-seat4-desktop.png`、`evidence/LF-009-r3-hand3-seat7-mobile.png`、`evidence/LF-009-r3-hand3-seat7-mobile-with-dialog.png`、`evidence/LF-009-r3-hand3-seat0-desktop-measure.json`、`evidence/LF-009-r3-hand3-seat4-desktop-measure.json`、`evidence/LF-009-r3-hand3-seat7-mobile-measure.json`、`evidence/LF-009-r3-hand3-result.json`、`evidence/LF-009-r3b-hand2-seat0-desktop.png`、`evidence/LF-009-r3b-hand2-seat7-mobile.png`、`evidence/LF-009-r3b-hand3-seat0-desktop.png`、`evidence/LF-009-r3b-hand3-seat4-desktop.png`、`evidence/LF-009-r3b-hand3-seat7-mobile.png`、`evidence/LF-009-r3b-hand2-seat0-desktop-measure.json`、`evidence/LF-009-r3b-hand3-seat0-desktop-measure.json`、`evidence/LF-009-r3b-hand3-seat7-mobile-measure.json`、`evidence/LF-009-r3b-hand3-result.json`

### LF-010 德扑标题行与操作区 — 达标（met）

- 预期：标题行显示牌桌名、房间号、“x/9 人”、“无限注 · 盲注 5/10”、“行动限时 30 秒”、“离桌”；轮到自己时有弃牌、过牌/跟注、加注按钮及带“½池/1池/全下”快捷键的滑块；摊牌时中央显示主池、边池各分给谁。
- 看到：标题行“LF九人桌t4 / 房间号 4636 / 9/9 人 / 无限注 · 盲注 5/10 / 行动限时 30 秒 / 离桌”；轮到自己时操作区“弃牌”“跟注 5”“加注到 20”、滑块（加注额）与“½池/1池/全下”；摊牌时桌面版中央“主池 2,995 → t_5jow48ce（一对）”“边池 10 → t_bhd09ket（一对）”。
- 证据：`evidence/LF-poker-steps.md`、`evidence/LF-app-poker-myturn-desktop.png`、`evidence/LF-app-poker-showdown-desktop.png`、`evidence/LF-proto-poker-state2-desktop.png`

### LF-011 手机宽度排布 — 达标（met）

- 预期：各页面在手机宽度单列排布、无横向滚动；顶栏积分筹码只保留图标和数值、一行，用户名收进头像菜单；棋盘按屏幕宽度缩放；德扑下注额在座位框内，操作按钮换行，滑块占满一行。
- 看到：登录、注册、大厅、象棋、德扑在 390 宽下 `scrollWidth=390`，无横向滚动，单列排布；顶栏“♜ 1000”“♠ −2,350”加头像，一行显示，用户名在头像菜单里；象棋棋盘 374 宽，按屏宽缩放；德扑座位框内显示“大盲 10”，操作区“弃牌/跟注 5”一行、滑块占满一行、快捷键一行、“加注到 20”一行。（手机摊牌时的遮挡已在 LF-009 判定。）
- 证据：`evidence/LF-app-steps.md`、`evidence/LF-poker-steps.md`、`evidence/LF-app-lobby-xiangqi-mobile.png`、`evidence/LF-app-xiangqi-mobile-full.png`、`evidence/LF-app-poker-myturn-mobile-full.png`、`evidence/LF-app-login-mobile.png`、`evidence/LF-proto-lobby-mobile.png`

## 未申报的自定事项

没有发现意图、规格都没写，实现报告“实现中自定的事项”也没列出的行为。核验中看到的辅助行为都在实现报告中列出：本手结算弹窗、摊牌显示每人牌型、长将判负（S2）、连续超时离桌后留在牌桌页、大厅在房间中时直接回到房间等。

## 观察（不判达标与否）

- 手机宽度大厅：标题与搜索框挤在一行，搜索框占位文字被截成“搜索房间”，“开房间”换到下一行（原型为标题单独一行，搜索、刷新、开房间在下一行）。内容可用。（`evidence/LF-app-lobby-xiangqi-mobile.png`）
- 人机对局中，被吃的红方棋子显示在“黑方暂无被吃的棋子”标题下方，没有单独的“红方”标题，容易误读。（`evidence/AC8-03-ai-replied.png`）
- 象棋房间 2 人、尚未开局时，大厅状态即显示“对局中”，这与 FR-011 的写法一致。
- 大厅空列表图标是麻将“中”字图样。
- （第 2 轮）手机 390 宽下，16 位用户名在德扑座位框里被省略号截短（如“t_qj5qmp…”）；完整名字在“本手记录”中能看到。（`evidence/LF-009-r2-hand2-seat0-mobile.png`）
- （第 3 轮）3 名及以上赢家平分一个池时，中央标签写“N 人平分”，不逐个列名；各赢家在自己座位框里显示“牌型 · 赢 金额”，完整名单在标签提示文字里。这是实现报告“实现中自定的事项”已列出的做法（第 3 次实现），LF-010“摊牌时牌桌中央显示主池、边池各分给谁”此轮不在复验范围，供验收时参考。（`evidence/LF-009-r3b-hand3-seat4-desktop.png`、`evidence/LF-009-r3-hand3-seat0-desktop-measure.json`）
- （第 2 轮）求和后对方同意时，求和方结果框“和棋”出现时，顶部仍短暂显示提示“已向对手发出求和，等待对方答复…”。（`evidence/AC17-r2-12-A-draw-agreed.png`）

## 冒烟的挑选与确认

- 候选：本次端到端用例中挑选覆盖主路径、单独运行较快的两条：`auth.spec.ts`（注册、登录、错误密码、退出再登录）与 `lobby.spec.ts`（开房间、他人看到并加入、互相可见、房主移交、空房关闭）。命令按编码计划 §7.4：`npx playwright test -c e2e/playwright.config.ts e2e/auth.spec.ts`、`npx playwright test -c e2e/playwright.config.ts e2e/lobby.spec.ts`。用时依据计划说明，本步没有运行端到端用例。
- 更新与去掉：实现报告写明“冒烟用例更新：无（项目还没有冒烟集）”，没有需要确认的更新或去掉。

## 汇总

| 结论 | 条目 |
|---|---|
| 达标 | AC1～AC20（AC17 第 2 轮复验达标）；LF-001～LF-011（LF-009 第 3 轮复验达标） |
| 不达标（产品缺陷） | 无 |
| 无法验证 | 无 |

依赖假设的条目：无。所有数值都来自意图、规格与人的回答。

## 进度

- 第 1 轮：AC1～AC20、LF-001～LF-011 全部判完。
- 第 2 轮（recheck）：已验 AC17（达标）、LF-009（不达标）；其余沿用第 1 轮结论。
- 第 3 轮（recheck）：已验 LF-009（达标）；其余沿用此前结论。
- 剩余：无
- 下一步：提交结果信封
