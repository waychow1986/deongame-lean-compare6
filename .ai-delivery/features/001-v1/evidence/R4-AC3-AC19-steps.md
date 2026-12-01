# AC3 随机打乱（多局翻开同一位置）与 AC19 准备开局、红黑随机、再来一局

- A=t_uecm6if 开房间 2721，只有房主时页面含“等待对手加入”=true
- 只有 A 点“准备”，等 4 秒：phase=ready，players.ready=[["t_uecm6if",true],["t_z5ejnxu",false]]，game=null
- B 也点“准备”后：phase=playing，turn=red，moveNo=0，红方=t_uecm6if
- 第 1 局结束后 A 结果框：["你赢了\n对手认输 · 对手 t_z5ejnxu\n象棋积分\n1000\n→\n1010\n（+10）\n回到大厅\n再来一局\n再来一局：双方留在房间，都点“准备”后重新随机开局"]
- 连开 6 局，每局红方先走（开局 turn=red），翻开红方 b0、黑方 b9、红方 h0 三个马位暗子得到的真实种类：
```
{"game":1,"red":"t_uecm6if","turnAfter3Moves":"black","redB0":"cannon","blackB9":"chariot","redH0":"elephant","moves":[200,200,200]}
{"game":2,"red":"t_z5ejnxu","turnAfter3Moves":"black","redB0":"pawn","blackB9":"pawn","redH0":"chariot","moves":[200,200,200]}
{"game":3,"red":"t_z5ejnxu","turnAfter3Moves":"black","redB0":"horse","blackB9":"elephant","redH0":"chariot","moves":[200,200,200]}
{"game":4,"red":"t_z5ejnxu","turnAfter3Moves":"black","redB0":"pawn","blackB9":"horse","redH0":"horse","moves":[200,200,200]}
{"game":5,"red":"t_z5ejnxu","turnAfter3Moves":"black","redB0":"pawn","blackB9":"pawn","redH0":"advisor","moves":[200,200,200]}
{"game":6,"red":"t_z5ejnxu","turnAfter3Moves":"black","redB0":"advisor","blackB9":"advisor","redH0":"pawn","moves":[200,200,200]}
```
- 6 局中三个位置的种类组合有 6 种（不全相同=true）；执红者出现过 t_uecm6if、t_z5ejnxu（红黑随机：true）
- 人机对局 6185：创建后 phase=playing，mySide=red，turn=red
- 人机认输后结果框：["你输了\n你认输了 · 人机对战\n象棋积分\n1000\n→\n1000\n（±0）\n和电脑对战不计积分，积分保持不变。\n回到大厅\n再来一局"]
- 点“再来一局”后：phase=playing，gameNo=2，mySide=red，turn=red，moveNo=0
