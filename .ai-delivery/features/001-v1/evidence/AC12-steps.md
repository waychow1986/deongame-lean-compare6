# AC12 牌桌人数

- 1 人在座：status=waiting，hand=null，nextHandAt=null，页面含“等待其他玩家入座”=true
- 再等 6 秒后仍 1 人：status=waiting，hand=null
- 第 2 人入座后 nextHandAt-serverNow=4998 ms
- 第 2 人入座到第一手开始约 5100 ms
- 9 人入座后座位：t_82it1yqm,t_63cwsxf3,t_qiwoccqb,t_mk9s83be,t_lnlqldtv,t_mzprxnxg,t_mhylc60g,t_qnftzzbo,t_0kac7jgs
- 第 10 人大厅卡片：AC12满桌1xc 已满 房间号 4581 · 房主 t_82it1yqm 9/9 人数已满；按钮数=0
- 第 10 人直接打开牌桌地址并点入座后页面文字含“牌桌已满”=true，地址=/poker?room=4581
- 第 10 人接口 join → 409 ROOM_FULL 牌桌已满
- 座位中没有电脑玩家：所有在座者均为测试账号 = true
