# DeonGame V1 独立测试报告（第 9 步 · 第 5 轮，重验 LF-012；其余沿用第 4 轮）

- 第 5 轮（本轮）：测试环境 `AIDH_SERVICE_DEONGAME_URL`（https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com），候选提交 `33990dbaaf1770fbf71cf1917d8a95ed73def44e`，镜像 `deongame@sha256:5a8b17cf…dbfa3b`，`/healthz` 返回 200。`recheck` 第 5 轮只列 LF-012，本轮只重验 LF-012；AC1～AC24 与 LF-001～LF-011、LF-013～LF-017 沿用第 4 轮结论。本轮新生成的证据以 `R5-` 开头。
- 本轮另做的证据整理：发现前几轮的部分接口记录（不带 `R4-`/`R5-` 前缀的 `*.jsonl`）中留有测试账号的明文密码，已全部替换为 `***`；`evidence/` 中未发现造数口令。
- 第 4 轮：候选提交 `c8396d3e78ccd11ecde1df8826b11eba9889efe2`，镜像 `deongame@sha256:e2ed8a46…6e62`；`verificationScope=full`，按意图第 5 版与修订后的规格全量重验 AC1～AC24、LF-001～LF-017。前几轮的结论针对旧候选版本与旧编号（首版规格的 AC15～AC20 已改号为 AC18～AC23），第 4 轮未沿用，全部重新取证；第 4 轮证据以 `R4-` 开头，不带 `R4-`/`R5-` 前缀的文件不作为结论依据。
- 依据：意图第 5 版 AC1～AC17 与假设 1～11；规格 AC18～AC24、FR、A-01～A-14、观感检查点 LF-001～LF-017；已批准原型第 5 轮（`prototype/`）；编码计划 §4（接口契约）、§6.3（控件名称）、§7（可测性约定）；实现报告“实现中自定的事项”。
- 方法：仓库外的临时 Playwright 脚本（`/tmp/vt`，用完即弃）驱动 Chromium；多人场景用独立的浏览器上下文；每个条目自建 `t_` 开头的测试账号。纯数据规则经公开接口验证并保存接口记录；造数入口只用于计划 §7.2 写明的用途（指定象棋局面、缩短当前行动限时、指定牌序与庄家位、设定账户筹码/积分、结算“确认丢失”故障注入），请求头中的造数口令不写入任何记录。接口记录中的密码字段一律替换为 `***`，不含 Cookie。
- 视口：桌面 1440×900；象棋横幅与“一屏内”按意图假设 11 用 1280×720 与 390×844；手机竖屏 390×844。

## 判定条目与预期结果

| 编号 | 考什么 | 风险 | 预期结果（判定依据） |
|---|---|---|---|
| AC1 | 注册、登录、错误密码被拒 | 高 | 新账号注册成功进大厅；退出后用正确密码登录进大厅；错误密码被拒，提示“用户名或密码错误”，留在登录页、打不开大厅（FR-001～FR-004） |
| AC2 | 开房间、他人看到并加入、互相可见 | 高 | A 开象棋房/德扑桌，B 刷新列表可见并加入/入座；房间内双方看到对方（象棋含积分）（FR-010～FR-014） |
| AC3 | 将帅明摆、30 子盖住、随机 | 高 | 开局 e0 帅、e9 将明摆，其余 30 子盖住，页面与接口都没有种类；连开多局真实排列不全相同（FR-022、FR-023） |
| AC4 | 暗子按位置走法、走后翻开 | 高 | 暗子首步只能按所在开局位置的走法（含蹩腿、塞眼、炮架、兵卒只进一步），否则被拒并提示；走后翻开，双方可见，其余暗子仍盖（FR-024） |
| AC5 | 翻开后按真实种类走 | 高 | 按真实种类走法成功，按其他走法被拒（FR-026、FR-028） |
| AC6 | 士象过河、士出九宫 | 高 | 翻开的象过河、士出九宫成功；已在对方阵地的士象继续走成功；将帅仍限九宫（FR-027） |
| AC7 | 联机同步、轮流、将死/困毙 | 高 | A 走后 B 棋盘出现同一步；非轮到方走子被拒“还没轮到你走”；将死、困毙时对局结束双方显示胜负（FR-029、FR-030） |
| AC8 | 人机对局 | 高 | 人机局玩家执红，电脑自动应合法着，能进行到分出胜负（FR-021） |
| AC9 | 积分 1000/±10/下限 0/人机不计 | 高 | 新号 1000；联机赢 +10、输 −10；5 分输后 0；0 分输后仍 0；人机胜负后不变；顶栏与个人信息一致（FR-033、FR-005） |
| AC10 | 德扑发牌、四轮下注、摊牌、底牌保密（含电脑） | 高 | 每人 2 张底牌，公共牌 3/4/5 张依次出现，按牌型判赢家分池（含边池）；他人（含电脑）未亮底牌、未发公共牌在页面与接口中都不可见（FR-042、FR-043） |
| AC11 | 账户筹码可负、负数可入座、不影响积分 | 高 | 输牌后账户为负并显示负号；负数账户入座得 1,000；再输继续扣；象棋积分不变（FR-040、FR-044） |
| AC12 | 每桌最多 9 名（含电脑）、至少 2 人开局 | 高 | 1 人不发牌；满 2 人（可含电脑）约 5 秒开局；真人+电脑满 9 后真人不能入座（“牌桌已满”，说明含电脑）、不能再加电脑（按钮禁用、空位无“＋ 电脑玩家”、接口 409）（FR-040、FR-041、FR-062） |
| AC13 | 象棋 60 秒判负、德扑 30 秒自动弃牌 | 高 | 象棋超时方“超时判负”并 ±10；德扑超时自动弃牌并告知本人（FR-035、FR-047） |
| AC14 | 掉线限时内重连回到原对局 | 高 | 对方看到“掉线中”与剩余时间；限时内重新登录直接回到原对局，局面一致可继续；超限按 AC13（FR-050～FR-053） |
| AC15 | 1 名真人加电脑补位、能开局、电脑自动行动到结算 | 高 | 房主一人入座后加电脑，人数变“2/9 人 · 含电脑 1”，约 5 秒后发牌；电脑轮到时 1～3 秒内做出合规行动；一手打到结算，房主账户按盈亏计入（FR-060～FR-066） |
| AC16 | 每手盈亏只记一次，重试不重复 | 高 | 正常手：每名真人账户变化恰好等于本手盈亏；注入“提交成功但确认丢失”后，`settlementAttempts≥2`，账户仍只变化一次，之后不再变化；结算框写明“只记一次”说明（FR-044、FR-048） |
| AC17 | 象棋横幅不遮挡标题和房间号，棋盘一屏内 | 高 | 1280×720、390×844 下任一横幅出现时，`#roomTitle`、`#roomNo` 不与横幅相交且可见；90 个格点都在视口内，不滚动（FR-036） |
| AC18 | 注册格式、重复、注册后自动登录 | 中 | 用户名 2/17 位、非法字符、密码 5/33 位、确认不一致、重复、未填均被拒并在对应项旁说明；3/16 位、中文、6/32 位可注册；注册后直接进大厅，顶栏 1000/0 |
| AC19 | 准备开局、红黑随机、再来一局 | 中 | 只一方准备不开局；双方准备后开局、红方先走、红黑随机；结束后双方再准备开新局且暗子重新随机；人机执红、可直接再来一局（FR-020、FR-021、FR-034） |
| AC20 | 认输、求和、中途离开 | 高 | 认输方负并 ±10；求和被拒继续、同意为和棋积分不变；对局中离开（确认后）判负 ±10（FR-031、FR-033） |
| AC21 | 列表状态、房间关闭、房主移交（含电脑） | 中 | 对局中象棋房、满 9（含电脑）德扑桌没有加入按钮；进行中有空位的德扑桌可入座、下一手开始拿牌；无真人后从列表消失；房主离开后剩下的真人成为房主（FR-010、FR-011、FR-015） |
| AC22 | 盲注 5/10、5 秒自动开局、自动再带入 | 高 | 盲注 5/10；满 2 人约 5 秒、每手结束约 5 秒开下一手；输光者下一手桌上 1,000，账户不因再带入变化（FR-041、FR-042、FR-045、A-07） |
| AC23 | 中途离桌视为弃牌、连续 2 手超时离桌 | 高 | 本手中离桌视为弃牌，已下注不退，账户恰好扣已投入额一次；连续 2 手超时自动弃牌后座位变空（FR-046～FR-048） |
| AC24 | 电脑玩家权限、加入/移除时机、行动时限、让位、关闭 | 高 | 非房主看不到按钮且接口 403；牌局中加入的电脑下一手才拿牌；牌局中移除的电脑打完本手才离座；电脑 1～3 秒内行动不超时；满 9 时电脑不让位，移除一名后真人可入座；最后一名真人离桌后牌桌关闭、大厅不再显示（FR-060～FR-068） |
| LF-001～LF-017 | 观感检查点 | 中 | 见规格“观感检查点”各条，逐屏对照原型第 5 轮 |

## 逐条结论

（按判定顺序追加）

### AC17 象棋横幅不遮挡标题和房间号，棋盘在一屏内 — 达标（met）

