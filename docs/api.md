# DeonGame 接口契约

本文与已批准编码计划 `.ai-delivery/features/001-v1/plan.md` 的 §4、§7.2、§7.3 一致（原文照录），并按 `.ai-delivery/features/002-v1/plan.md`（象棋积分排行榜与积分漏算修复）的 §4、§7.2、§7.3 增补（§4.5 `Settlement` 与快照、§4.7、§2、§3 中标注“002”的内容）；末尾“实现补充”列出实现时只增不改地补上的只读字段与错误码。

## 1. 接口（计划 §4）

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
| 409 | `ROOM_FULL` | 德扑牌桌 9 个座位都有人（真人与电脑玩家合计），`message` 为“牌桌已坐满 9 人（真人与电脑玩家合计）”（真人入座、真人加入、加入电脑玩家三处共用） |
| 403 | `NOT_OWNER` | 非房主加入或移除电脑玩家，`message`：“只有房主可以加入或移除电脑玩家” |
| 404 | `BOT_NOT_FOUND` | 要移除的座位上没有电脑玩家 |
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
  "players": number,                 // 在座人数；德扑含电脑玩家
  "bots": number,                    // 德扑为在座电脑玩家数，象棋恒为 0
  "capacity": 2|9,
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
    "gameId": string,                                                    // 002：本局对局标识（UUID），结算去重与日志定位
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
`Settlement`：`{ "rated": boolean, "applied": boolean, "pending": boolean, "attempts": number, "entries": [ { "userId", "username", "before", "after", "delta" } ] }`（人机对局 `rated=false`、`entries` 为玩家一人且 `delta=0`；和棋 `rated=true`、`delta=0`）。

象棋积分结算（002，编码计划 K1～K5）：
- 联机分出胜负：赢家 +10、输家 −10 且不低于 0（规则不变）。每局用 `gameId` 写结算记录表 `xiangqi_game_settlements`，同一局对每名对局者只计入一次（含提交成功但确认丢失后的重试）。
- 第一次写库在走子 / 认输 / 求和应答 / 离开的请求内完成，正常情况下响应返回时 `applied=true`。失败时 `pending=true` 并在后台按 0.2、0.4、0.8 … 秒（最长 5 秒）持续重试，不设次数上限，服务不重启就一直重试到计入；计入后改写 `entries` 为数据库确认值、`applied=true`、`pending=false` 并推送新快照。房间关闭后仍继续重试。
- `pending`：已分出胜负、尚未确认计入期间一直为 `true`（`entries` 为结算前积分、`delta=0`）；`pending=false` 且 `applied=false` 的组合在服务运行期间不出现。`attempts`：已尝试写库次数，不结算的局为 0，联机分出胜负的局 ≥ 1。
- 结算中可以“再来一局”，新的一局有新的 `gameId`，各自结算；结算中顶栏、`/api/me`、排行榜显示结算前的积分。
- 服务退出（SIGTERM/SIGINT）或未捕获异常退出时仍未计入的对局，各写一条 error 日志 `xiangqi_settlement_lost`（`roomId`、`gameId`、`gameNo`、`winnerId`、`loserId`、`attempts`、`reason`），不再计入；以前已漏算的对局不补算。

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
  "me": { "userId", "seat": number|null, "isOwner": boolean, "accountChips": number },
  "counts": { "seated": number, "bots": number, "humanMembers": number },  // 在座人数（含电脑）、其中电脑数、房间里的真人成员数
  "seats": [ { "seat": 0…8, "player": null | {
      "kind": "human"|"bot",
      "userId": number|null, "botNo": number|null,    // 电脑玩家 userId=null；真人 botNo=null
      "username",                                     // 电脑玩家为 "电脑 N"
      "removing": boolean,                            // 电脑玩家已被移除、打完本手后离座
      "isOwner", "stack",                             // stack = 桌上筹码（电脑玩家每手开始时为 1,000）
      "connected", "inHand", "folded", "allIn",
      "bet",                                          // 本轮已下注
      "lastAction": "fold"|"check"|"call"|"bet"|"raise"|"allin"|"timeout_fold"|"sb"|"bb"|null,
      "waitingNextHand": boolean, "timeoutStreak": number } } ],
  "hand": null | {
    "handNo", "phase": "preflop"|"flop"|"turn"|"river"|"showdown"|"complete",   // 公开观察点
    "buttonSeat", "sbSeat", "bbSeat",
    "board": [card…],                                 // 已发出的公共牌（0/3/4/5 张）
    "pots": [ { "amount", "eligibleSeats": [n…] } ],  // 主池在前，边池依次在后
    "withBots": boolean,                              // 本手有电脑玩家参与
    "currentBet", "toActSeat": number|null,
    "actionDeadline": number|null,                    // 轮到电脑玩家时为 null（电脑 1～3 秒内行动，不设 30 秒限时）
    "actionSeq": number,
    "myHole": [card, card] | null,
    "myOptions": null | { "canFold": true, "canCheck": bool, "callAmount": number,
                          "canBet": bool, "canRaise": bool, "minRaiseTo": number, "maxRaiseTo": number },  // 只在轮到请求者时给出；…To 为本轮下注总额
    "shown": { "<seat>": [card, card] },             // 摊牌时自动亮出的底牌（A-05）
    "result": null | {
      "pots": [ { "amount", "winners": [ { "seat", "username", "amount", "handName": string|null } ] } ],  // 无人跟到摊牌时 handName=null
      "deltas": [ { "userId", "username", "before", "after", "delta", "applied": boolean } ],  // 只含真人；applied=true 后 before/after 为数据库确认值（FR-044、FR-048）
      "settlementPending": boolean,                   // 仍在写库或重试中（持续重试直到确认计入）
      "settlementAttempts": number },                 // 本手结算已尝试写库的次数（≥1）
    "log": [string…] } }                              // 本手记录（中文）
