# 积分结算条目的操作步骤（AC5～AC9、LF-005、LF-006）

账号全部经 `POST /api/auth/register` 自建（`t_vfy_` 前缀），积分经 `PUT /api/test/users/{u}/balances` 布置，测完经 `DELETE /api/test/users/{u}` 删除（`evidence/api/cleanup-log.txt`）。

1. 人机（AC5）：浏览器登录 → 大厅“和电脑下一局” → “认输”→“确认认输” → 结果框 → “回到大厅” → “积分排行榜”。对局前后各看一次“我的名次”条。
2. 联机（AC5、AC8、LF-006）：两个独立浏览器上下文（桌面 1440、手机 390）分别登录；房主经页面同源请求 `POST /api/rooms {game:xiangqi, mode:online}`，对手 `POST /api/rooms/{id}/join`；双方打开 `/xiangqi?room={id}` 点“准备”；房主点“认输 → 确认认输”；双方截图结果框与顶栏；回到大厅打开排行榜。0 分输家同样操作。
3. 接口复核（AC5、AC7）：同样流程经接口进行（ready `{ready:true}`、resign），读 `GET /api/rooms/{id}/state` 的 `room.game.result.settlement`、`/api/me`、`/api/leaderboard/xiangqi`；对局结束后重复认输；协议和棋（draw-offer / draw-response `{accept:true}`）；并发三次认输。
4. 数据库暂不可用（AC6、AC8、LF-005）：双方开局后 `POST /api/test/xiangqi/{roomId}/settlement-fault {outage:true}` → 页面认输 → 看结算中画面、顶栏、`/api/me`、第三名玩家的排行榜 → 约 12 秒后 `{outage:false}` → 等结果框自动变化 → 截图 → 第三名玩家点“刷新排行榜”。
5. 确认丢失（AC7）：开局后 `{ackLoss:N}`（N=1、3、5）→ 认输 → 等 `applied:true` → 核对 `attempts` 与双方积分；另做 `{outage:true}` 中途加 `{ackLoss:2}` 再 `{outage:false}`。
6. 结算中再来一局与离开（FR-019、FR-023，属 AC6）：`{outage:true}` → 认输 → 双方再次准备开第二局 → 认输 → 双方离开房间 → 读造数入口 `pending` → `{outage:false}` → 轮询到 `pending` 0 / 房间不存在 → 核对积分。
7. AC9：需要在结算中重启服务并读服务日志，独立核验没有这两个入口，未执行。