- 预期：1280×720 与 390×844 下，出现任一横幅时 `#roomTitle`、`#roomNo` 完整可见、不与横幅相交；90 个格点全部在视口内，`scrollY=0`，无横向滚动（意图 AC17、假设 11；FR-036）。
- 操作：两名测试账号开联机房间并准备开局，两种视口各一轮：A 发起求和 → B 看到“对手求和”横幅（带“同意和棋”“拒绝”）→ A 看到“已发出求和”→ B 拒绝 → A 看到“对手拒绝了求和”（带“知道了”）；造数入口把行动方剩余时间设为 9.5 秒 → “还剩不到 10 秒”横幅；关闭一方页面 → 另一方“对手掉线”横幅；掉线方在登录页重新登录 → 另一方“已重新连接”横幅。每种横幅出现时测量矩形与命中点并截图。
- 结果：两种视口下 6 种实际出现的横幅全部满足：横幅在标题行下方（1280：标题行底 98，横幅 106～152；390：标题行底 84，横幅 92～160），与标题、房间号都不相交，标题、房间号中心点命中自身；格点 90 个，1280 下最下沿 695～697 ≤ 720，390 下最下沿 562～598 ≤ 844，`scrollY=0`，文档宽度等于视口宽度。没轮到时点自己的棋子，“还没轮到你走”出现在屏幕底部（1280：658～698；390：788～828），不压标题。
- 证据：`evidence/R4-AC17-1280-steps.md`、`evidence/R4-AC17-390-steps.md`（逐项测量）、`evidence/R4-AC17-1280-measure.json`、`evidence/R4-AC17-390-measure.json`、截图 `evidence/R4-AC17-1280-1-opponent-draw-offer-B.png`、`evidence/R4-AC17-1280-2-draw-sent-A.png`、`evidence/R4-AC17-1280-3-draw-declined-A.png`、`evidence/R4-AC17-1280-4-toast-not-your-turn.png`、`evidence/R4-AC17-1280-5-timeout-warning-mover.png`、`evidence/R4-AC17-1280-6-opponent-offline.png`、`evidence/R4-AC17-1280-8-opponent-reconnected.png`、`evidence/R4-AC17-390-1-opponent-draw-offer-B.png`～`evidence/R4-AC17-390-8-opponent-reconnected.png`，接口记录 `evidence/R4-AC17-1280-api.jsonl`、`evidence/R4-AC17-390-api.jsonl`。
- 说明：第 4 轮时“自己回到对局”横幅在真实重连路径上不出现，AC17 当时只对实际出现的横幅判定。第 5 轮该横幅已出现，在 1280×720 与 390×844 下同样不遮挡标题和房间号、90 个格点都在一屏内（见 LF-012 第 5 轮重验、`evidence/R5-LF-012-1280-steps.md`、`evidence/R5-LF-012-390-steps.md`），AC17 结论不变。

### AC15 只有 1 名真人时加电脑补位、能开局、电脑自动行动到结算 — 达标（met）

- 预期：房主一人入座时不发牌，中央有“🤖 加入电脑玩家补位”；加入 1 名电脑后在座 2 人（标签“2/9 人 · 含电脑 1”），约 5 秒后发牌；轮到电脑时 1～3 秒内做出弃牌/过牌/跟注/下注/加注/全下之一，不计 30 秒限时；一手打到结算，房主账户按本手盈亏计入（意图 AC15；FR-060～FR-066）。
- 操作：新账号在大厅点“开房间”→ 德州扑克 →“创建并进入”，确认“带入 1,000 入座”后坐下；等 4 秒确认不发牌；点中央“🤖 加入电脑玩家补位”；房主每次轮到时过牌或跟注，连续打 4 手；每次轮到电脑时记录 `actionDeadline` 与从房主行动返回到电脑行动出现的时间（每 50 毫秒取样）；每手结算后对照 `/api/me`。
- 结果：只有 1 人时 `status=waiting`、`hand=null`，页面“至少 2 人入座才会开始发牌（当前 1/9，含电脑玩家）”；点补位后座位出现“🤖 电脑 1”（2 号位），标签“2/9 人 · 含电脑 1”，从点击到第一手开始约 5.1 秒。4 手中电脑共行动 16 次，动作有过牌、跟注、下注、加注，`actionDeadline` 均为 `null`，从房主行动返回到观察到电脑行动 1.17～3.03 秒（含一次接口往返与 50 毫秒取样误差，无一次超时）。4 手都打到结算（摊牌），房主账户依次 0→75→15→−5→−15，每手 `/api/me` 的变化恰好等于本手 `delta`；摊牌前房主快照中始终看不到电脑底牌。结算框写明“和电脑玩家的输赢照常计入你的账户筹码；电脑玩家没有账户，每手按 1,000 参与。”
- 证据：`evidence/R4-AC15-steps.md`、`evidence/R4-AC15-api.jsonl`、`evidence/R4-AC15-04-sit-confirm.png`、`evidence/R4-AC15-05-only-me-desktop.png`、`evidence/R4-AC15-05-only-me-mobile.png`、`evidence/R4-AC15-06-bot-added.png`、`evidence/R4-AC15-08-bot-thinking.png`、`evidence/R4-AC15-09-settlement-desktop.png`、`evidence/R4-AC15-10-after-hands-desktop.png`。

### AC12 每桌最多 9 名（真人与电脑合计），至少 2 人才开始发牌 — 达标（met）

- 预期：1 人在座不发牌；满 2 人（可含电脑）约 5 秒开局；真人+电脑满 9 后再加电脑 409 `ROOM_FULL`，标题行按钮禁用、空位没有“＋ 电脑玩家”；第 10 名真人加入被拒，看到“牌桌已满”（说明真人与电脑玩家合计）（意图 AC12；FR-040、FR-041、FR-062）。
- 操作与结果：AC15 用例中 1 人在座等待 4 秒仍 `waiting`，加电脑后约 5 秒开局。AC24 用例牌桌 8576：2 名真人 + 7 名电脑后 `counts={"seated":9,"bots":7}`，再加电脑返回 409“牌桌已坐满 9 人（真人与电脑玩家合计）”；房主页面标签“9/9 人 · 含电脑 7”，标题行“🤖 加入电脑玩家”禁用并写“已坐满 9 人”，“＋ 电脑玩家”按钮 0 个；第三名真人 T 在大厅看到该桌“已满 · 9/9 · 人数已满 · 其中电脑玩家 7 名”，卡片无按钮；接口加入 409；直接打开牌桌地址弹出“牌桌已满：这张牌桌已经坐满 9 人（真人与电脑玩家合计），无法入座。”
- 证据：`evidence/R4-AC15-steps.md`、`evidence/R4-AC24-steps.md`、`evidence/R4-AC24-api.jsonl`、`evidence/R4-AC24-05-full-owner-desktop.png`、`evidence/R4-AC24-05-full-owner-mobile.png`、`evidence/R4-AC24-06-T-lobby-full.png`、`evidence/R4-AC24-07-T-table-full.png`。

### AC24 电脑玩家权限、加入与移除时机、行动时限、让位、牌桌关闭 — 达标（met）

- 预期：见上表（FR-060～FR-068、AC24）。
- 结果：
  - 权限：非房主 H 入座后页面上标题行、补位、空位“＋ 电脑玩家”、“×”按钮均为 0 个（有无电脑都一样）；H 调加入/移除接口均 403 `NOT_OWNER`“只有房主可以加入或移除电脑玩家”。
  - 牌局中加入：第 1 手进行中房主点标题行按钮，“电脑 2”入座，`waitingNextHand=true`、`inHand=false`，底部提示“电脑 2 已入座，从下一手开始参与”；第 2 手开始时 `inHand=true`。
  - 牌局中移除：牌桌 4362 第 1 手轮到房主、电脑 1 仍在本手时点“×”，确认框“牌局进行中。电脑 1 会把这一手打完，本手结束后离座。”；确认后座位仍是电脑 1（`removing=true`、`inHand=true`），本手每次行动后都还在座，本手结果出现时离座，本手记录最后一行“电脑 1 离座”。
  - 行动时限：AC15 用例 16 次电脑行动都在 1.17～3.03 秒内出现（测量含接口往返），`actionDeadline=null`，没有超时弃牌。
  - 让位：满 9 人后等 8 秒仍 9 人（7 名电脑），电脑未自动让位；房主移除电脑 8（牌局中，返回 `after_hand`），本手结束后空出座位，T 加入 200、入座 200。
  - 关闭：只剩房主和电脑时点“离桌”，确认框含“你是桌上最后一名真人玩家。离开后牌桌关闭，桌上的 1 名电脑玩家一并移出，大厅不再显示这张牌桌。”；确认后回到大厅，状态接口 404 `ROOM_NOT_FOUND`，大厅搜索为空。另一桌（6 名电脑）在房主移交后由新房主最后离开，同样关闭。
- 证据：`evidence/R4-AC24-steps.md`、`evidence/R4-AC24-api.jsonl`、`evidence/R4-AC24b-steps.md`、`evidence/R4-AC24b-api.jsonl`、`evidence/R4-AC24-01-nonowner-view.png`、`evidence/R4-AC24-02-bot-added-midhand.png`、`evidence/R4-AC24b-01-remove-confirm.png`、`evidence/R4-AC24b-02-bot-removing-seat.png`、`evidence/R4-AC24b-03-after-hand-seat-empty.png`、`evidence/R4-AC24b-04-last-human-leave-confirm.png`、`evidence/R4-AC24b-05-lobby-after-close.png`、`evidence/R4-AC24b-07-last-human-confirm-2.png`。

