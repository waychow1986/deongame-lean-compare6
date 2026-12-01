# AC22 盲注/自动开局/自动再带入，AC23 中途离桌与连续超时，AC13/AC14 德扑部分

- 牌桌 8520：X=t_tomjzp1 入座 3 秒后 status=waiting hand=null
- Y=t_odp0qz2 入座（满 2 人）：nextHandAt-serverNow=4997 ms
- 第 1 手在 Y 入座后约 5094 ms 开始；button=0 sb=0 bb=1，下注=[[5,"sb"],[10,"bb"]]，底牌 X=As,Ad
- 第 1 手双方全下：shown={"0":["As","Ad"],"1":["7c","2d"]} board=["8s","Ks","4d","9h","Jc"] pots=[{"amount":2000,"winners":[{"seat":0,"username":"t_tomjzp1","amount":2000,"handName":"一对"}]}] deltas=[["t_tomjzp1",1000,0,1000],["t_odp0qz2",-1000,0,-1000]]；结束后桌上筹码=[2000,0]，nextHandAt-serverNow=4693
- 第 2 手在上一手结果出现后约 4851 ms 开始；Y 桌上筹码=1000（含已下盲注 5）；Y 账户：第 1 手前 0 → 第 1 手后 -1000 → 第 2 手开始时 -1000（自动再带入不改变账户）；button=1
- 双方离开后：X 账户=990，Y 账户=-990（第 2 手中离桌按弃牌计入）
- 牌桌 9763：A=t_vo1bl31（庄家）、B=t_rfdd46o（小盲）、C=t_6c991a9（大盲）
- 翻牌圈 A（已投入 10）点“离桌”，确认框：["离开牌桌？\n已结束的每一手盈亏都已计入账户筹码。本手进行中离桌视为弃牌，本手已下注的筹码不退回。\n离桌后账户筹码\n0\n留下\n离桌回大厅"]
- A 确认后地址=https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/lobby?game=poker；B 看到 A 的座位=null，底池=[{"amount":30,"eligibleSeats":[1,2]}]，本手仍在进行=true；A 此刻账户=0
- 本手结束：pots=[{"amount":30,"winners":[{"seat":2,"username":"t_6c991a9","amount":30,"handName":"两对"}]}] A 的 delta={"userId":506,"username":"t_vo1bl31","before":0,"after":-10,"delta":-10,"applied":true}；A 账户 0 → -10（恰好 −10 一次=true）；3 秒后再查仍为 -10
- 第 2 手轮到 C：actionDeadline-serverNow=29798 ms（限时 30 秒）；C 不操作，等待真实 30 秒
- 约 29904 ms 后 C 被自动弃牌：lastAction=timeout_fold，timeoutStreak=1，C 的 notice=null；C 页面提示：["超时弃牌","t_6c991a9 超时，自动弃牌","你已超时，被自动弃牌"]
- 下一手（第 3 手）轮到 C 时用造数入口把剩余时间缩短到 1.5 秒，C 再次超时：座位 3=null，C me.seat=null，notice="auto_left"；C 页面：["AC23离桌90x","离桌","你连续 2 手超时被自动弃牌，已自动离桌，座位已释放。","t_6c991a9 超时，自动弃牌","AC23离桌90x · 1/9 人","桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。","离桌","你已超时，被自动弃牌"]；地址=https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/poker?room=9763
