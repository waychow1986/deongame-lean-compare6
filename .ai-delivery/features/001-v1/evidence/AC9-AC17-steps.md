# AC17 认输/求和/离开 与 AC9 积分边界

- A 点“认输”后的确认框：确认认输？ 认输按输棋结算：象棋积分 1000 → 990（−10）。 继续下 确认认输
- 认输后：A 结果框：你输了 你认输了 · 对手 t_crwvzzcn 象棋积分 1000 → 990 （−10） 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局；B 结果框：你赢了 对手认输 · 对手 t_1pfct0ue 象棋积分 1000 → 1010 （+10） 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局；接口积分 A=990 B=1010
- B 收到求和：页面含“同意”按钮=1，含“拒绝”按钮=1
- B 拒绝后：phase=playing，lastDrawDeclinedBy=red，A 页面含“拒绝”提示=true
- 拒绝后对局继续，红方走子 → 200
- B 同意后：result={"winner":null,"reason":"draw_agreed","settlement":{"rated":true,"applied":true,"pending":false,"entries":[{"userId":106,"username":"t_qq0yoqnp","before":1000,"after":1000,"delta":0},{"userId":105,"username":"t_9c2q5x3n","before":1000,"after":1000,"delta":0}]}}；A 结果框：和棋 双方同意和棋 · 对手 t_qq0yoqnp 象棋积分 1000 → 1000 （±0） 和棋双方积分不变。 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局；积分 A=1000 B=1000
- 对局中点“离开”的确认框：离开房间？ 对局进行中离开房间按认输处理：象棋积分 1000 → 990（−10）。 留下 确认离开
- A 离开后：A 地址=/lobby；B 看到 result=undefined；B 结果框：无；积分 A=990 B=1010
- AC9：A 积分设为 0（造数入口），开局前 A=0 B=1000
- 0 分的 A 认输后：settlement={"rated":true,"applied":true,"pending":false,"entries":[{"userId":110,"username":"t_hx09b4co","before":1000,"after":1010,"delta":10},{"userId":109,"username":"t_jz76s5pz","before":0,"after":0,"delta":0}]}；A=0 B=1010；A 结果框：你输了 你认输了 · 对手 t_hx09b4co 象棋积分 0 → 0 （±0） 积分最低为 0，已为 0 时输棋不再扣分。 回到大厅 再来一局 再来一局：双方留在房间，都点“准备”后重新随机开局
- A 顶栏积分=0
- 5 分的 A 认输后：settlement={"rated":true,"applied":true,"pending":false,"entries":[{"userId":112,"username":"t_mkx0sp9y","before":1000,"after":1010,"delta":10},{"userId":111,"username":"t_jrkh5c41","before":5,"after":0,"delta":-5}]}；A=0 B=1010
- 赢家 B 打开大厅后地址=/lobby；顶栏积分=1010
- B 个人信息：象棋积分1010 ♠ 德扑筹码0 T t_mkx0sp9y ▾ T t_mkx0sp9y 注册于 2026-12-01 象棋积分 1010 德扑账户筹码 0 积分只在联机象棋中变化；德扑筹码只记德扑累计盈亏，可以为负，两者互不影响。 
