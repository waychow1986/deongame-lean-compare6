# AC14 掉线与重连

象棋房间 5223（红 t_6k4wew93，黑 t_geka9m7l）；德扑房间 7438（M=t_ckchwji3，N=t_mi3m0yak）

- 红方走 b0 后轮到黑方，黑方截止剩余 58995 ms
- 黑方关闭浏览器约 11 秒后：红方快照中黑方 connected=false；红方页面含“掉线中”=true
- 黑方重新登录：登录后页面文字（0.4 秒时）：DeonGame 对战游戏大厅 ♜ 中国象棋 · 盲棋 ♠ 德州扑克 登录 你有一局进行中的对局（中国象棋 · 房间 5223），行动限时剩余 48 秒。正在回到对局… 用户名 密码 登录 还没有账号？注册
- 黑方 2.9 秒后地址：/xiangqi?room=5223
- 重连后局面与掉线前一致=true；着法记录条数=1；剩余时间=43264 ms（掉线前 58995，经过约 15729 ms）
- 黑方页面显示着法记录第 1 步=true
- 红方看到黑方 connected=true；红方页面含“掉线中”=false
- 黑方重连后在界面走 a6→a5：moveNo=2，turn=red
- 红方在自己回合掉线并超过限时（deadline 造数缩短）：result={"winner":"black","reason":"timeout","settlement":{"rated":true,"applied":true,"pending":false,"entries":[{"userId":136,"username":"t_geka9m7l","before":1000,"after":1010,"delta":10},{"userId":135,"username":"t_6k4wew93","before":1000,"after":990,"delta":-10}]}}
- 红方超限后再登录：0.4 秒时页面：DeonGame / 中国象棋 · 盲棋 ♜ 象棋积分990 ♠ 德扑筹码0 T t_6k4wew93 ▾ AC14重连g5a 房间号 5223 联机对战 · 计积分 对局结束 楚 河 漢 界 将 军 暗 暗 暗 暗 將 暗 暗 暗 暗 暗 暗 暗 暗 暗 暗 士 暗 暗 暗 暗 暗 暗 相 暗 暗 暗 暗 帥 暗 暗；最终地址：/xiangqi?room=5223
- 德扑：轮到 N 行动，N 底牌=["2h","3c"]，剩余 29496 ms
- N 关闭浏览器约 10 秒后：M 快照 N connected=false；M 页面含“掉线中”=true
- N 重新登录 0.4 秒时页面：DeonGame 对战游戏大厅 ♜ 中国象棋 · 盲棋 ♠ 德州扑克 登录 你有一局进行中的对局（德州扑克 · 房间 7438），行动限时剩余 20 秒。正在回到对局… 用户名 密码 登录 还没有账号？注册；最终地址：/poker?room=7438
- N 回来后：底牌=["2h","3c"]（与掉线前一致=true），toAct=1，剩余 15037 ms，桌上筹码=["990/10","990/10"]
- N 回来后在界面点“过牌”：phase=flop，M 看到 N connected=true
