# AC15 一名真人加电脑补位（含 LF-014/LF-015/LF-016 截图）

- t_694veis 在大厅点“开房间”选德州扑克，点“创建并进入”，进入牌桌 2996（截图 AC15-01/02）
- 入座确认框：["入座确认\n牌桌\nt_694veis 的牌桌 · 0/9 人\n带入筹码\n1,000（固定，不可修改）\n你的账户筹码\n0\n账户筹码为 0 或负数也可以入座。牌局只是娱乐，筹码不与真钱挂钩。\n确认后点一个空座位坐下。牌局进行中入座，从下一手开始参与。\n返回大厅\n带入 1,000 入座"]
- 入座后：counts={"seated":1,"bots":0,"humanMembers":1}，status=waiting，hand=null，我的座位=0
- 页面含“至少 2 人入座才会开始发牌”=true；含“加入电脑玩家补位”按钮=1；标题行“加入电脑玩家”按钮=1；空位“＋ 电脑玩家”按钮=8
- 只有 1 人在座再等 4 秒：status=waiting，hand=null
- 点“🤖 加入电脑玩家补位”后：counts={"seated":2,"bots":1,"humanMembers":1}，座位=[[0,"human","t_694veis"],[1,"bot","电脑 1"]]，nextHandAt-serverNow=4299 ms；页面含“2/9 人 · 含电脑 1”=true，含“🤖 电脑 1”=true
- 点击到第一手开始（快照出现 hand）约 5094 ms；handNo=1，withBots=true
- t_q4w8cjn 在大厅德扑列表看到这张牌桌卡片：{"t":"♜ 中国象棋 · 盲棋 双人联机 / 人机对战 · 计积分 ♠ 德州扑克 2～9 人同桌 · 筹码可为负 我的战绩 象棋积分 1000 德扑账户筹码 0 象棋：联机赢 +10，输 −10，最低 0；人机不计分。 德扑：每次入座固定带入 1,000，盈亏计入账户筹码，可以为负。 德州扑克 牌桌 ⟳ 刷新 ＋ 开房间 全部 可加入 对局中/已满 已满的牌桌不能入座；牌局进行中可以入座，从下一手开始参与 t_694veis 的牌桌 可入座 房间号 2996 · 房主 t_694veis 2/9 入座 其中电脑玩家 1 名 牌局进行中，入座后从下一手开始参与 p6 等待中 房间号 9852 · 房主 t_cq0immf 0/9 入座","dots":["f:rgb(60, 207, 126)","f bot:rgb(78, 163, 255)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)","botdot:rgb(78, 163, 255)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)",":rgb(42, 53, 80)"]}
- 大厅接口：[{"id":"2996","game":"poker","name":"t_694veis 的牌桌","owner":{"username":"t_694veis","xiangqiScore":null},"players":2,"bots":1,"capacity":9,"status":"open","joinable":true,"createdAt":1796124447859}]
- 第 1 手结算框文字：["本手结算 第 1 手\n结果\n赢得 150\n本手盈亏\n+75\n账户筹码\n0 → 75\n账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 1000）。\n每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。\n和电脑玩家的输赢照常计入你的账户筹码；电脑玩家没有账户，每手按 1,000 参与。\n桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。\n离桌\n继续下一手"]
- 电脑玩家行动记录（actionDeadline 为 null 表示不计 30 秒限时；msFromMyActResponse 为我方行动返回到观察到电脑行动的时间，取样间隔 50 ms）：
```
{"hand":1,"phase":"preflop","actionDeadline":null,"msFromMyActResponse":2628,"msFromSeen":2516,"action":"check","timeout":false}
{"hand":1,"phase":"flop","actionDeadline":null,"msFromMyActResponse":null,"msFromSeen":1557,"action":"check","timeout":false}
{"hand":1,"phase":"turn","actionDeadline":null,"msFromMyActResponse":2094,"msFromSeen":2092,"action":"bet","timeout":false}
{"hand":1,"phase":"river","actionDeadline":null,"msFromMyActResponse":1982,"msFromSeen":1980,"action":"bet","timeout":false}
{"hand":2,"phase":"preflop","actionDeadline":null,"msFromMyActResponse":null,"msFromSeen":2241,"action":"call","timeout":false}
{"hand":2,"phase":"flop","actionDeadline":null,"msFromMyActResponse":2562,"msFromSeen":2560,"action":"check","timeout":false}
{"hand":2,"phase":"turn","actionDeadline":null,"msFromMyActResponse":1277,"msFromSeen":1275,"action":"bet","timeout":false}
{"hand":2,"phase":"river","actionDeadline":null,"msFromMyActResponse":1230,"msFromSeen":1227,"action":"bet","timeout":false}
{"hand":3,"phase":"preflop","actionDeadline":null,"msFromMyActResponse":1864,"msFromSeen":1862,"action":"raise","timeout":false}
{"hand":3,"phase":"flop","actionDeadline":null,"msFromMyActResponse":2133,"msFromSeen":2131,"action":"check","timeout":false}
{"hand":3,"phase":"turn","actionDeadline":null,"msFromMyActResponse":3034,"msFromSeen":3032,"action":"check","timeout":false}
{"hand":3,"phase":"river","actionDeadline":null,"msFromMyActResponse":1438,"msFromSeen":1437,"action":"check","timeout":false}
{"hand":4,"phase":"preflop","actionDeadline":null,"msFromMyActResponse":null,"msFromSeen":2756,"action":"call","timeout":false}
{"hand":4,"phase":"flop","actionDeadline":null,"msFromMyActResponse":2390,"msFromSeen":2387,"action":"check","timeout":false}
{"hand":4,"phase":"turn","actionDeadline":null,"msFromMyActResponse":2973,"msFromSeen":2971,"action":"check","timeout":false}
{"hand":4,"phase":"river","actionDeadline":null,"msFromMyActResponse":1170,"msFromSeen":1168,"action":"check","timeout":false}
```
- 每手结算核对（账户 /api/me 变化 = 本手 delta，且 before = 上手后数值）：
```
{"hand":1,"delta":{"userId":488,"username":"t_694veis","before":0,"after":75,"delta":75,"applied":true},"meAfter":75,"chipsBefore":0,"ok":true,"attempts":1,"pots":[{"amount":150,"winners":[{"seat":0,"username":"t_694veis","amount":150,"handName":"葫芦"}]}],"shown":["0","1"],"log":["电脑 1 下注 18","t_694veis 跟注 18","河牌：4s","电脑 1 下注 47","t_694veis 跟注 47","主池 150：t_694veis（葫芦）"]}
{"hand":2,"delta":{"userId":488,"username":"t_694veis","before":75,"after":15,"delta":-60,"applied":true},"meAfter":15,"chipsBefore":75,"ok":true,"attempts":1,"pots":[{"amount":120,"winners":[{"seat":1,"username":"电脑 1","amount":120,"handName":"顺子"}]}],"shown":["0","1"],"log":["t_694veis 跟注 19","河牌：4c","t_694veis 过牌","电脑 1 下注 31","t_694veis 跟注 31","主池 120：电脑 1（顺子）"]}
{"hand":3,"delta":{"userId":488,"username":"t_694veis","before":15,"after":-5,"delta":-20,"applied":true},"meAfter":-5,"chipsBefore":15,"ok":true,"attempts":1,"pots":[{"amount":40,"winners":[{"seat":1,"username":"电脑 1","amount":40,"handName":"一对"}]}],"shown":["0","1"],"log":["电脑 1 过牌","t_694veis 过牌","河牌：Ad","电脑 1 过牌","t_694veis 过牌","主池 40：电脑 1（一对）"]}
{"hand":4,"delta":{"userId":488,"username":"t_694veis","before":-5,"after":-15,"delta":-10,"applied":true},"meAfter":-15,"chipsBefore":-5,"ok":true,"attempts":1,"pots":[{"amount":20,"winners":[{"seat":1,"username":"电脑 1","amount":20,"handName":"高牌"}]}],"shown":["0","1"],"log":["t_694veis 过牌","电脑 1 过牌","河牌：As","t_694veis 过牌","电脑 1 过牌","主池 20：电脑 1（高牌）"]}
```
- 摊牌前房主快照中电脑底牌从未出现（shown 中无电脑座位、座位对象无底牌字段）：true
- 结束时 /api/me pokerChips=-15，xiangqiScore=1000；顶栏文字：DeonGame / 德州扑克 ♜ 象棋积分1000 ♠ 德扑筹码−15 T t_694veis ▾