```
牌型名（`handName`）：皇家同花顺、同花顺、四条、葫芦、同花、顺子、三条、两对、一对、高牌。

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/rooms/{id}/poker/sit` | `{ seat: 0…8 }` | 200 `{ version }`；桌上筹码 1,000；有一手正在进行时 `waitingNextHand=true` | 409 `SEAT_TAKEN`/`ROOM_FULL`；403 `NOT_IN_ROOM` |
| `POST /api/rooms/{id}/poker/bots` | `{ seat?: 0…8 }`（省略时取座位号最小的空位） | 201 `{ version, seat, botNo, name: "电脑 N" }`。没有进行中的一手时立即计入在座人数（满 2 人且至少 1 名真人在座就 5 秒后开局）；有进行中的一手时 `waitingNextHand=true`，从下一手开始参与。编号按本桌加入顺序递增，移除后不复用 | 403 `NOT_IN_ROOM`/`NOT_OWNER`；409 `ROOM_FULL`/`SEAT_TAKEN`；400 `BAD_REQUEST` |
| `POST /api/rooms/{id}/poker/bots/remove` | `{ seat: 0…8 }` | 200 `{ version, removed: "now"\|"after_hand" }`：不在进行中的一手里时立即离座；在里面时打完这一手后离座（重复调用同样返回 `after_hand`） | 403 `NOT_IN_ROOM`/`NOT_OWNER`；404 `BOT_NOT_FOUND`；400 `BAD_REQUEST` |
| `POST /api/rooms/{id}/poker/action` | `{ action: "fold"\|"check"\|"call"\|"bet"\|"raise"\|"allin", amount?: number, actionSeq }`（`bet`/`raise` 的 `amount` 为本轮下注总额） | 200 `{ version }` | 409 `NOT_YOUR_TURN`/`GAME_NOT_ACTIVE`/`STALE_STATE`；422 `INVALID_ACTION`/`AMOUNT_OUT_OF_RANGE` |

离桌即 `POST /api/rooms/{id}/leave`（§4.4）。

牌桌规则（第 4 次实现补充，编码计划 §4.5）：开新一手需要在座 ≥ 2 人且至少 1 名真人在座（掉线中的真人算在座）；每手开始时电脑玩家的桌上筹码重置为 1,000；每手结束时只结算真人，结算用每手随机的 `handId` 写结算记录表，同一手对每名真人只计入一次，失败后按 0.2、0.4、0.8 … 秒（最长 5 秒）持续重试；被移除的电脑玩家在一手结束后离座。房间里没有真人成员时牌桌关闭，电脑玩家一并移出；关闭时如果有一手未结束，已离桌真人的盈亏（已投入额的负数）按同一 `handId` 立即结算。

### 4.7 象棋积分排行榜（002，FR-001～FR-015，AC1～AC5）

