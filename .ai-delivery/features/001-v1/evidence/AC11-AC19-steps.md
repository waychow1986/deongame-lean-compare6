# AC11 负筹码 / AC19 盲注、自动开局、自动再带入（房间 5236）

M=t_wjapwbz4（座位1），N=t_en5a95hr（座位2，账户预设 −2,350）；第 1 手牌序：As 7d Ah 2c 4d 3c 8d Jc 4h 5s 4s 9h

- N 大厅顶栏筹码：−2,350
- 入座确认框：入座确认 牌桌 AC11负筹码lrv · 1/9 人 带入筹码 1,000（固定，不可修改） 你的账户筹码 −2,350 账户筹码为 0 或负数也可以入座。牌局只是娱乐，筹码不与真钱挂钩。 确认后点一个空座位坐下。牌局进行中入座，从下一手开始参与。 返回大厅 带入 1,000 入座
- N 入座：stack=1000，me.accountChips=-2350
- 第 1 手：入座后约 5191 ms 开始；button=0 sb=0 bb=1；下注额 seat0=5 seat1=10
- M 跟注 → 200
- N 界面全下后：N lastAction=allin，allIn=true
- M 跟注全下 → 200
- 第 1 手结果：{"pots":[{"amount":2000,"winners":[{"seat":0,"username":"t_wjapwbz4","amount":2000,"handName":"一对"}]}],"deltas":[{"userId":118,"username":"t_wjapwbz4","before":0,"after":1000,"delta":1000,"applied":true},{"userId":119,"username":"t_en5a95hr","before":-2350,"after":-3350,"delta":-1000,"applied":true}],"settlementPending":false}
- 第 1 手后 N 账户=-3350，象棋积分=1000；N 桌上筹码=0
- N 页面顶栏筹码：−3,350
- 第 2 手在上一手结束后约 5153 ms 开始；N stack+bet=1000（自动再带入 1,000）；button=1，N 下注=5；盲注 sb=1 bb=0
- 第 2 手开始时 N 账户=-3350（再带入不改变账户）
- N 在界面点“弃牌”
- 第 2 手结果 deltas=[{"userId":118,"username":"t_wjapwbz4","before":1000,"after":1005,"delta":5,"applied":true},{"userId":119,"username":"t_en5a95hr","before":-3350,"after":-3355,"delta":-5,"applied":true}]
- 第 2 手后 N 账户=-3355，象棋积分=1000
- N 顶栏筹码：−3,355；积分：1000
- N 离桌后账户=-3355（离桌不改变账户）