### AC16 每手盈亏只记一次，重试不重复计入 — 达标（met）

- 预期：每手结束后每名真人账户变化恰好等于本手盈亏；用计划 §7.2 的“结算确认丢失”入口让结算在提交成功后被当作失败并重试时，账户不再变化第二次，`settlementAttempts` 增加、最终 `settlementPending=false`；结算框写明“每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入”，手号与顶栏、大厅数值一致（意图 AC16；FR-044、FR-048、A-11）。
- 推算：两人单挑，小盲弃牌时小盲 −5、大盲 +5；过牌到底时输家 −10、赢家 +10。
- 操作与结果（牌桌 9255，P、Q 两名新账号，初始 0/0）：
  - 第 1 手（不注入）：P 小盲弃牌，`settlementAttempts=1`，P 0→−5、Q 0→+5，与 delta 一致。
  - 第 2 手（`ackLoss=1`）：结算期间结算框显示“−5 → 结算中…（自动重试中）”；最终 `settlementAttempts=2`，P −5→−15（delta −10）、Q 5→15（delta +10），只变化一次。
  - 第 3 手（`ackLoss=5`）：本手结束后 Q 离开房间以免开下一手；之后 16 秒每 0.7 秒取样：`attempts` 2→3→4→5→6，约 6.4 秒后 `pending=false`；全程 P 的 `/api/me` 只出现 −20、Q 只出现 20（即 −15→−20、15→20，各一次），没有出现第二次扣减或加回。结算框确认后显示“−15 → −20”，顶栏“德扑筹码 −20”；回到大厅，顶栏与“我的战绩”分别为 −20 与 20，与 `/api/me` 一致。
  - 三手的结算框标题均为“本手结算 第 N 手”，都有“只记一次”说明。
- 证据：`evidence/R4-AC16-steps.md`、`evidence/R4-AC16-api.jsonl`、`evidence/R4-AC16-ackloss1-pending-P-desktop.png`、`evidence/R4-AC16-ackloss1-settled-P-desktop.png`、`evidence/R4-AC16-ackloss5-pending-P-desktop.png`、`evidence/R4-AC16-ackloss5-settled-P-desktop.png`、`evidence/R4-AC16-normal-settled-Q-mobile.png`、`evidence/R4-AC16-P-lobby-after.png`、`evidence/R4-AC16-Q-lobby-after.png`。
- 说明：“写库失败后重试”只能用测试环境的故障注入入口在公开接口上复现（计划 R11、§7.2）；集成测试中的复现用例属于开发者测试，本条结论只依据测试环境上的观察。

### AC10 德扑发牌、四轮下注、摊牌分池，他人（含电脑）底牌保密 — 达标（met）

- 预期与推算（固定牌序，见步骤文件）：第 1 手 3 人，庄家 s0、小盲 s1、大盲 s2；底牌 s1 As 3s、s2 Kh Kd、s0 7h 7c；公共牌 Ks Qs 7d / 2c / 5s；s0 翻牌弃牌后，s1 同花胜 s2 三条，底池 70 归 s1，盈亏 s1 +40、s2 −30、s0 −10，弃牌者底牌任何时候不对他人出现。第 2 手桌上筹码 990/1040/970，三人全下：主池 2910 归 s2（顺子），边池 40 归 s0（两对，胜 s1 一对），s1 多出的 50 退回，盈亏 s2 +1940、s0 −950、s1 −990。
- 结果：与推算完全一致——盲注 5/10，公共牌依次 3/4/5 张，`handNames` 为“同花”“三条”，主池/边池分配与退回金额一致（结束后桌上筹码 40/50/2910）；各阶段每名玩家的快照中都没有他人未亮出的底牌，摊牌后两名对手的快照中也没有弃牌者的 7h 7c；页面上弃牌者以外的他人底牌在摊牌前都是牌背。含电脑的手：AC15 用例 4 手、AC24 用例中，房主快照在摊牌前从未出现电脑底牌，摊牌后才出现在 `shown`。
- 证据：`evidence/R4-AC10-AC11-steps.md`、`evidence/R4-AC10-AC11-api.jsonl`、`evidence/R4-AC10-01-preflop-s0-desktop.png`、`evidence/R4-AC10-01-preflop-s2-mobile.png`、`evidence/R4-AC10-02-flop-s1-desktop.png`、`evidence/R4-AC10-03-river-s0-folded-desktop.png`、`evidence/R4-AC10-04-showdown-s1-desktop.png`、`evidence/R4-AC10-05-facing-allin-s2-mobile.png`、`evidence/R4-AC10-06-sidepots-s0-desktop.png`、`evidence/R4-AC10-06-sidepots-s2-mobile.png`、`evidence/R4-AC15-steps.md`、`evidence/R4-AC15-08-bot-thinking.png`。

### AC11 账户筹码可为负、负数可入座、再输继续扣、不影响积分 — 达标（met）

- 预期：输牌后账户为负并显示负号；负数账户仍能入座、桌上 1,000；再输继续从负数扣；象棋积分不变（意图 AC11；FR-040、FR-044、FR-005）。
- 结果：AC10 用例第 2 手后 s1 账户 40→−950，大厅顶栏“德扑筹码 −950”（红色负号）；离桌后重新进入，入座确认框写“你的账户筹码 −950 / 账户筹码为 0 或负数也可以入座 / 带入 1,000（固定，不可修改）”，入座后桌上 1,000、账户仍 −950；下一手弃牌小盲 −5，账户 −950→−955；个人信息“德扑账户筹码 −955”，三人象棋积分始终 1000。AC15、AC16 用例中账户也多次由正转负并继续扣减（0→…→−15；0→−5→−15→−20）。
- 证据：`evidence/R4-AC10-AC11-steps.md`、`evidence/R4-AC11-01-negative-lobby.png`、`evidence/R4-AC11-02-negative-sit-confirm.png`、`evidence/R4-AC11-03-negative-seated.png`、`evidence/R4-AC11-04-hand3-settlement.png`、`evidence/R4-AC11-05-profile-negative.png`。

### AC22 盲注 5/10、满 2 人与每手结束后 5 秒开局、输光自动再带入 — 达标（met）

- 预期：小盲 5、大盲 10（单挑时庄家下小盲）；满 2 人后约 5 秒、上一手结束后约 5 秒开下一手；桌上筹码输光的真人下一手自动有 1,000，账户只记那一手的 −1,000，不因再带入变化（FR-041、FR-042、FR-045、A-07）。
- 结果（牌桌 8520，固定牌序）：X 一人入座 3 秒仍 `waiting`；Y 入座时 `nextHandAt−serverNow=4997` 毫秒，约 5.1 秒后第 1 手开始，庄家 X 下小盲 5、Y 下大盲 10；双方全下，X 的 AA 胜 Y 的 72，底池 2000 归 X，Y 桌上筹码 0、账户 0→−1000；结果出现后约 4.85 秒开第 2 手，Y 桌上筹码 1,000（含已下盲注 5），账户仍 −1000。
- 证据：`evidence/R4-AC22-AC23-steps.md`、`evidence/R4-AC22-AC23-api.jsonl`、`evidence/R4-AC22-01-blinds-X-desktop.png`、`evidence/R4-AC22-02-Y-busted-mobile.png`、`evidence/R4-AC22-03-Y-rebuy-mobile.png`。

### AC23 本手中离桌视为弃牌且只记一次，连续 2 手超时自动离桌 — 达标（met）

- 预期：一手进行中离桌视为弃牌，已下注不退，本手结束时账户恰好扣已投入额一次；连续 2 手超时被自动弃牌的真人自动离桌，座位变空（FR-046～FR-048、AC23）。
- 结果（牌桌 9763）：A、B、C 翻牌前各投 10；翻牌圈 A 在页面点“离桌”，确认框写“本手进行中离桌视为弃牌，本手已下注的筹码不退回”，确认后回到大厅；A 的座位释放，底池 30 只剩 B、C 有资格，本手继续；本手结束后 A 的 `delta=−10`，账户 0→−10，3 秒后再查仍 −10。C 在第 2 手不操作，约 29.9 秒后被自动弃牌（`timeout_fold`，页面“你已超时，被自动弃牌”）；第 3 手轮到 C 时用造数入口把剩余时间缩短到 1.5 秒，C 再次超时后座位 3 变空、`me.seat=null`，页面提示“你连续 2 手超时被自动弃牌，已自动离桌，座位已释放。”
- 证据：`evidence/R4-AC22-AC23-steps.md`、`evidence/R4-AC23-01-leave-confirm-midhand.png`、`evidence/R4-AC23-02-A-lobby-after-leave.png`、`evidence/R4-AC13-poker-02-C-autofold.png`、`evidence/R4-AC23-03-C-auto-left.png`。

### AC14 掉线后限时内重新登录回到原对局 — 达标（met）

