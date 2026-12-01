# AC13 超时（真实等待 60 秒与 30 秒）

象棋房间 2752；德扑房间 6215

- 象棋：红方 t_703l32dn 回合截止 - serverNow = 59766 ms
- 德扑：第 1 手行动者座位 1（t_sqb6pt86），actionDeadline - serverNow = 29976 ms
- 德扑：约 29976 ms 后行动者被处理：lastAction=timeout_fold，folded=true，timeoutStreak=1，result=[{"amount":10,"winners":[{"seat":1,"username":"t_epfa4uuc","amount":10,"handName":null}]}]
- 德扑：超时者页面含“超时”“自动弃牌”=true
- 象棋：截止后约 6666 ms（相对 7 秒前截图）phase=ended，result={"winner":"black","reason":"timeout","settlement":{"rated":true,"applied":true,"pending":false,"entries":[{"userId":120,"username":"t_bf1wqbcy","before":1000,"after":1010,"delta":10},{"userId":121,"username":"t_703l32dn","before":1000,"after":990,"delta":-10}]}}
- 象棋：红方结果框：你输了 你 60 秒内未走子，超时判负 · 对手 t_bf1wqbcy 象棋积分 1000 → 990 （−10） 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局
- 象棋：黑方结果框：你赢了 对手 60 秒内未走子，超时判负 · 对手 t_703l32dn 象棋积分 1000 → 1010 （+10） 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局
- 人机：用 deadline 造数缩短到 1.5 秒后 result={"winner":"black","reason":"timeout","settlement":{"rated":false,"applied":true,"pending":false,"entries":[{"userId":124,"username":"t_0it54p6k","before":1000,"after":1000,"delta":0}]}}；结果框：你输了 你 60 秒内未走子，超时判负 · 人机对战 象棋积分 1000 → 1000 （±0） 和电脑对战不计积分，积分保持不变。 回到大厅 再来一局
