# AC8 人机对局

- 创建人机对局 7837：phase=playing，mySide=red，turn=red
- 玩家走 a3→a4；电脑约 989 ms 后应着：{"no":2,"side":"black","from":"b7","to":"b0","text":"黑：炮2进7（暗子·炮位，翻开为【卒】），吃【炮】","revealed":"pawn","captured":"cannon"}，turn=red
- 随机走子自动对弈：玩家共走 32 步，总着数 66，电脑走 33 步；phase=ended，result={"winner":"red","reason":"perpetual_check","settlement":{"rated":false,"applied":true,"pending":false,"entries":[{"userId":92,"username":"t_cxgso8yp","before":1000,"after":1000,"delta":0}]}}
- 玩家将死电脑：result={"winner":"red","reason":"checkmate","settlement":{"rated":false,"applied":true,"pending":false,"entries":[{"userId":92,"username":"t_cxgso8yp","before":1000,"after":1000,"delta":0}]}}；结果框：你赢了 你将死了对方 · 人机对战 象棋积分 1000 → 1000 （±0） 和电脑对战不计积分，积分保持不变。 回到大厅 再来一局
- 电脑一步杀局面（轮到电脑）：电脑走 {"no":1,"side":"black","from":"b8","to":"b0","text":"黑：车2进8","revealed":null,"captured":null}；result={"winner":"black","reason":"checkmate","settlement":{"rated":false,"applied":true,"pending":false,"entries":[{"userId":92,"username":"t_cxgso8yp","before":1000,"after":1000,"delta":0}]}}
- 玩家结果框：你输了 你被将死了 · 人机对战 象棋积分 1000 → 1000 （±0） 和电脑对战不计积分，积分保持不变。 回到大厅 再来一局；顶栏积分=1000
- 人机若干局后 /api/me 积分=1000（开局前 1000）