- 预期：对方看到“掉线中”与剩余时间；限时内重新登录直接回到原对局，局面一致可继续；超限按 AC13 处理（FR-050～FR-053）。
- 结果：象棋房间 2922：红走一步后黑方关闭浏览器，约 8.6 秒后红方看到“对手 … 掉线了，正在等待重连：剩余 … 秒”和“掉线中”；黑方在登录页登录，登录页提示“你有一局进行中的对局（中国象棋 · 房间 2922），行动限时剩余 52 秒。正在回到对局…”，随后直接进入 `/xiangqi?room=2922`，局面与掉线前一致，走 a9→a8 成功，红方看到其 `connected=true`。红方在自己回合掉线并超过限时（造数缩短到 12 秒）：判黑胜 `reason=timeout`，积分 1000→1010 / 1000→990；红方之后再登录回到该房间看到结果，积分 990。德扑牌桌 9715：Q 轮到行动时关闭浏览器，M 看到“掉线中。正在等待其重连：剩余 21 秒，超时自动弃牌”；Q 重新登录被直接带回牌桌，底牌 Qd Qc 与掉线前一致，剩余时间按原限时继续（约 16.7 秒），在页面点“过牌”成功进入翻牌。
- 证据：`evidence/R4-AC14-steps.md`、`evidence/R4-AC14-api.jsonl`、`evidence/R4-AC14-01-red-sees-black-offline.png`、`evidence/R4-AC14-02-black-login-notice.png`、`evidence/R4-AC14-03-black-back-in-game.png`、`evidence/R4-AC14-05-black-wins-red-timeout.png`、`evidence/R4-AC14-07-poker-M-sees-Q-offline.png`、`evidence/R4-AC14-08-poker-Q-login-notice.png`、`evidence/R4-AC14-09-poker-Q-back.png`。

### AC3 将帅明摆、30 子盖住、随机打乱 — 达标（met）

- 预期：开局 e0 帅、e9 将明摆，其余 30 子在标准开局位置盖住，页面与接口都不显示种类；连开多局，真实排列不全相同（FR-022、FR-023）。
- 结果：开局双方快照各 32 枚棋子，明子只有 `e0 帅`、`e9 将`，暗子 30 枚（红黑各 15），位置正是 a0～i0、b2/h2、a3/c3/e3/g3/i3 及黑方对称位置，暗子对象没有种类字段；红方页面棋子元素中没有任何暗子种类字（截图中全部显示“暗”）。同一房间连开 6 局，每局翻开红方 b0、黑方 b9、红方 h0 三个马位暗子，得到 6 种不同的种类组合（如 炮/车/象、兵/兵/车、马/象/车、兵/马/马……）；认输结束后快照中仍未暴露其余暗子种类。
- 证据：`evidence/R4-AC3-AC6-steps.md`、`evidence/R4-AC3-AC6-api.jsonl`、`evidence/R4-AC3-01-opening-red-desktop.png`、`evidence/R4-AC3-02-opening-black-mobile.png`、`evidence/R4-AC3-AC19-steps.md`、`evidence/R4-AC3-AC19-api.jsonl`。

### AC4 暗子第一次按所在位置走法移动，走后翻开 — 达标（met）

- 预期：马位暗子走非马步被拒，提示“这枚暗子在马位上，只能按马的走法走”；按位置走法（含蹩马腿、塞象眼、炮隔一子吃子、兵卒未过河只进一步）判定；走后翻开、双方可见，其他暗子仍盖着；首步可吃子（FR-024、FR-025）。
- 结果：真实随机开局中红方 b0→b1 被拒（422，提示原文如上，界面底部同样提示）；界面走 b0→c2 后双方快照 c2 均为已翻开的真实种类，红方其余 14 枚暗子、黑方 15 枚暗子仍盖着。造数局面逐项验证（规则用例表 1、2、5～7、10～19）：蹩马腿被拒、塞象眼被拒、象位按车走被拒、士位直走被拒、炮位无炮架吃子被拒、隔一子吃暗子成功并翻开（被吃的暗子以真实种类“马”进入被吃棋子区）、兵位横走/走两步/后退被拒、前进一步成功、车位越子被拒；所有成功的首步走完都翻开为真实种类（车/马/炮/兵/士/象）。
- 证据：`evidence/R4-AC3-AC6-steps.md`（规则用例表）、`evidence/R4-AC3-AC6-api.jsonl`、`evidence/R4-AC4-01-select-hidden-horsepos.png`、`evidence/R4-AC4-02-illegal-toast.png`、`evidence/R4-AC4-03-revealed-red.png`、`evidence/R4-AC4-04-revealed-seen-by-black-mobile.png`。

### AC5 翻开后按真实种类走 — 达标（met）

- 预期：翻开的棋子按真实种类走法，不符合的被拒并提示（FR-026、FR-028）。
- 结果：马位翻开为车后 a2→a7 直走成功，a2→b4（马步）被拒“车只能直走”；象位翻开为马后 e2→f4 马步成功，f4→h6（象步）被拒；走后自己被将（e1→d2）被拒“这样走后自己的将帅会被将，不能走”，帅将照面被拒；界面上红方炮位暗子翻开为车后，着法记录写“炮二平五（暗子·炮位，翻开为【车】）”。
- 证据：`evidence/R4-AC3-AC6-steps.md`（规则用例表 3、4、8、9、32、33）、`evidence/R4-AC7-AC9-AC20-steps.md`。

### AC6 翻开的象、士可以过河、出九宫，已在对方阵地的可继续走 — 达标（met）

- 预期：翻开的象过河、士出九宫不被拒；已在对方阵地的士、象继续按走法走；象仍受塞象眼限制；将帅仍限九宫（FR-027）。
- 结果：象位翻开为象后 e2→g4→e6 过河成功；已过河的象塞眼时被拒“象不能这样走（塞象眼）”，不塞眼时 e6→g8 成功；士位翻开为士后 e1→f2→g3 走出九宫成功，士直走被拒；对方阵地的士 f5→g6、象 c7→a5 成功；帅 d2→d3 被拒“将帅不能走出九宫”。界面上点已翻开的象，可走点包含河对岸位置，点 e6 后黑方看到红相在 e6；点已在对方阵地的士 c7 再点 b8 成功。
- 证据：`evidence/R4-AC3-AC6-steps.md`（规则用例表 20～31 与界面补充）、`evidence/R4-AC6-ui-api.jsonl`、`evidence/R4-AC6-01-elephant-cross-hints.png`、`evidence/R4-AC6-02-elephant-crossed.png`、`evidence/R4-AC6-03-black-sees-crossed-mobile.png`、`evidence/R4-AC6-04-advisor-in-enemy-hints.png`、`evidence/R4-AC6-05-advisor-moved.png`。

### AC7 联机同步、轮流走子、将死/困毙判胜负 — 达标（met）

- 预期：一方走子后另一方棋盘出现同一步（含翻开种类）；没轮到的一方走子被拒“还没轮到你走”；将死、困毙时对局结束，双方显示胜负（FR-029、FR-030）。
- 结果：房间 7631 开局黑方在界面点子，底部提示“还没轮到你走”，接口 409 `NOT_YOUR_TURN`；红方界面走 h2→e2 后黑方快照与页面 e2 格都显示翻开的“俥”，着法记录同步。造数局面红车 b1→b9 将死：`reason=checkmate`，红方“你赢了 · 你将死了对方 1000→1010（+10）”，黑方“你输了 · 你被将死了 1000→990（−10）”。第 2 局造数，红走 f1→f7 后黑将无路可走且未被将：`reason=stalemate`，结果框“对方无子可走（困毙）”/“你无子可走（困毙）”，积分 ±10。
- 证据：`evidence/R4-AC7-AC9-AC20-steps.md`、`evidence/R4-AC7-AC9-AC20-api.jsonl`、`evidence/R4-AC7-01-black-not-your-turn-mobile.png`、`evidence/R4-AC7-02-black-sees-red-move-mobile.png`、`evidence/R4-AC7-03-red-checkmate-win.png`、`evidence/R4-AC7-04-black-checkmate-lose-mobile.png`、`evidence/R4-AC7-05-stalemate-A.png`、`evidence/R4-AC7-06-stalemate-B-mobile.png`。

### AC19 准备开局、红黑随机、再来一局 — 达标（met）

- 预期：两人都点“准备”才开局，红黑随机，红方先走；结束后双方都准备开新局、暗子重新随机；人机玩家执红先走，可直接再来一局（FR-020、FR-021、FR-034）。
- 结果：房间 2721 只有房主时显示“等待对手加入”；只有 A 点“准备”等 4 秒，`phase=ready`、未开局；B 也点“准备”后开局，`turn=red`。同一房间 6 局中两人都执过红（第 1 局 A、之后 B），每局都由红方先走成功，暗子排列每局不同（见 AC3）。人机对局创建即开局，玩家执红先走；认输后点“再来一局”直接开第 2 局（`gameNo=2`、执红、`moveNo=0`）。
- 证据：`evidence/R4-AC3-AC19-steps.md`、`evidence/R4-AC19-01-waiting-opponent.png`、`evidence/R4-AC19-02-B-sees-A-ready-mobile.png`、`evidence/R4-AC19-03-game1-started-A.png`、`evidence/R4-AC19-04-game1-ended-A.png`、`evidence/R4-AC19-06-ai-ended.png`、`evidence/R4-AC19-07-ai-rematch.png`。

### AC20 认输、求和、对局中离开 — 达标（met）

