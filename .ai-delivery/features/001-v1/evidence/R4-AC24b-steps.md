# AC24（续）牌局中移除电脑玩家打完本手才离座、房主移交、最后一名真人离桌牌桌关闭

- 牌桌 4362：O=t_q3vnp8b 坐 1 号位，电脑 1 坐 2 号位、电脑 2 坐 3 号位。第 1 手进行中（preflop），轮到 O，电脑 1 未弃牌
- O 点电脑 1 的“×”，确认框："移除电脑玩家\n牌局进行中。电脑 1 会把这一手打完，本手结束后离座。\n取消\n移除"
- 确认后（本手未结束 result=false）：座位 2 = {"u":"电脑 1","removing":true,"inHand":true}；底部提示 "电脑 1 将在本手结束后离座"
- 本手中每次行动后电脑 1 的状态：[{"seq":1,"phase":"preflop","bot1":"sb","removing":true},{"seq":2,"phase":"preflop","bot1":"fold","removing":true},{"seq":3,"phase":"preflop","bot1":"fold","removing":true},{"seq":4,"phase":"flop","bot1":"fold","removing":true},{"seq":5,"phase":"flop","bot1":"fold","removing":true},{"seq":6,"phase":"turn","bot1":"fold","removing":true},{"seq":7,"phase":"turn","bot1":"fold","removing":true},{"seq":8,"phase":"river","bot1":"fold","removing":true},{"seq":9,"phase":"river","bot1":"fold","removing":true}]
- 本手结束（result 出现）时座位 2：null；本手记录末尾：["t_q3vnp8b 跟注 42","主池 129：t_q3vnp8b（葫芦）","电脑 1 离座"]
- 结算后 1.5 秒：座位 2=null，counts={"seated":2,"bots":1,"humanMembers":1}
- 只剩房主与电脑时 O 点“离桌”，确认框：["离开牌桌？\n已结束的每一手盈亏都已计入账户筹码。本手进行中离桌视为弃牌，本手已下注的筹码不退回。\n你是桌上最后一名真人玩家。离开后牌桌关闭，桌上的 1 名电脑玩家一并移出，大厅不再显示这张牌桌。\n离桌后账户筹码\n67\n留下\n离桌回大厅"]
- 确认后 O 地址=https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/lobby?game=poker；牌桌状态接口 404 {"error":{"code":"ROOM_NOT_FOUND","message":"房间不存在或已关闭"}}；大厅接口搜索房间号 4362 结果={"rooms":[],"page":1,"pageSize":12,"total":0}
- 大厅页面含房间号 4362=false
- 牌桌 8576（AC24 用例的满员牌桌）：counts={"seated":9,"bots":6,"humanMembers":3}，房主=t_9jyzsw8
- 房主 O 离桌（200）后：座位上的房主=t_v5bc018，H 的 me.isOwner=true，T 的 me.isOwner=false；电脑数=6
- 大厅接口中这张牌桌：{"rooms":[{"id":"8576","game":"poker","name":"AC24牌桌2r2","owner":{"username":"t_v5bc018","xiangqiScore":null},"players":8,"bots":6,"capacity":9,"status":"open","joinable":true,"createdAt":1796124632816}],"page":1,"pageSize":12,"total":1}
- 新房主 t_v5bc018 页面“移除 电脑”按钮数=6
- 另一名真人离开后，新房主点“离桌”，确认框：["离开牌桌？\n已结束的每一手盈亏都已计入账户筹码。本手进行中离桌视为弃牌，本手已下注的筹码不退回。\n你是桌上最后一名真人玩家。离开后牌桌关闭，桌上的 6 名电脑玩家一并移出，大厅不再显示这张牌桌。\n离桌后账户筹码\n4,005\n留下\n离桌回大厅"]
- 确认后地址=https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/lobby?game=poker；状态接口 404；大厅搜索 {"rooms":[],"page":1,"pageSize":12,"total":0}
