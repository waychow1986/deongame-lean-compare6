# AC13 象棋 60 秒超时判负（真实等待）与 AC8 人机对局

- 房间 9254：红=t_936fsw6，黑=t_vwf4e20，开局轮到红方；截止时间-服务器时间=59224 ms。红方不走子，真实等待
- 约 51.5 秒时红方横幅="还剩不到 10 秒！60 秒内不走子将超时判负。"；黑方页面红方倒计时="0:08"
- 约 59242 ms 后对局结束：result={"winner":"black","reason":"timeout","settlement":{"rated":true,"applied":true,"pending":false,"entries":[{"userId":548,"username":"t_vwf4e20","before":1000,"after":1010,"delta":10},{"userId":547,"username":"t_936fsw6","before":1000,"after":990,"delta":-10}]}}；积分 红 1000→990，黑 1000→1010
- 红方结果框：["你输了\n你 60 秒内未走子，超时判负 · 对手 t_vwf4e20\n象棋积分\n1000\n→\n990\n（−10）\n回到大厅\n再来一局\n再来一局：双方留在房间，都点“准备”后重新随机开局"]；黑方结果框：["你赢了\n对手 60 秒内未走子，超时判负 · 对手 t_936fsw6\n象棋积分\n1000\n→\n1010\n（+10）\n回到大厅\n再来一局\n再来一局：双方留在房间，都点“准备”后重新随机开局"]
- 人机对局 9137：phase=playing mode=ai 我方=red turn=red；players=[["t_s10n00a",false,"red"],["电脑",true,"black"]]
- 大厅接口搜索该房间号：{"rooms":[],"page":1,"pageSize":12,"total":0}（人机对局不出现在列表中）
- 玩家走 5 步，每步后电脑自动应着（lastMove 为电脑的着法，aiPiece 为其到达后的棋子；ms 为玩家走子后到轮回红方的时间）：
```
{"mine":"h2→e2:200","ai":{"from":"h7","to":"e7"},"aiPiece":{"sq":"e7","side":"black","hidden":false,"type":"elephant"},"ms":871}
{"mine":"b0→c2:200","ai":{"from":"b7","to":"a7"},"aiPiece":{"sq":"a7","side":"black","hidden":false,"type":"pawn"},"ms":859}
{"mine":"a0→a1:200","ai":{"from":"e7","to":"c5"},"aiPiece":{"sq":"c5","side":"black","hidden":false,"type":"elephant"},"ms":830}
{"mine":"i0→i1:200","ai":{"from":"g6","to":"g5"},"aiPiece":{"sq":"g5","side":"black","hidden":false,"type":"pawn"},"ms":831}
{"mine":"g3→g4:200","ai":{"from":"c5","to":"a3"},"aiPiece":{"sq":"a3","side":"black","hidden":false,"type":"elephant"},"ms":832}
```
- 造数局面后玩家 b1→b9 将死电脑：result={"winner":"red","reason":"checkmate","settlement":{"rated":false,"applied":true,"pending":false,"entries":[{"userId":552,"username":"t_s10n00a","before":1000,"after":1000,"delta":0}]}}；积分 1000→1000
- 结果框：["你赢了\n你将死了对方 · 人机对战\n象棋积分\n1000\n→\n1000\n（±0）\n和电脑对战不计积分，积分保持不变。\n回到大厅\n再来一局"]
- 第 2 局造数（黑车 i8、h1 可一步将死），玩家走 a3→a4（200）后：电脑着法={"from":"i8","to":"i0"}，result={"winner":"black","reason":"checkmate","settlement":{"rated":false,"applied":true,"pending":false,"entries":[{"userId":552,"username":"t_s10n00a","before":1000,"after":1000,"delta":0}]}}；积分=1000