- 预期：认输方负并 ±10；求和被拒对局继续，同意则和棋积分不变；对局中离开需确认并按认输 ±10（FR-031、FR-033）。
- 结果：认输：房间 2721 第 1 局黑方认输，A“你赢了 · 对手认输 1000→1010（+10）”；AC9 用例认输方按规则扣分。求和：A 求和、B 在横幅上点“拒绝”，`phase=playing`，A 横幅“对手拒绝了求和，对局继续。”，之后走子 200；再次求和 B 点“同意和棋”，`reason=draw_agreed`，双方 1000→1000，结果框“和棋双方积分不变”。离开：A 对局中点“离开”，确认框“对局进行中离开房间按认输处理：象棋积分 1000 → 990（−10）”，确认后回到大厅，B 结果“对手在对局中离开，按认输处理 1000→1010（+10）”。
- 证据：`evidence/R4-AC7-AC9-AC20-steps.md`、`evidence/R4-AC3-AC19-steps.md`、`evidence/R4-AC20-01-draw-agreed-A.png`、`evidence/R4-AC20-02-leave-confirm.png`、`evidence/R4-AC20-03-B-after-A-left.png`、`evidence/R4-AC17-1280-1-opponent-draw-offer-B.png`。

### AC21 房间列表状态、房间关闭、房主移交 — 达标（met）

- 预期：对局中的象棋房间、满 9（含电脑）的德扑桌没有可点的加入按钮；牌局进行中有空位的德扑桌可入座、下一手才拿牌；无真人后从列表消失；房主离开后剩下的真人成为房主（FR-010、FR-011、FR-015）。
- 结果：象棋对局中的房间卡片“对局中 · 2/2 · 对局进行中”，没有按钮，接口加入 409 `ROOM_NOT_JOINABLE`；A 离开后卡片变“等待中 · 1/2 · 加入”，房主变为 B（显示 B 的积分 1010）；B 也离开后列表中没有该房间。德扑：牌局进行中的牌桌卡片“可入座 · 2/9 · 入座 · 其中电脑玩家 1 名 · 牌局进行中，入座后从下一手开始参与”；满 9（含 7 名电脑）卡片“已满 · 9/9 · 人数已满”无按钮；牌局中加入的电脑下一手才拿牌（AC24）；牌桌 4085 第 1 手进行中，第三名真人从大厅点“入座”坐下后 `waitingNextHand=true`、`inHand=false`、没有底牌，第 2 手开始才拿到底牌；房主离桌后 H 成为房主并看到移除电脑按钮；最后一名真人离开后牌桌从列表消失（AC24）。
- 证据：`evidence/R4-AC7-AC9-AC20-steps.md`、`evidence/R4-AC21-01-C-lobby-xiangqi-playing.png`、`evidence/R4-AC21-02-C-lobby-after-owner-left.png`、`evidence/R4-AC15-07-lobby-card-desktop.png`、`evidence/R4-AC24-06-T-lobby-full.png`、`evidence/R4-AC24b-steps.md`、`evidence/R4-AC24b-06-new-owner-view.png`、`evidence/R4-AC21-poker-steps.md`、`evidence/R4-AC21-poker-api.jsonl`、`evidence/R4-AC21-03-C-lobby-poker-inhand.png`、`evidence/R4-AC21-04-C-seated-wait-next.png`、`evidence/R4-AC21-05-C-next-hand-cards.png`。

### AC8 和电脑下盲棋 — 达标（met）

- 预期：开人机对局后玩家执红先走，电脑轮到时自动走一步符合盲棋规则的棋，能进行到分出胜负；人机对局不出现在房间列表（FR-021、FR-013）。
- 结果：在大厅点“开房间”→“和电脑对战”→创建，进入房间 9137：`mode=ai`，玩家执红、电脑执黑（“一种难度”“不计时”），大厅接口搜索不到该房间。玩家连走 5 步，电脑每次约 0.83～0.87 秒后应着：炮位暗子 h7→e7 横走（翻开为象）、炮位暗子 b7→a7、已翻开的象 e7→c5、兵位暗子 g6→g5 前进一步、象 c5→a3 过河——均符合位置走法/真实种类走法。造数局面玩家 b1→b9 将死电脑：`winner=red`、`checkmate`，“你赢了 · 人机对战，积分 1000→1000（±0）”；再来一局后造数为电脑可一步将死的局面，玩家走 a3→a4 后电脑走 i8→i0 将死玩家：`winner=black`、`checkmate`，“你输了 · 你被将死了”。
- 证据：`evidence/R4-AC8-AC13-steps.md`、`evidence/R4-AC8-AC13-api.jsonl`、`evidence/R4-AC8-01-create-ai-dialog.png`、`evidence/R4-AC8-02-ai-replied.png`、`evidence/R4-AC8-03-player-mates-ai.png`、`evidence/R4-AC8-04-ai-mates-player.png`。

### AC9 象棋积分 1000、联机 ±10、最低 0、人机不计 — 达标（met）

- 预期与推算：新号 1000；联机赢 +10、输 −10；积分 5 的输家 → 0（−5）；积分 0 的输家仍 0；人机胜负积分不变；顶栏与个人信息显示一致（FR-002、FR-005、FR-033）。
- 结果：所有新注册账号 `xiangqiScore=1000`（各接口记录）。将死、困毙、超时、认输、对局中离开都按 +10/−10 结算（AC7、AC13、AC14、AC20）。积分设为 0 的 Z 认输：Z 0→0（结果框“积分最低为 0，已为 0 时输棋不再扣分。”，顶栏“象棋积分 0”），赢家 1000→1010；积分 5 的 Z 认输：5→0（−5）。人机对局赢、输、认输后积分都保持 1000（结果框“和电脑对战不计积分，积分保持不变。”）。赢家回到大厅后顶栏“象棋积分 1010”，个人信息“象棋积分 1010”，“我的战绩”也为 1010。和棋双方不变（AC20）。
- 证据：`evidence/R4-AC7-AC9-AC20-steps.md`、`evidence/R4-AC9-0-score-lose.png`、`evidence/R4-AC9-5-score-lose.png`、`evidence/R4-AC9-winner-profile.png`、`evidence/R4-AC8-AC13-steps.md`、`evidence/R4-AC19-06-ai-ended.png`。

### AC13 象棋 60 秒超时判负、德扑 30 秒自动弃牌 — 达标（met）

- 预期：象棋轮到的一方 60 秒内不走子，判负并 ±10，双方看到“超时判负”，剩余不到 10 秒有醒目提示；德扑 30 秒不行动自动弃牌并告知本人（FR-035、FR-047）。
- 结果：象棋房间 9254 开局红方不走子（截止时间约 59.2 秒），约 51.5 秒时红方横幅“还剩不到 10 秒！60 秒内不走子将超时判负。”、黑方看到红方倒计时 0:08；约 59.2 秒后 `reason=timeout`、黑胜，红 1000→990、黑 1000→1010，结果框分别为“你 60 秒内未走子，超时判负”“对手 60 秒内未走子，超时判负”。德扑（AC23 用例）C 轮到行动时剩余 29.8 秒，不操作约 29.9 秒后被自动弃牌（`timeout_fold`），本人页面“你已超时，被自动弃牌”，本手记录“… 超时，自动弃牌”。
- 证据：`evidence/R4-AC8-AC13-steps.md`、`evidence/R4-AC13-xq-01-red-under-10s.png`、`evidence/R4-AC13-xq-02-black-sees-red-countdown.png`、`evidence/R4-AC13-xq-03-red-timeout-lose.png`、`evidence/R4-AC13-xq-04-black-timeout-win.png`、`evidence/R4-AC22-AC23-steps.md`、`evidence/R4-AC13-poker-01-C-countdown.png`、`evidence/R4-AC13-poker-02-C-autofold.png`。

### AC1 注册、登录、错误密码被拒 — 达标（met）

- 预期：新账号注册成功进入大厅；退出后用正确密码登录进大厅；错误密码被拒，提示“用户名或密码错误”，留在登录页、打不开大厅（FR-001～FR-004）。
- 结果：访客打开 `/lobby` 被带到 `/login`。新账号在注册页注册后自动进入 `/lobby`，“我的战绩”象棋积分 1000、德扑账户筹码 0；点头像菜单“退出登录”回到 `/login?reason=logout`，再开 `/lobby` 被带回登录页；错误密码登录留在 `/login`，提示“用户名或密码错误，请重新输入。”，接口 401 `INVALID_CREDENTIALS`，`/api/me` 401，打开 `/lobby` 仍被带回登录页；不存在的用户名同样 401；正确密码登录进入 `/lobby`，顶栏“象棋积分 1000 · 德扑筹码 0”。密码框为密码类型，页面源码中没有密码明文。
- 证据：`evidence/R4-AC1-AC18-steps.md`、`evidence/R4-AC1-AC18-api.jsonl`、`evidence/R4-AC1-01-visitor-redirect.png`、`evidence/R4-AC1-02-profile-menu.png`、`evidence/R4-AC1-03-after-logout.png`、`evidence/R4-AC1-04-wrong-password.png`、`evidence/R4-AC1-05-login-ok-lobby.png`。

### AC18 注册格式、重复用户名、注册后自动登录 — 达标（met）

