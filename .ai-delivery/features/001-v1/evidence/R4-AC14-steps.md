# AC14 掉线后限时内重新登录回到原对局（象棋 + 德扑），超限按 AC13

- 象棋房间 2922：红=t_j5ocu3q，黑=t_rpp78ur。红走 a0→a1（200），轮到黑
- 黑方关闭浏览器约 8633 ms 后：红方快照中黑方 connected=false；红方页面掉线提示：["对手 t_rpp78ur 掉线了，正在等待重连：剩余","掉线中"]
- 黑方在登录页重新登录，0.4 秒时页面文字：DeonGame 对战游戏大厅 ♜ 中国象棋 · 盲棋 ♠ 德州扑克 登录 你有一局进行中的对局（中国象棋 · 房间 2922），行动限时剩余 52 秒。正在回到对局… 用户名 密码 登录 还没有账号？注册
- 黑方地址=https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/xiangqi?room=2922；局面与掉线前一致=true，moveNo=1，轮到=black
- 黑方回来后走 a9→a8：200
- 红方看到黑方 connected=true
- 红方在自己回合掉线并超过限时（造数入口缩短到 12 秒）：结果={"winner":"black","reason":"timeout","settlement":{"rated":true,"applied":true,"pending":false,"entries":[{"userId":512,"username":"t_rpp78ur","before":1000,"after":1010,"delta":10},{"userId":511,"username":"t_j5ocu3q","before":1000,"after":990,"delta":-10}]}}
- 红方超限后再登录：地址=https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/xiangqi?room=2922，积分=990
- 德扑牌桌 9715：M=t_wkl7rcx 跟注后轮到 Q=t_oiy5lpb，Q 底牌=Qd,Qc，剩余 29496 ms
- Q 关闭浏览器约 9068 ms 后：M 快照 Q connected=false；M 页面：["t_oiy5lpb 掉线中。 正在等待其重连：剩余 21 秒，超时自动弃牌。","21 秒 · 掉线"]
- Q 重新登录 0.4 秒时页面：DeonGame 对战游戏大厅 ♜ 中国象棋 · 盲棋 ♠ 德州扑克 登录 你有一局进行中的对局（德州扑克 · 房间 9715），行动限时剩余 21 秒。正在回到对局… 用户名 密码 登录 还没有账号？注册
- Q 地址=https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/poker?room=9715；底牌=Qd,Qc（一致=true），轮到座位=1，剩余 16675 ms
- Q 在界面点“过牌”后：phase=flop，M 看到 Q connected=true