`GET /api/leaderboard/xiangqi`：需要登录（未登录 401 `UNAUTHENTICATED`，会话被替换 401 `SESSION_REPLACED`）；无请求参数（多余的查询参数忽略）；只读、不缓存；数据库查询失败 500 `INTERNAL`。响应 200：
```
{ "generatedAt": number,                 // 服务端取数时刻（Unix 毫秒），页面显示为“更新于 时:分”
  "rankLimit": 100,                      // 上榜条件：rank ≤ rankLimit
  "entries": [ { "rank": number, "username": string, "xiangqiScore": number, "tied": boolean, "isMe": boolean } ],
  "me": { "rank": number, "username": string, "xiangqiScore": number, "inList": boolean },
  "tailTie": null | { "rank": number, "count": number } }
```
- 所有注册账号都参加排名；`rank` = 象棋积分比他高的账号数 + 1（同分并列、后面跳号）；`tied` = 与他同分的账号多于 1 个。
- `entries`：名次 ≤ 100 的全部账号（与第 100 名同分的全部列出，可多于 100 行），按 `rank` 升序，同分按用户名码点升序、再按账号编号。
- `me`：请求者本人，与 `entries` 同一快照；`inList` = `rank ≤ rankLimit`。
- `tailTie`：`entries` 多于 `rankLimit` 行时为最后一个名次与该名次的人数，否则 `null`。
- 不返回账号编号、注册时间、胜负场数等其他字段。`xiangqiScore` 与 `/api/me` 的 `user.xiangqiScore` 是同一个数（只来自联机对局，人机对局不变）。

## 2. 测试环境造数入口（计划 §7.2）

- **默认走公开接口**：测试账号用 `POST /api/auth/register` 创建，用户名形如 `t_` + 8 位随机小写字母数字（共 10 个字符，满足 FR-001），每个用例自建账号、自开房间，互不依赖，可重复执行。
- **清理**：用例结束时离开房间（`POST /api/rooms/{id}/leave`），再用造数入口删除自己创建的账号（只允许删除 `t_` 开头的用户名）。
- **只在测试环境开放的造数入口**（D11；需要注入应用机密 `TEST_HOOKS_KEY`，请求头 `X-Test-Hooks-Key`；未注入或不符时 404 `NOT_FOUND`）：

| 方法与路径 | 请求 | 作用 | 用于 |
|---|---|---|---|
| `GET /api/test/xiangqi/{roomId}/layout` | — | 返回当前对局全部棋子的真实种类 `{ pieces: [ { sq, side, type, hidden } ] }` | AC3（连开多局比较暗子排列，玩家接口看不到） |
| `POST /api/test/xiangqi/{roomId}/position` | `{ pieces: [ { sq, side, type, hidden } ], turn: "red"\|"black" }` | 把进行中的对局换成指定局面：明子可放在任意位置；暗子必须位于该方的某个开局位置（`posType` 取该位置的种类，`type` 为其真实种类），否则 400 `BAD_REQUEST`；清空重复局面历史，当前回合重新计时 | AC4～AC8（指定暗子真实种类、士象翻开后在对方阵地、一步杀局面） |
| `POST /api/test/rooms/{roomId}/deadline` | `{ msFromNow: number }`（≥ 0） | 把当前回合（象棋）或当前行动（德扑）的截止时间改为现在 + 指定毫秒 | AC13、AC14、AC20（不必真等 60/30 秒；另有 1 个用例真等，见 §8.1 AC13 行） |
| `POST /api/test/poker/{roomId}/next-hand` | `{ deck?: [card…]（牌堆前缀，按 §5.3 发牌顺序消耗，其余随机）, buttonSeat?: number }` | 指定下一手的牌序与庄家位 | AC10、AC11、AC19、AC20（确定的摊牌、边池、输光） |
| `POST /api/test/poker/{roomId}/settlement-fault` | `{ ackLoss: 1…5 }` | 这张牌桌接下来 `ackLoss` 次结算写库在提交成功之后被当作失败处理，然后自动重试（同一 `handId`，账户不重复计入）。响应 200 `{ ok: true, ackLoss }`；房间不存在 404 `ROOM_NOT_FOUND`；不是德扑牌桌或 `ackLoss` 不合法 400 `BAD_REQUEST`。会产生一条 `settlement_failed` 错误日志（预期） | AC16 |
| `POST /api/test/xiangqi/{roomId}/settlement-fault`（002） | `{ outage: boolean }` 或 `{ ackLoss: 1…5 }`（二者恰好一个） | `outage: true`：这个房间号的联机对局结算尝试在接触数据库之前失败（模拟数据库不可用），直到 `outage: false`；`ackLoss: N`：接下来 N 次结算尝试在提交成功之后被当作失败（模拟确认丢失）。两者都自动重试。响应 200 `{ ok: true, roomId, outage, ackLoss, pending }`（`pending` 为该房间号仍未计入的对局数，房间关闭后也能读到）；房间不存在且该房间号没有未计入的对局 404 `ROOM_NOT_FOUND`；不是象棋房间或请求体不合法 400 `BAD_REQUEST`。第一次失败会产生一条 `xiangqi_settlement_failed` 错误日志（预期）。用例结束时须调用 `{ outage: false }`；新开同号房间时残留的注入被清除 | AC6～AC8 |
| `PUT /api/test/users/{username}/balances` | `{ xiangqiScore?: number(≥0), pokerChips?: number }` | 直接设定积分与账户筹码 | AC9（积分为 0）、AC11（账户为负） |
| `DELETE /api/test/users/{username}` | — | 先让该用户离开所在房间，再删除其会话与账号；只接受 `t_` 开头 | 清理 |