- 预期：用户名 2 位、17 位、含非法字符，密码 5 位、33 位，两次不一致，未填写，重复用户名都被拒并在对应项旁说明、不创建账号；3 位、16 位、中文用户名与 6 位、32 位密码可以注册；注册后直接进大厅，顶栏 1000/0（FR-001、FR-002）。
- 结果：被拒各项的提示（红字，在对应输入框下）：用户名 2/17 位与“ab-c!”为“用户名需为 3～16 位中文、字母、数字或下划线”；密码 5/33 位为“密码需为 6～32 位”；不一致为“两次输入的密码不一致”；全部未填三项分别为“请输入用户名/请输入密码/请再输入一次密码”；重复用户名为“该用户名已被注册，换一个试试”。被拒用户名登录均 401（未创建）。16 位用户名 + 32 位密码注册后约 3 秒自动进入大厅，顶栏“象棋积分 1000 · 德扑筹码 0”；3 位用户名“twm”+6 位密码、中文用户名“测试ei4”均注册成功并能登录（`/api/me` 1000/0）。
- 证据：`evidence/R4-AC1-AC18-steps.md`、`evidence/R4-AC18-r-1.png`～`evidence/R4-AC18-r-7.png`、`evidence/R4-AC18-02-bad-chars.png`、`evidence/R4-AC18-06-register-success.png`、`evidence/R4-AC18-07-lobby-after-register.png`、`evidence/R4-AC18-08-duplicate.png`、`evidence/R4-AC18b-api.jsonl`、`evidence/R4-AC18c-api.jsonl`。

### AC2 开房间、他人看到并加入、互相可见 — 达标（met）

- 预期：A 在大厅选中国象棋开房间，B 在大厅看到并加入，双方在房间内看到对方（象棋含积分）；德扑同理入座后互相可见（FR-010～FR-014）。
- 结果：A 在大厅点“开房间”→中国象棋→联机对战，填房间名“AC2象棋e4h”，“创建并进入”后进入房间 5434，显示“等待对手加入”；B（手机宽度）在大厅点“刷新”后看到该房间卡片（等待中 · 房主 A（积分 1000）· 1/2 · 加入），点“加入”进入同一房间；双方页面都显示对方用户名，信息栏积分 1000/1000。德扑：P 用界面开牌桌“AC2牌桌wu9”并入座，Q（手机宽度）在大厅看到并点“入座”，确认“带入 1,000 入座”后坐下；双方页面都显示对方，座位 1 为 P、座位 2 为 Q。
- 证据：`evidence/R4-AC2-steps.md`、`evidence/R4-AC2-api.jsonl`、`evidence/R4-AC2-01-A-in-room-waiting.png`、`evidence/R4-AC2-02-B-lobby-sees-room-mobile.png`、`evidence/R4-AC2-03-B-in-room-mobile.png`、`evidence/R4-AC2-04-A-sees-B.png`、`evidence/R4-AC2-05-Q-lobby-sees-table-mobile.png`、`evidence/R4-AC2-06-Q-sit-confirm-mobile.png`、`evidence/R4-AC2-07-Q-seated-mobile.png`、`evidence/R4-AC2-08-P-sees-Q.png`。

### 观感检查点（逐屏对照原型第 5 轮，原型截图以 `R4-PROTO-` 开头，右下角黄色状态面板与“（原型）”按钮不计）

### LF-001 登录页与注册页 — 达标（met）

- 预期：居中卡片，上方“DeonGame”标识与“对战游戏大厅”，列出两款游戏；没有“找回密码”或第三方登录入口。
- 结果：桌面与手机下登录、注册页都是居中卡片，上方 DeonGame、“对战游戏大厅”（注册页“对战游戏大厅 · 注册新账号”）与“中国象棋 · 盲棋”“德州扑克”两个标签；页面文字中没有“找回密码”或第三方登录；与原型一致，手机宽度无横向滚动（文档宽 390）。
- 证据：`evidence/R4-LF-login-desktop.png`、`evidence/R4-LF-login-mobile.png`、`evidence/R4-LF-register-desktop.png`、`evidence/R4-LF-register-mobile.png`、`evidence/R4-AC2-steps.md`、原型 `evidence/R4-PROTO-login-default-1440.png`、`evidence/R4-PROTO-register-default-1440.png`。

### LF-002 顶栏与个人信息 — 达标（met）

- 结果：大厅、象棋、德扑页顶栏左侧“DeonGame / 当前位置”，右侧依次象棋积分、德扑筹码（负数红色带负号，如 −960、−20）、头像；点头像展开个人信息：用户名、注册日期、象棋积分、德扑账户筹码、“积分只在联机象棋中变化；德扑筹码只记德扑累计盈亏，可以为负，两者互不影响。”和“退出登录”，与原型一致。
- 证据：`evidence/R4-LF-profile-desktop.png`、`evidence/R4-LF-profile-mobile.png`、`evidence/R4-AC11-05-profile-negative.png`、`evidence/R4-LF-poker-sidepots-desktop.png`、原型 `evidence/R4-PROTO-lobby-profile-1440.png`。

### LF-003 大厅布局 — 达标（met）

- 结果：左侧两张游戏卡片（选中高亮）与“我的战绩”（积分、德扑筹码、计分规则）；右侧标题、搜索、刷新、“开房间”，“全部/可加入/对局中/已满”筛选与说明；房间卡片网格显示房间名、状态标签、房间号、房主（象棋含积分）、座位圆点、人数与“加入/入座”；对局中的象棋房间与满员牌桌置灰、无按钮，显示“对局进行中”“人数已满”。
- 证据：`evidence/R4-LF-lobby-xiangqi-desktop.png`、`evidence/R4-AC21-01-C-lobby-xiangqi-playing.png`、`evidence/R4-AC24-06-T-lobby-full.png`、`evidence/R4-AC15-07-lobby-card-desktop.png`、`evidence/R4-LF-lobby-xiangqi-mobile.png`、原型 `evidence/R4-PROTO-lobby-default-1440.png`、`evidence/R4-PROTO-lobby-poker-1440.png`。

### LF-004 开房间弹窗 — 达标（met）

- 结果：弹窗用卡片选游戏，德扑卡片注明“2～9 人 · 可加电脑补位”；象棋有“联机对战（等待另一名玩家加入；分出胜负计积分）”“和电脑对战（立即开局；不计积分）”两张卡片；德扑逐行列出“座位数 9（真人与电脑合计，至少 2 人入座开始）/电脑玩家 进桌后由房主加入或移除/盲注 小盲 5 / 大盲 10/每次入座带入 1,000（固定）/行动限时 30 秒，超时自动弃牌”；底部房间名输入框（默认“用户名 的房间/牌桌”，最多 20 字）和“取消/创建并进入”。与原型一致。
- 证据：`evidence/R4-LF-create-xiangqi-online-desktop.png`、`evidence/R4-LF-create-poker-desktop.png`、`evidence/R4-LF-create-poker-mobile.png`、`evidence/R4-AC8-01-create-ai-dialog.png`、`evidence/R4-AC2-steps.md`、原型 `evidence/R4-PROTO-lobby-create-1440.png`。

### LF-005 象棋棋盘与棋子样式 — 达标（met）

- 结果：木纹棋盘，楚河汉界处“楚 河”“漢 界”；棋子为木质立体样式、刻字；暗子红方红漆金圈、黑方黑漆银圈，一眼能分；棋盘下方有“红漆、黑漆”暗子图例（手机截图可见，桌面在棋盘下方）。与原型一致。
- 证据：`evidence/R4-AC3-01-opening-red-desktop.png`、`evidence/R4-AC3-02-opening-black-mobile.png`、`evidence/R4-LF-xq-black-mobile-full.png`、`evidence/R4-LF-xq-desktop-full.png`、原型 `evidence/R4-PROTO-xiangqi-playing-1440.png`。

### LF-006 棋盘放大且在一屏内 — 达标（met）

- 结果：1280×720 与 390×844 下，有无横幅时 90 个格点都在视口内（最下沿 694～697 / 522～598），无滚动（见 AC17 测量）；1440×900 下整盘在一屏内；棋子、可走位置提示点、楚河汉界文字随棋盘放大；电脑宽度下棋盘右侧是信息栏。
- 证据：`evidence/R4-AC17-1280-steps.md`、`evidence/R4-AC17-390-steps.md`、`evidence/R4-AC17-1280-0-no-banner.png`、`evidence/R4-AC17-390-0-no-banner.png`、`evidence/R4-AC13-xq-02-black-sees-red-countdown.png`、`evidence/R4-AC6-01-elephant-cross-hints.png`。

### LF-007 象棋信息栏 — 达标（met）

- 结果：信息栏显示双方头像、用户名、红/黑、积分（电脑显示“一种难度”“不计时”）、倒计时、“轮到你走/对手思考中…”、掉线标记（“掉线中”）；下方盲棋规则提示、被吃的棋子、着法记录，以及“认输/求和/离开”（人机无求和）；点自己的棋子后棋盘标出可走位置；被将军时棋盘中央醒目“将 军”，状态行“将军！你被将军了”。
- 证据：`evidence/R4-AC17-1280-1-opponent-draw-offer-B.png`、`evidence/R4-AC8-04-ai-mates-player.png`、`evidence/R4-AC6-01-elephant-cross-hints.png`、`evidence/R4-LF-xq-check-red-desktop.png`、`evidence/R4-LF-xq-black-mobile-full.png`、`evidence/R4-AC14-01-red-sees-black-offline.png`、原型 `evidence/R4-PROTO-xiangqi-playing-1440.png`。

### LF-008 象棋结果框 — 达标（met）

