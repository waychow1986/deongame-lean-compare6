# AC20 中途离桌与连续超时离桌

离桌牌桌 6693（座位1=t_o701pwu0）；超时牌桌 9393（N=t_r011iu5h 座位2）

- 第 1 手：button=0 sb=1 bb=2 行动者=0
- 座位1 加注到 50 → 200""
- 座位2 跟注 → 200
- 座位3 跟注 → 200
- 座位1 本手中点“离桌”确认框：离开牌桌？ 已结束的每一手盈亏都已计入账户筹码。本手进行中离桌视为弃牌，本手已下注的筹码不退回。 离桌后账户筹码 0 留下 离桌回大厅
- 离桌后地址：/lobby?game=poker
- 离桌后牌桌：座位1=null；底池=[{"amount":150,"eligibleSeats":[1,2]}]；phase=flop
- 第 1 手结果：{"pots":[{"amount":150,"winners":[{"seat":2,"username":"t_jejtk2nw","amount":150,"handName":"两对"}]}],"deltas":[{"userId":125,"username":"t_o701pwu0","before":0,"after":-50,"delta":-50,"applied":true},{"userId":126,"username":"t_vxz5eqoq","before":0,"after":-50,"delta":-50,"applied":true},{"userId":127,"username":"t_jejtk2nw","before":0,"after":100,"delta":100,"applied":true}],"settlementPending":false}
- 离桌玩家账户=-50（预期 −50）
- 第 1 手开始，N 座位 timeoutStreak=0
- 第 1 手 N 超时：lastAction=timeout_fold，timeoutStreak=1
- 第 2 手开始，N 座位 timeoutStreak=1
- 第 2 手 N 超时：lastAction=timeout_fold，timeoutStreak=2
- 第 3 手开始，N 座位 timeoutStreak=（已离座）
- 连续两手超时后：座位2=null；在座=t_6rf6kmia,t_ba1ky84a
- N 页面文字含“连续 2 手超时”=true；N 地址=/poker?room=9393
- N /api/me activeRoom={"roomId":"9393","game":"poker","mode":null,"name":"AC20超时iya","inGame":false,"myTurnDeadline":null}
