# 第 2 轮 积分结算条目的操作步骤（AC5～AC9、LF-005、LF-006）

候选提交 8c88d267；账号全部经 `POST /api/auth/register` 自建（`t_vfy2_` 前缀），积分经 `PUT /api/test/users/{u}/balances` 布置，测完经 `DELETE /api/test/users/{u}` 删除（`api/cleanup-log.txt`）。一个账号只保留一个会话，浏览器登录后的接口读数一律在该页面内同源请求取得。

1. 人机（AC5，`ui/ui4-log.txt`）：t_vfy2_ga（8805）浏览器登录 → 打开排行榜记下名次 → “房间列表”→“和电脑下一局” → “认输”→“确认认输” → 截图结果框 → “回到大厅” → “积分排行榜”→“定位到我”。
2. 联机（AC5、AC8、LF-006，`ui/ui4-log.txt`）：ga（桌面 1440）与 t_vfy2_gb（8795，手机 390）两个独立浏览器上下文登录；房主在页面内同源请求 `POST /api/rooms {game:xiangqi, mode:online}`，对手 `POST /api/rooms/{id}/join`；双方打开 `/xiangqi?room={id}` 点“准备”；ga 点“认输 → 确认认输”；双方截图结果框与顶栏；双方回到大厅打开排行榜。
3. 0 分输家（LF-006、AC5，`ui/ui6-log.txt`）：t_vfy2_zw（1000，桌面）与 t_vfy2_zl（0，手机）同上开局，zl 认输。
4. 接口复核（AC5、AC7，`api/g1-settlement-log.txt`）：同样流程经接口进行：5 分输家、0 分输家、对局结束后重复认输、协议和棋（draw-offer / draw-response `{accept:true}`）、同一局三个认输请求并发、人机认输。
5. 数据库暂不可用（AC6、AC8、LF-005，`ui/ui5-log.txt`）：t_vfy2_fa（8965，桌面）与 t_vfy2_fb（8955，手机）开局 → `POST /api/test/xiangqi/{roomId}/settlement-fault {outage:true}` → fa 页面认输 → 截图双方结算中画面，读顶栏、`/api/me`、排行榜 `me` → 第三名玩家 t_vfy2_top 打开排行榜 → 约 12 秒后 `{outage:false}` → 等双方结果框自动变化并计时 → 截图 → 第三名玩家先看未刷新的榜，再点“刷新排行榜”→ 3 秒后再读积分确认不再变化。
6. 确认丢失（AC7，`api/g2-fault-log.txt`）：开局后 `{ackLoss:N}`（N=1、3、5）→ 认输 → 等 `applied:true` → 核对 `attempts` 与双方积分；另做 `{outage:true}` 中途加 `{ackLoss:2}` 再 `{outage:false}`。
7. 结算中再来一局与离开（FR-019、FR-023，属 AC6，`api/g2-fault-log.txt` [rematch2]/[leave2]）：`{outage:true}` → B 认输 → 双方再次准备开第二局 → B 再认输 → 双方离开房间 → 读造数入口 `pending` → `{outage:false}` → 轮询到房间不存在 → 核对积分（预期 A 3020、B 2980）。
8. AC9：需要在结算中重启服务并读服务日志，独立核验没有这两个入口，未执行。