- 结果：结束时弹出结果框，“你赢了/你输了/和棋”、原因与对手、“象棋积分 结算前 → 结算后（变化值）”；0 分输棋（“积分最低为 0，已为 0 时输棋不再扣分。”）、和棋（“和棋双方积分不变。”）、人机（“和电脑对战不计积分，积分保持不变。”）各有说明；底部“回到大厅”“再来一局”。与原型一致。
- 证据：`evidence/R4-AC7-03-red-checkmate-win.png`、`evidence/R4-AC9-0-score-lose.png`、`evidence/R4-AC20-01-draw-agreed-A.png`、`evidence/R4-AC8-04-ai-mates-player.png`、`evidence/R4-AC13-xq-03-red-timeout-lose.png`、`evidence/R4-AC7-AC9-AC20-steps.md`、原型 `evidence/R4-PROTO-xiangqi-win-1440.png`、`evidence/R4-PROTO-xiangqi-losezero-1440.png`。

### LF-009 德扑牌桌布局 — 达标（met）

- 结果：绿色台面木色边框的椭圆牌桌在标题行下方，按宽度放大；9 个座位环绕，自己在正下方；手牌在座位框内名字上方，亮牌不压名字；下注筹码在座位与公共牌之间；庄家“D”标记；公共牌与底池在中央；“我的筹码”“本手记录”在牌桌下方。满 9 人（3 真人 + 6 电脑）一手进行中与摊牌、三人全下及分池时，桌面与手机宽度下都没有互相遮挡。
- 证据：`evidence/R4-LF-poker-full9-desktop.png`、`evidence/R4-LF-poker-full9-mobile.png`、`evidence/R4-LF-poker-full9-showdown-desktop.png`、`evidence/R4-LF-poker-full9-showdown-mobile.png`、`evidence/R4-LF-poker-allin-desktop.png`、`evidence/R4-LF-poker-allin-mobile.png`、`evidence/R4-LF-poker-sidepots-desktop.png`、`evidence/R4-LF-poker-sidepots-mobile.png`、`evidence/R4-LF-poker-steps.md`、原型 `evidence/R4-PROTO-poker-showdown-1440.png`、`evidence/R4-PROTO-poker-botsfull-1440.png`。

### LF-010 德扑标题行与操作区 — 达标（met）

- 结果：标题行显示牌桌名、房间号、“x/9 人”（有电脑时“· 含电脑 N”，如“2/9 人 · 含电脑 1”“9/9 人 · 含电脑 7”）、“无限注 · 盲注 5/10”、“行动限时 30 秒”和“离桌”；房主另有“🤖 加入电脑玩家”，坐满 9 人时禁用并写“已坐满 9 人”，非房主没有。轮到自己时操作区有“弃牌”“跟注/过牌”“加注到 X”，以及带“½池/1池/全下”快捷键的加注额滑块。摊牌时牌桌中央显示“主池 2,910 → …（顺子）”“边池 40 → …（两对）”。
- 证据：`evidence/R4-AC15-06-bot-added.png`、`evidence/R4-AC24-05-full-owner-desktop.png`、`evidence/R4-AC24-01-nonowner-view.png`、`evidence/R4-LF-poker-myturn-desktop.png`、`evidence/R4-LF-poker-sidepots-desktop.png`、`evidence/R4-LF-poker-steps.md`、原型 `evidence/R4-PROTO-poker-preflop-1440.png`、`evidence/R4-PROTO-poker-botsfull-1440.png`。

### LF-011 手机宽度排布 — 达标（met）

- 结果：390 宽下大厅、象棋、德扑、登录、注册页都单列排布，文档宽度均为 390（无横向滚动）；顶栏积分与筹码只保留图标和数值并保持一行，用户名收进头像菜单；象棋棋盘按屏宽缩放；德扑下注额显示在座位框内（如“跟注 10”），操作按钮换行排布（弃牌/跟注一行，快捷键一行），加注滑块宽 348 像素占满一行，“加注到 20”单独一行。
- 证据：`evidence/R4-LF-lobby-xiangqi-mobile.png`、`evidence/R4-LF-login-mobile.png`、`evidence/R4-LF-register-mobile.png`、`evidence/R4-LF-xq-black-mobile-full.png`、`evidence/R4-LF-poker-myturn-mobile-full.png`、`evidence/R4-LF-poker-full9-mobile.png`、`evidence/R4-LF-mobile-steps.md`、`evidence/R4-AC2-steps.md`、原型 `evidence/R4-PROTO-poker-preflop-390.png`。

### LF-012 象棋横幅位置（含“自己回到对局”横幅）— 达标（met）（第 5 轮重验）

- 预期：1280 与 390 宽度下，“对手求和”“即将超时”“对手掉线”“自己回到对局”等横幅都在标题行下方、棋盘上方，标题与房间号不被盖住，棋盘最下一行在可视范围内；“对手求和”横幅右侧有“同意和棋”“拒绝”（窄屏可换行）；短暂提示在屏幕底部（规格 LF-012、FR-036；原型第 5 轮 xiangqi.html“自己掉线后回到对局”状态在标题行下方显示绿色横幅“已重新连接，回到对局。当前轮到你走，剩余 38 秒。”）。判定方法：横幅非空；横幅矩形与 `#roomTitle`、`#roomNo` 不相交，且两者中心点 `elementFromPoint` 命中自身；横幅上沿 ≥ 标题行下沿、下沿 ≤ 棋盘第一行格点上沿；90 个格点全在视口内，`scrollY=0`，文档宽不超过视口宽。
- 第 4 轮不达标的现象（真实掉线重连路径上不出现“自己回到对局”横幅）本轮已不再出现。按用户路径实测（未用造数入口），1280×720 与 390×844 各 3 条路径，结果一致：
  - 路径 1：开局后第一步之前，轮到走棋的红方关闭整个浏览器 → 对手约 8 秒后看到“对手 … 掉线了，正在等待重连：剩余 46 秒…” → 红方在新浏览器的登录页重新登录，被直接带回房间，约 1.8 秒内出现“已重新连接，回到对局。当前轮到你走，剩余 44 秒。”，之后 8 秒内一直显示，秒数随倒计时递减（44→38，与右侧计时 0:37/0:38 一致）；位置符合（1280：标题底 96、房间号底 97，横幅 105～143，格点 196～696/720；390：标题底 82、房间号底 83，横幅 91～123，格点 171～561/844）。红方在界面上走 a0→a1 后，横幅消失，状态行“对手思考中…”，不再停留“当前轮到你走”（第 4 轮观察 1 的现象也不再出现）。
  - 路径 2：已走 2 步、没轮到走棋的黑方关闭房间页（同一浏览器保留登录）→ 对手看到“对手 … 掉线了。轮到对手走时开始计时 60 秒…” → 黑方重新打开房间地址，横幅“已重新连接，回到对局。”（没轮到自己，不写剩余时间），状态行“对手思考中…”，位置符合；红方走子后该横幅消失、黑方状态行“轮到你走”。
  - 路径 3：已走 3 步、轮到走棋的黑方关闭整个浏览器后重新登录 → “已重新连接，回到对局。当前轮到你走，剩余 44 秒。”，位置符合。
  - 同时取样（1280）：回来的一方显示“回到对局”横幅期间，对手一侧依次显示“掉线了…”→“对手 … 已重新连接，对局继续。”（约 3 秒）→ 消失。
- 与其余横幅的关系与位置（本轮在同一候选版本上复核，两种宽度都符合）：“自己回到对局”横幅出现后用造数入口把本步剩余时间设为 9 秒（计划 §7.2 首版“缩短当前行动限时”），横幅换成“还剩不到 10 秒！60 秒内不走子将超时判负。”；“对手求和”横幅带“同意和棋”“拒绝”（390 宽下换到第二行）、“已向对手发出求和…”、“对手拒绝了求和，对局继续。 知道了”位置都符合。“还没轮到你走”短暂提示在屏幕底部沿用第 4 轮结论（本次修改只涉及横幅）。
- 与原型对照：横幅颜色（绿色）、文字、位置与原型 `R4-PROTO-xiangqi-back-1280.png`、`R4-PROTO-xiangqi-back-390.png` 一致。
- 证据：`evidence/R5-LF-012-1280-steps.md`、`evidence/R5-LF-012-390-steps.md`（含每 0.25 秒取样与测量）、`evidence/R5-LF-012-1280-api.jsonl`、`evidence/R5-LF-012-390-api.jsonl`、`evidence/R5-LF-012-1280-1a-black-sees-red-offline.png`、`evidence/R5-LF-012-1280-1b-red-self-back.png`、`evidence/R5-LF-012-1280-1c-red-after-move.png`、`evidence/R5-LF-012-1280-2a-black-self-back.png`、`evidence/R5-LF-012-1280-2b-black-after-red-move.png`、`evidence/R5-LF-012-1280-3a-black-self-back.png`、`evidence/R5-LF-012-390-1b-red-self-back.png`、`evidence/R5-LF-012-390-1c-red-after-move.png`、`evidence/R5-LF-012-390-2a-black-self-back.png`、`evidence/R5-LF-012-390-3a-black-self-back.png`；其余横幅与优先级：`evidence/R5-LF-012b-1280-steps.md`、`evidence/R5-LF-012b-390-steps.md`、`evidence/R5-LF-012b-1280-api.jsonl`、`evidence/R5-LF-012b-390-api.jsonl`、`evidence/R5-LF-012b-1280-2-timeout-warning-replaces-self-back.png`、`evidence/R5-LF-012b-390-3-opponent-draw-offer-red.png`、`evidence/R5-LF-012b-390-5-draw-declined-black.png`；双方同步取样：`evidence/R5-LF-012c-1280-steps.md`、`evidence/R5-LF-012c-1280-opponent-reconnected-black.png`；原型 `evidence/R4-PROTO-xiangqi-back-1280.png`、`evidence/R4-PROTO-xiangqi-back-390.png`。
- 说明：`R5-LF-012b-*-1b-opponent-reconnected-black.png` 是在回来一方的横幅刚出现时截的，对手一侧当时仍是“掉线了…”横幅（随后变为“已重新连接”，见 `R5-LF-012c-1280-steps.md`），文件名中的 “reconnected” 指拍摄时机，不代表横幅内容。

