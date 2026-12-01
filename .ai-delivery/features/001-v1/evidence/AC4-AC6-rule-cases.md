# AC4～AC6 走子规则用例（接口，造数入口 position 指定局面）

房间 8292；红方 t_vr4w54t4，黑方 t_nau4nstt。每个用例先用 position 设定局面（红帅 e0、黑将 f9 加列出的棋子），再按顺序以对应玩家身份调用走子接口。

| 用例 | 走子 | 预期 | 实际 | 判定 |
|---|---|---|---|---|
| AC4-1 | 马位暗子(真实为车)：红 b0→b1 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在马位上，只能按马的走法走” | 符合 |
| AC4-1 | 马位暗子(真实为车)：红 b0→b5 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在马位上，只能按马的走法走” | 符合 |
| AC4-1 | 马位暗子(真实为车)：红 b0→c2 | 预期 accept | accept；落点={"sq":"c2","side":"red","hidden":false,"type":"chariot"} | 符合 |
| AC4-1b | 翻开后：红方视角 c2={"sq":"c2","side":"red","hidden":false,"type":"chariot"}，黑方视角 c2={"sq":"c2","side":"red","hidden":false,"type":"chariot"}，h0={"sq":"h0","side":"red","hidden":true}，着法记录={"no":1,"side":"red","from":"b0","to":"c2","text":"红：马八进七（暗子·马位，翻开为【车】）","revealed":"chariot","captured":null} | 预期 c2 双方可见为车，h0 仍盖 | | 符合 |
| AC4-2 | 车位暗子(真实为马)：红 a0→b2 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在车位上，只能按车的走法走” | 符合 |
| AC4-2 | 车位暗子(真实为马)：红 a0→a2 | 预期 accept | accept；落点={"sq":"a2","side":"red","hidden":false,"type":"horse"} | 符合 |
| AC4-3 | 车位暗子不能越子：红 a0→a5 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在车位上，只能按车的走法走” | 符合 |
| AC4-4 | 象位暗子(真实为兵)：红 c0→c1 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在象位上，只能按象的走法走” | 符合 |
| AC4-4 | 象位暗子(真实为兵)：红 c0→e2 | 预期 accept | accept；落点={"sq":"e2","side":"red","hidden":false,"type":"pawn"} | 符合 |
| AC4-5 | 象位暗子塞象眼：红 c0→e2 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在象位上，只能按象的走法走” | 符合 |
| AC4-6 | 士位暗子(真实为炮)：红 d0→d1 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在士位上，只能按士的走法走” | 符合 |
| AC4-6 | 士位暗子(真实为炮)：红 d0→e1 | 预期 accept | accept；落点={"sq":"e1","side":"red","hidden":false,"type":"cannon"} | 符合 |
| AC4-7 | 炮位暗子(真实为士)吃子需隔一子：红 b2→b7 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在炮位上，只能按炮的走法走” | 符合 |
| AC4-7 | 炮位暗子(真实为士)吃子需隔一子：红 b2→b9 | 预期 accept | accept；落点={"sq":"b9","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC4-7b | 暗子第一步吃子后：b9={"sq":"b9","side":"red","hidden":false,"type":"advisor"}，被吃区={"red":[],"black":["horse"]}（FR-025 被吃暗子翻开） | 预期 b9 为红士，黑方被吃区含 horse | | 符合 |
| AC4-8 | 兵位暗子(真实为象)：红 a3→b3 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在兵位上，只能按兵的走法走” | 符合 |
| AC4-8 | 兵位暗子(真实为象)：红 a3→a5 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在兵位上，只能按兵的走法走” | 符合 |
| AC4-8 | 兵位暗子(真实为象)：红 a3→a2 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在兵位上，只能按兵的走法走” | 符合 |
| AC4-8 | 兵位暗子(真实为象)：红 a3→a4 | 预期 accept | accept；落点={"sq":"a4","side":"red","hidden":false,"type":"elephant"} | 符合 |
| AC4-9 | 马位暗子蹩马腿：红 b0→c2 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在马位上，只能按马的走法走” | 符合 |
| AC4-9 | 马位暗子蹩马腿：红 b0→a2 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在马位上，只能按马的走法走” | 符合 |
| AC4-9 | 马位暗子蹩马腿：红 b0→d1 | 预期 accept | accept；落点={"sq":"d1","side":"red","hidden":false,"type":"chariot"} | 符合 |
| AC4-10 | 黑方马位暗子(真实为炮)：黑 h9→h8 | 预期 reject | reject HIDDEN_PATTERN“这枚暗子在马位上，只能按马的走法走” | 符合 |
| AC4-10 | 黑方马位暗子(真实为炮)：黑 h9→g7 | 预期 accept | accept；落点={"sq":"g7","side":"black","hidden":false,"type":"cannon"} | 符合 |
| AC5-1 | 自然翻开后按真实种类：马位暗子翻开为车：红 b0→c2 | 预期 accept | accept；落点={"sq":"c2","side":"red","hidden":false,"type":"chariot"} | 符合 |
| AC5-1 | 自然翻开后按真实种类：马位暗子翻开为车：黑 i9→i8 | 预期 accept | accept；落点={"sq":"i8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC5-1 | 自然翻开后按真实种类：马位暗子翻开为车：红 c2→d4 | 预期 reject | reject PIECE_PATTERN“车只能直走” | 符合 |
| AC5-1 | 自然翻开后按真实种类：马位暗子翻开为车：红 c2→c7 | 预期 accept | accept；落点={"sq":"c7","side":"red","hidden":false,"type":"chariot"} | 符合 |
| AC5-2 | 明马：红 e4→e5 | 预期 reject | reject PIECE_PATTERN“马只能走日字” | 符合 |
| AC5-2 | 明马：红 e4→f6 | 预期 accept | accept；落点={"sq":"f6","side":"red","hidden":false,"type":"horse"} | 符合 |
| AC5-3 | 明马蹩腿：红 e4→f6 | 预期 reject | reject PIECE_PATTERN“马不能这样走（蹩马腿）” | 符合 |
| AC5-4 | 明炮：红 b2→c3 | 预期 reject | reject PIECE_PATTERN“炮只能直走” | 符合 |
| AC5-4 | 明炮：红 b2→b7 | 预期 accept | accept；落点={"sq":"b7","side":"red","hidden":false,"type":"cannon"} | 符合 |
| AC5-5 | 明兵未过河：红 c4→d4 | 预期 reject | reject PIECE_PATTERN“兵没过河只能向前走” | 符合 |
| AC5-5 | 明兵未过河：红 c4→c3 | 预期 reject | reject PIECE_PATTERN“兵没过河只能向前走” | 符合 |
| AC5-5 | 明兵未过河：红 c4→c5 | 预期 accept | accept；落点={"sq":"c5","side":"red","hidden":false,"type":"pawn"} | 符合 |
| AC5-6 | 明兵已过河：红 c5→c4 | 预期 reject | reject PIECE_PATTERN“兵不能后退” | 符合 |
| AC5-6 | 明兵已过河：红 c5→d5 | 预期 accept | accept；落点={"sq":"d5","side":"red","hidden":false,"type":"pawn"} | 符合 |
| AC5-7 | 明车不越子：红 a0→a6 | 预期 reject | reject PIECE_PATTERN“车不能越过其他棋子” | 符合 |
| AC5-7 | 明车不越子：红 a0→b1 | 预期 reject | reject PIECE_PATTERN“车只能直走” | 符合 |
| AC5-7 | 明车不越子：红 a0→a3 | 预期 accept | accept；落点={"sq":"a3","side":"red","hidden":false,"type":"chariot"} | 符合 |
| AC5-8 | 明象塞眼：红 c4→e6 | 预期 reject | reject PIECE_PATTERN“象不能这样走（塞象眼）” | 符合 |
| AC5-8 | 明象塞眼：红 c4→c5 | 预期 reject | reject PIECE_PATTERN“象只能走田字” | 符合 |
| AC5-9 | 明子吃自己的子：红 a0→a3 | 预期 reject | reject OWN_PIECE“不能吃自己的棋子” | 符合 |
| AC5-10 | 走后自己被将 | 造数失败 400 {"error":{"code":"BAD_REQUEST","message":"棋子不正确"}} | | |
| AC5-11 | 将帅照面：红 e3→e4 | 预期 accept | accept；落点={"sq":"e4","side":"red","hidden":false,"type":"pawn"} | 符合 |
| AC6-1 | 本方阵地明象过河：红 c4→e6 | 预期 accept | accept；落点={"sq":"e6","side":"red","hidden":false,"type":"elephant"} | 符合 |
| AC6-2 | 明士出九宫：红 f2→g3 | 预期 accept | accept；落点={"sq":"g3","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC6-2 | 明士出九宫：黑 i9→i8 | 预期 accept | accept；落点={"sq":"i8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-2 | 明士出九宫：红 g3→h4 | 预期 accept | accept；落点={"sq":"h4","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC6-2 | 明士出九宫：黑 i8→i9 | 预期 accept | accept；落点={"sq":"i9","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-2 | 明士出九宫：红 h4→g5 | 预期 accept | accept；落点={"sq":"g5","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC6-3 | 车位暗子(真实为象)走过河翻开后在对方阵地继续走：红 a0→a7 | 预期 accept | accept；落点={"sq":"a7","side":"red","hidden":false,"type":"elephant"} | 符合 |
| AC6-3 | 车位暗子(真实为象)走过河翻开后在对方阵地继续走：黑 i9→i8 | 预期 accept | accept；落点={"sq":"i8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-3 | 车位暗子(真实为象)走过河翻开后在对方阵地继续走：红 a7→c9 | 预期 accept | accept；落点={"sq":"c9","side":"red","hidden":false,"type":"elephant"} | 符合 |
| AC6-3 | 车位暗子(真实为象)走过河翻开后在对方阵地继续走：黑 i8→i9 | 预期 accept | accept；落点={"sq":"i9","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-3 | 车位暗子(真实为象)走过河翻开后在对方阵地继续走：红 c9→e7 | 预期 accept | accept；落点={"sq":"e7","side":"red","hidden":false,"type":"elephant"} | 符合 |
| AC6-3 | 车位暗子(真实为象)走过河翻开后在对方阵地继续走：黑 i9→i8 | 预期 accept | accept；落点={"sq":"i8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-3 | 车位暗子(真实为象)走过河翻开后在对方阵地继续走：红 e7→c5 | 预期 accept | accept；落点={"sq":"c5","side":"red","hidden":false,"type":"elephant"} | 符合 |
| AC6-4 | 车位暗子(真实为士)走过河翻开后在对方阵地继续走：红 a0→a7 | 预期 accept | accept；落点={"sq":"a7","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC6-4 | 车位暗子(真实为士)走过河翻开后在对方阵地继续走：黑 i9→i8 | 预期 accept | accept；落点={"sq":"i8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-4 | 车位暗子(真实为士)走过河翻开后在对方阵地继续走：红 a7→b8 | 预期 accept | accept；落点={"sq":"b8","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC6-4 | 车位暗子(真实为士)走过河翻开后在对方阵地继续走：黑 i8→i9 | 预期 accept | accept；落点={"sq":"i9","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-4 | 车位暗子(真实为士)走过河翻开后在对方阵地继续走：红 b8→c7 | 预期 accept | accept；落点={"sq":"c7","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC6-5 | 兵位暗子(真实为士)翻开后斜走出九宫过河：红 a3→a4 | 预期 accept | accept；落点={"sq":"a4","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC6-5 | 兵位暗子(真实为士)翻开后斜走出九宫过河：黑 i9→i8 | 预期 accept | accept；落点={"sq":"i8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-5 | 兵位暗子(真实为士)翻开后斜走出九宫过河：红 a4→b5 | 预期 accept | accept；落点={"sq":"b5","side":"red","hidden":false,"type":"advisor"} | 符合 |
| AC6-6 | 黑方明象过河、黑士出九宫：黑 c5→e3 | 预期 accept | accept；落点={"sq":"e3","side":"black","hidden":false,"type":"elephant"} | 符合 |
| AC6-6 | 黑方明象过河、黑士出九宫：红 a0→a1 | 预期 accept | accept；落点={"sq":"a1","side":"red","hidden":false,"type":"chariot"} | 符合 |
| AC6-6 | 黑方明象过河、黑士出九宫：黑 d7→c6 | 预期 accept | accept；落点={"sq":"c6","side":"black","hidden":false,"type":"advisor"} | 符合 |
| AC6-7 | 将帅仍只在九宫：红 e0→e1 | 预期 accept | accept；落点={"sq":"e1","side":"red","hidden":false,"type":"king"} | 符合 |
| AC6-7 | 将帅仍只在九宫：黑 a9→a8 | 预期 accept | accept；落点={"sq":"a8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-7 | 将帅仍只在九宫：红 e1→e2 | 预期 accept | accept；落点={"sq":"e2","side":"red","hidden":false,"type":"king"} | 符合 |
| AC6-7 | 将帅仍只在九宫：黑 a8→a9 | 预期 accept | accept；落点={"sq":"a9","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-7 | 将帅仍只在九宫：红 e2→e3 | 预期 reject | reject PIECE_PATTERN“将帅不能走出九宫” | 符合 |
| AC6-7 | 将帅仍只在九宫：红 e2→f2 | 预期 accept | reject SELF_CHECK“这样走后自己的将帅会被将，不能走” | **不符** |
| AC6-7 | 将帅仍只在九宫：黑 a9→a8 | 预期 accept | reject NOT_YOUR_TURN“还没轮到你走” | **不符** |
| AC6-7 | 将帅仍只在九宫：红 f2→g2 | 预期 reject | reject NO_PIECE“起点没有棋子” | 符合 |
| AC6-8 | 士斜走以外仍被拒：红 f2→f3 | 预期 reject | reject PIECE_PATTERN“士只能斜走一步” | 符合 |
| AC6-8 | 士斜走以外仍被拒：红 f2→h4 | 预期 reject | reject PIECE_PATTERN“士只能斜走一步” | 符合 |
| AC6-9 | 象过河后仍受塞眼：红 c4→e6 | 预期 reject | reject PIECE_PATTERN“象不能这样走（塞象眼）” | 符合 |

## 补充（房间 5822，更正第一批中 AC5-10、AC5-11、AC6-7 的造数错误：第一批 AC5-10 局面重复放了黑将导致造数被拒；AC5-11、AC6-7 第一批局面中黑将在 f9，红帅走到 f2 与之照面被拒是正确行为，属测试设计错误，以下重测）

| 用例 | 走子 | 预期 | 实际 | 判定 |
|---|---|---|---|---|
| AC5-10 | 走后自己被将（红车被牵制）：红 e1→d1 | 预期 reject | reject SELF_CHECK“这样走后自己的将帅会被将，不能走” | 符合 |
| AC5-10 | 走后自己被将（红车被牵制）：红 e1→e5 | 预期 accept | accept；落点={"sq":"e5","side":"red","hidden":false,"type":"chariot"} | 符合 |
| AC5-11 | 将帅照面（唯一隔子离开）：红 e3→e4 | 预期 accept | accept；落点={"sq":"e4","side":"red","hidden":false,"type":"pawn"} | 符合 |
| AC5-11 | 将帅照面（唯一隔子离开）：黑 a9→a8 | 预期 accept | accept；落点={"sq":"a8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC5-11 | 将帅照面（唯一隔子离开）：红 e4→d4 | 预期 reject | reject PIECE_PATTERN“兵没过河只能向前走” | 符合 |
| AC6-7 | 将帅仍只在九宫：红 e0→e1 | 预期 accept | accept；落点={"sq":"e1","side":"red","hidden":false,"type":"king"} | 符合 |
| AC6-7 | 将帅仍只在九宫：黑 a9→a8 | 预期 accept | accept；落点={"sq":"a8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-7 | 将帅仍只在九宫：红 e1→e2 | 预期 accept | accept；落点={"sq":"e2","side":"red","hidden":false,"type":"king"} | 符合 |
| AC6-7 | 将帅仍只在九宫：黑 a8→a9 | 预期 accept | accept；落点={"sq":"a9","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-7 | 将帅仍只在九宫：红 e2→e3 | 预期 reject | reject PIECE_PATTERN“将帅不能走出九宫” | 符合 |
| AC6-7 | 将帅仍只在九宫：红 e2→f2 | 预期 accept | accept；落点={"sq":"f2","side":"red","hidden":false,"type":"king"} | 符合 |
| AC6-7 | 将帅仍只在九宫：黑 a9→a8 | 预期 accept | accept；落点={"sq":"a8","side":"black","hidden":false,"type":"chariot"} | 符合 |
| AC6-7 | 将帅仍只在九宫：红 f2→g2 | 预期 reject | reject PIECE_PATTERN“将帅不能走出九宫” | 符合 |
| AC6-7 | 将帅仍只在九宫：红 f2→f1 | 预期 accept | accept；落点={"sq":"f1","side":"red","hidden":false,"type":"king"} | 符合 |
| AC6-7 | 将帅仍只在九宫：黑 d9→c9 | 预期 reject | reject PIECE_PATTERN“将帅不能走出九宫” | 符合 |
| AC5-12 | 将军提示：红 a1→a9 | 预期 accept | accept；落点={"sq":"a9","side":"red","hidden":false,"type":"chariot"} | 符合 |
| AC5-12b | 红车 a9 将军后黑方快照 inCheck=black | 预期 black | | 符合 |
