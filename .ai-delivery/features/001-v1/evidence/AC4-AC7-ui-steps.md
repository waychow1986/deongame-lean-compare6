# AC4（界面）与 AC7 步骤

房间 8792，第 1 局红方 t_vblcn2gy，黑方 t_2zmeatql

- 黑方在红方回合点 i9 再点 i8：黑方页面文字含“还没轮到你走”=true
- 黑方接口抢走 → 409 NOT_YOUR_TURN 还没轮到你走
- 红方点 b0 暗子后可走提示：["走到 a2","走到 c2","走到 d1"]
- 红方再点 b1（非马步）后页面文字含“只能按马的走法走”=true；b0 仍为暗子=1
- 红方走 b0→c2 后，黑方页面 c2 = “c2 红车”；黑方页面 h0 = “h0 红暗子”；红方页面 c2 = “c2 红车”
- 黑方走 i9→i8 后红方页面 i8=“i8 黑车”，i9 有棋子=0；红方状态栏：轮到你走
- 将死：phase=ended，result={"winner":"red","reason":"checkmate","settlement":{"rated":true,"applied":true,"pending":false,"entries":[{"userId":91,"username":"t_vblcn2gy","before":1000,"after":1010,"delta":10},{"userId":90,"username":"t_2zmeatql","before":1000,"after":990,"delta":-10}]}}
- 红方结果框：你赢了 你将死了对方 · 对手 t_2zmeatql 象棋积分 1000 → 1010 （+10） 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局
- 黑方结果框：你输了 你被将死了 · 对手 t_vblcn2gy 象棋积分 1000 → 990 （−10） 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局
- 困毙：第 2 局红方 t_2zmeatql；红走 a8→b8 后 phase=ended，inCheck=null，result={"winner":"red","reason":"stalemate","settlement":{"rated":true,"applied":true,"pending":false,"entries":[{"userId":90,"username":"t_2zmeatql","before":990,"after":1000,"delta":10},{"userId":91,"username":"t_vblcn2gy","before":1010,"after":1000,"delta":-10}]}}；结算前积分={"t_2zmeatql":990,"t_vblcn2gy":1010}
- 困毙红方结果框：你赢了 对方无子可走（困毙） · 对手 t_vblcn2gy 象棋积分 990 → 1000 （+10） 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局
- 困毙黑方结果框：你输了 你无子可走（困毙） · 对手 t_2zmeatql 象棋积分 1010 → 1000 （−10） 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局