### LF-013 德扑横幅在标题行下方 — 达标（met）

- 结果：同桌玩家掉线时，“… 掉线中。正在等待其重连：剩余 22 秒，超时自动弃牌。”横幅在桌面（标题行底 101，横幅 113～153，牌桌从 163 开始）与手机（标题行底 121，横幅 133～191，牌桌从 201 开始）都在标题行下方、牌桌上方，没有盖住牌桌名和房间号。
- 证据：`evidence/R4-LF-poker-steps.md`、`evidence/R4-LF-013-poker-banner-desktop.png`、`evidence/R4-LF-013-poker-banner-mobile.png`、`evidence/R4-AC14-07-poker-M-sees-Q-offline.png`、原型 `evidence/R4-PROTO-poker-drop-1440.png`。

### LF-014 电脑玩家座位与房主按钮 — 达标（met）

- 结果：电脑座位蓝色边框、名字“🤖 电脑 N”、副标签“电脑玩家/思考中…/本手结束后离座”；房主视角电脑座位角上有“×”，空位显示“空位 ＋ 电脑玩家”；只有房主一人时中央“等待其他玩家入座… 至少 2 人入座才会开始发牌（当前 1/9，含电脑玩家）”和“🤖 加入电脑玩家补位”；非房主视角没有这些按钮。与原型“只有我·房主加入电脑”“已加 2 名电脑”“和电脑打一手”状态一致（原型 botplay 状态中的说明横幅是原型演示用的操作提示，产品不显示，不计）。
- 证据：`evidence/R4-AC15-05-only-me-desktop.png`、`evidence/R4-AC15-05-only-me-mobile.png`、`evidence/R4-AC15-08-bot-thinking.png`、`evidence/R4-AC24-01-nonowner-view.png`、`evidence/R4-AC24b-02-bot-removing-seat.png`、原型 `evidence/R4-PROTO-poker-waiting-1440.png`、`evidence/R4-PROTO-poker-botplay-1440.png`。

### LF-015 大厅德扑卡片的电脑玩家标记 — 达标（met）

- 结果：德扑卡片座位圆点真人为绿色（rgb 60,207,126）、电脑为蓝色（rgb 78,163,255），有电脑时注明“● 其中电脑玩家 N 名”（1 名、7 名两种情况均见）。
- 证据：`evidence/R4-AC15-steps.md`、`evidence/R4-AC15-07-lobby-card-desktop.png`、`evidence/R4-AC15-07-lobby-card-mobile.png`、`evidence/R4-AC24-06-T-lobby-full.png`、原型 `evidence/R4-PROTO-lobby-poker-1440.png`。

### LF-016 结算框手号与“只记一次”说明 — 达标（met）

- 结果：结算框标题“本手结算 第 N 手”；框内“每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。”；有电脑玩家时另有“和电脑玩家的输赢照常计入你的账户筹码；电脑玩家没有账户，每手按 1,000 参与。”；本手记录每手以“第 N 手”开头（如“第 1 手 / 电脑 1 入座… / 庄家 …”）。
- 证据：`evidence/R4-AC15-09-settlement-desktop.png`、`evidence/R4-AC16-ackloss5-pending-P-desktop.png`、`evidence/R4-AC24-05-full-owner-mobile.png`、`evidence/R4-AC15-steps.md`、原型 `evidence/R4-PROTO-poker-lost-1440.png`。

### LF-017 移除电脑与最后一名真人离桌的确认框 — 达标（met）

- 结果：牌局中移除电脑玩家的确认框“移除电脑玩家 / 牌局进行中。电脑 1 会把这一手打完，本手结束后离座。/ 取消 · 移除”；最后一名真人离桌确认框含“你是桌上最后一名真人玩家。离开后牌桌关闭，桌上的 N 名电脑玩家一并移出，大厅不再显示这张牌桌。”与原型一致。
- 证据：`evidence/R4-AC24b-01-remove-confirm.png`、`evidence/R4-AC24b-04-last-human-leave-confirm.png`、`evidence/R4-AC24b-07-last-human-confirm-2.png`、原型 `evidence/R4-PROTO-poker-botrm-1440.png`、`evidence/R4-PROTO-poker-botleave-1440.png`。

## 未申报的自定事项

没有发现意图、规格都没写、实现报告“实现中自定的事项”也没列出的行为。核验中见到的辅助行为（注册成功卡片 3 秒后进大厅、电脑对手约 0.8 秒应着、移除电脑玩家后的底部提示、结算框“结算中…（自动重试中）”、连续超时离桌后留在牌桌页、最后一名未入座真人离桌也弹确认框等）都已在实现报告中列出。第 5 轮看到的“回到对局”横幅的出现条件、持续到下一步走子、秒数随倒计时更新、剩余不到 10 秒时让位给“即将超时”横幅，均已列在实现报告“实现中自定的事项（第 6 次实现追加）”中。

## 观察（不判达标与否）

1. （第 4 轮观察，第 5 轮已不再出现）第 4 轮中“回到对局”横幅在走子后仍写“当前轮到你走”；第 5 轮在真实重连路径上走子后横幅即消失（`evidence/R5-LF-012-1280-1c-red-after-move.png`）。
2. 德扑本手进行中点“离桌”，确认框“离桌后账户筹码”显示的是当前账户（例如 0），不含本手已投入、离桌后会在本手结束时扣除的筹码（实际随后变为 −10）。原型“离桌”状态同样只显示当前账户，按原型不判（`evidence/R4-AC23-01-leave-confirm-midhand.png`）。
3. 非成员打开已坐满的牌桌地址时，背景标题行人数标签显示“9/9 人”，没有“· 含电脑 7”；弹窗文字已说明“真人与电脑玩家合计”（`evidence/R4-AC24-07-T-table-full.png`）。
4. 玩家离桌后再次进入同一牌桌时，入座确认框下层仍保留上一手（离桌那一手）的结算框，两框同时出现（`evidence/R4-AC10-AC11-steps.md` 中“再次进入牌桌，入座确认框”一行）。
5. 大厅满员牌桌卡片右侧“人数已满”在 1440 宽度下折成两行（`evidence/R4-AC24-06-T-lobby-full.png`），内容完整，属轻微排版。
7. 页面在刷新或离开时，浏览器控制台出现未捕获的 `AbortError: signal is aborted without reason`（长轮询被中止），页面上无报错提示，不影响使用（见各 `R4-*-api.jsonl` 中的 `pageerror` 记录，如 `evidence/R4-AC15-api.jsonl`）。
6. 电脑玩家行动间隔在测试环境上测得 1.17～3.03 秒（含一次接口往返与 50 毫秒取样），上沿略超 3.00 秒属测量误差范围（计划 K6）。

## 冒烟的挑选与确认

- 本次端到端用例只给出一条整体命令 `npm ci --no-audit --no-fund && npm run test:e2e`（约 9～11 分钟，不适合作冒烟）。按编码计划 §7.4 的单文件运行方式，从本次新增的用例中挑 2 条覆盖本次主路径、单独运行用时短的文件：
  1. 德扑电脑玩家补位（AC15/AC12/AC24 主路径）：`npx playwright test -c e2e/playwright.config.ts e2e/poker-bots.spec.ts`
  2. 德扑每手只记一次（AC16，含结算确认丢失重试）：`npx playwright test -c e2e/playwright.config.ts e2e/poker-settlement.spec.ts`
- 实现报告“冒烟用例更新”为“无”（项目还没有冒烟集 `.ai-delivery/smoke/`），没有需要确认的更新或去掉的用例。

## 汇总

| 结论 | 条目 |
|---|---|
| 达标（met） | AC1～AC24（24 条，沿用第 4 轮）；LF-001～LF-011、LF-013～LF-017（16 条，沿用第 4 轮）；LF-012（第 5 轮重验） |
| 不达标 | 无 |
| 无法验证 | 无 |

- 第 5 轮：LF-012 在新候选版本（`33990db`）上重验，掉线的玩家经登录页重新登录或重新打开房间地址回到象棋对局时，“已重新连接，回到对局。…”横幅都在标题行下方显示，不遮挡标题与房间号，棋盘全部格点在一屏内（1280×720、390×844 各 3 条路径），判达标。
- 本次修订的三件事：德扑电脑玩家补位（AC12、AC15、AC24、LF-014/015/017）、每手只记一次（AC16）、象棋横幅不遮挡标题和房间号且棋盘一屏内（AC17、LF-006、LF-012）均达标。
- 测试数据：所有测试账号均为自建 `t_` 账号（第 4 轮另有自建的 `twm`、`测试ei4`）；第 5 轮只在一处用了造数入口（计划 §7.2 首版“缩短当前行动限时”，用于复核“即将超时”横幅优先），口令未写入记录。

## 进度

- 已验：第 4 轮 AC1～AC24、LF-001～LF-017 全部；第 5 轮重验 LF-012（达标）
- 剩余：无
- 下一步：无（核验完成，结果信封已提交）