## 3. 公开观察点（计划 §7.3）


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
| 德扑结算是否确认计入、尝试次数 | `room.hand.result.settlementPending`、`settlementAttempts`、`deltas[].applied/before/after` | `true`/`false`；整数 ≥ 1 |
| 德扑座位是真人还是电脑、是否待离座 | `room.seats[].player.kind`、`botNo`、`removing` | `human`/`bot` |
| 德扑在座人数、电脑数、真人成员数 | `room.counts.seated/bots/humanMembers`；`GET /api/rooms` 的 `players`、`bots`、`status` | 整数 |
| 是否房主 | `room.me.isOwner` | `true`/`false` |
| 本手有没有电脑玩家 | `room.hand.withBots` | `true`/`false` |
| 牌桌已关闭 | 大厅列表中不再出现；`GET /api/rooms/{id}/state` 返回 404 `ROOM_NOT_FOUND` | — |
| 象棋一局积分是否已确认计入（002） | `room.game.result.settlement.pending`、`applied` | 结算中 `pending=true, applied=false`；计入后 `pending=false, applied=true` |
| 象棋结算尝试次数（002） | `room.game.result.settlement.attempts` | 不结算的局 0；联机分出胜负 ≥ 1；确认丢失或数据库不可用后 ≥ 2 |
| 象棋本局对局标识（002） | `room.game.gameId` | UUID |
| 某房间号仍未计入的象棋对局数（002，含已关闭的房间） | 造数入口 `settlement-fault` 响应的 `pending`（只在测试环境） | 整数 ≥ 0 |
| 排行榜名次、积分、上榜与否（002） | `GET /api/leaderboard/xiangqi` 的 `entries`、`me`、`tailTie`；页面 `lb-*` 控件 | §4.7 |
| 象棋未计入对局的记录（002） | 服务日志 `level=error`：`event=xiangqi_settlement_failed`（第一次失败）、`event=xiangqi_settlement_lost`（退出时仍未计入），字段 `roomId`、`gameId`、`gameNo`、`winnerId`、`loserId` | 日志只在服务端 |


## 4. 实现补充（只增不改）

| 位置 | 补充 | 说明 |
|---|---|---|
| `XiangqiSnapshot` | `kind: "xiangqi"` | 计划 §4.5 的快照写了两个 `game` 键（`"xiangqi"` 与对局对象），按 JSON 语义后者生效，即 `game` 为对局对象或 `null`；游戏种类由 `kind` 给出。 |
| `PokerSnapshot` | `kind: "poker"` | 与象棋一致，便于页面区分。`game: "poker"` 保留。 |
| `Settlement` | `pending: boolean` | （002 改写含义）已分出胜负、积分尚未确认计入期间一直为 `true`，页面据此显示“象棋积分结算中…”与“恢复后自动计入”的说明；计入后为 `false`。不再出现“结算暂未完成”。 |
| `PokerSnapshot.hand.result` | `settlementPending: boolean` | 同上，德扑每手账户筹码结算写库进行中。 |
| `PokerSnapshot.hand` | `handNames: { "<seat>": string }` | 摊牌亮出的每手牌的牌型名（赢家与非赢家都给出），只在 `shown` 中有该座位时出现。 |
| `PokerSnapshot.me` | `notice: "auto_left" \| null` | 连续 2 手超时被自动离桌后为 `auto_left`，重新入座后清除。 |
| 错误码 | 409 `ALREADY_SEATED` | 已在座位上又请求入座。 |
| 错误码 | 413 `PAYLOAD_TOO_LARGE` | 请求体超过 16 KB。 |
| 错误码 | 503 `TOO_MANY_ROOMS` | 4 位房间号全部占用（理论上限 9000 个房间）。 |
| `POST /api/rooms/{id}/leave` | 成员在房间但房间号与所在房间不符时 403 `NOT_IN_ROOM` | 与计划一致，补充说明。 |
| `GET /api/rooms/{id}/state?after=` | 长轮询期间客户端断开时服务端不写响应 | 页面放弃旧请求时使用。 |
