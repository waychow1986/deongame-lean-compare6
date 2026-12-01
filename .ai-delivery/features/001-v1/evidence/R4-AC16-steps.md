# AC16 每手盈亏只记一次（含“提交成功但确认丢失”的重试）

- 牌桌 9255：P=t_28ebxof 1 号位，Q=t_8tn6z5f 2 号位，两人账户筹码初始均为 0
- [normal] 结算未确认时 P 页面结算框：["本手结算 第 1 手\n结果\n输 5\n本手盈亏\n−5\n账户筹码\n0 → −5\n账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 1000）。\n每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。\n桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。\n离桌\n继续下一手"]
- [normal] 第 1 手：结算过程观察到的 (pending, attempts)=[{"pending":true,"attempts":1},{"pending":false,"attempts":1}]；最终 settlementAttempts=1；P delta=-5（before 0 → after -5，applied=true），Q delta=5（0 → 5）；/api/me：P 0 → -5，Q 0 → 5；P 变化=本手盈亏：true，Q：true
- [normal] 确认后 P 结算框：["本手结算 第 1 手\n结果\n输 5\n本手盈亏\n−5\n账户筹码\n0 → −5\n账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 1000）。\n每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。\n桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。\n离桌\n继续下一手"]
- [ackloss1] 注入 settlement-fault ackLoss=1：200 {"ok":true,"ackLoss":1}
- [ackloss1] 结算未确认时 P 页面结算框：["本手结算 第 2 手\n结果\n输 10\n本手盈亏\n−10\n账户筹码\n−5 → 结算中…（自动重试中）\n账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 1000）。\n每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。\n桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。\n离桌\n继续下一手"]
- [ackloss1] 第 2 手：结算过程观察到的 (pending, attempts)=[{"pending":true,"attempts":1},{"pending":false,"attempts":2}]；最终 settlementAttempts=2；P delta=-10（before -5 → after -15，applied=true），Q delta=10（5 → 15）；/api/me：P -5 → -15，Q 5 → 15；P 变化=本手盈亏：true，Q：true
- [ackloss1] 确认后 P 结算框：["本手结算 第 2 手\n结果\n输 10\n本手盈亏\n−10\n账户筹码\n−5 → −15\n账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 1000）。\n每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。\n桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。\n离桌\n继续下一手"]
- [ackloss5] 注入 settlement-fault ackLoss=5：200 {"ok":true,"ackLoss":5}
- [ackloss5] 第 3 手结束时 pending=true，attempts=1，本手 deltas=[{"userId":496,"username":"t_28ebxof","before":-15,"after":-20,"delta":-5,"applied":false},{"userId":497,"username":"t_8tn6z5f","before":15,"after":20,"delta":5,"applied":false}]；Q 随即离开房间（200，防止开下一手），P 页面结算框：["本手结算 第 3 手\n结果\n输 5\n本手盈亏\n−5\n账户筹码\n−15 → 结算中…（自动重试中）\n账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 1000）。\n每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。\n桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。\n离桌\n继续下一手"]
- [ackloss5] 之后 16 秒内每 0.7 秒取样（P、Q 的 /api/me 与结算状态）：
```
{"t":4,"pending":true,"attempts":2,"P":-20,"Q":20}
{"t":712,"pending":true,"attempts":3,"P":-20,"Q":20}
{"t":1422,"pending":true,"attempts":4,"P":-20,"Q":20}
{"t":2132,"pending":true,"attempts":4,"P":-20,"Q":20}
{"t":2841,"pending":true,"attempts":5,"P":-20,"Q":20}
{"t":3550,"pending":true,"attempts":5,"P":-20,"Q":20}
{"t":4259,"pending":true,"attempts":5,"P":-20,"Q":20}
{"t":4968,"pending":true,"attempts":5,"P":-20,"Q":20}
{"t":5677,"pending":true,"attempts":5,"P":-20,"Q":20}
{"t":6387,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":7096,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":7806,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":8515,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":9225,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":9934,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":10645,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":11354,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":12063,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":12772,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":13482,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":14191,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":14900,"pending":false,"attempts":6,"P":-20,"Q":20}
{"t":15609,"pending":false,"attempts":6,"P":-20,"Q":20}
```
- [ackloss5] 结果：P -15 → -20（本手 -5，相符=true），Q 15 → 20（本手 5，相符=true）；账户在取样期间是否出现过其他数值：P=-20，Q=20
- [ackloss5] 确认后 P 结算框：["本手结算 第 3 手\n结果\n输 5\n本手盈亏\n−5\n账户筹码\n−15 → −20\n账户筹码为负也可以继续玩，再输会继续往下扣。象棋积分不受影响（仍为 1000）。\n每一手的盈亏只计入账户筹码一次；网络或服务异常时会自动重试，但不会重复计入。\n桌上筹码输光（为 0）时，下一手开始前自动再带入 1,000，不用离桌。\n离桌\n继续下一手"]；P 顶栏：DeonGame / 德州扑克 ♜ 象棋积分1000 ♠ 德扑筹码−20 T t_28ebxof ▾
- P 回到大厅：顶栏/我的战绩文字片段：德扑筹码−20｜德扑账户筹码 −20；/api/me=-20
- Q 回到大厅：顶栏/我的战绩文字片段：德扑筹码20｜德扑账户筹码 20；/api/me=20
