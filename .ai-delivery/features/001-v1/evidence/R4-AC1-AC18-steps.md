# AC1 注册登录、AC18 注册格式与自动登录

- 访客打开 /lobby 后地址：https://cand-2b8ab8dc10d8.eastus2.cloudapp.azure.com/login
- 用户名 2 位：用户名="ab" 密码长度=6 确认一致 → 地址 /register，页面提示=[]
- 用户名 17 位：用户名="t_xxxxxxxxxxxxxxx" 密码长度=6 确认一致 → 地址 /register，页面提示=[]
- 用户名含非法字符：用户名="ab-c!" 密码长度=6 确认一致 → 地址 /register，页面提示=[]
- 密码 5 位：用户名="t_j8jjsvp5" 密码长度=5 确认一致 → 地址 /register，页面提示=[]
- 密码 33 位：用户名="t_j8jjsvp33" 密码长度=33 确认一致 → 地址 /register，页面提示=[]
- 两次密码不一致：用户名="t_j8jjsvmm" 密码长度=6 确认不一致 → 地址 /register，页面提示=[]
- 全部未填：用户名="" 密码长度=0 确认一致 → 地址 /register，页面提示=[]
- 上述被拒的用户名用对应密码登录（确认未创建账号）：[401,401,401]
- 用户名 16 位 + 密码 32 位：用户名="t_2xjpveoabcdefg" 密码长度=32 确认一致 → 地址 /register，页面提示=[]
- 约 3.5 秒后地址：/lobby；顶栏：DeonGame / 游戏大厅 ♜ 象棋积分1000 ♠ 德扑筹码0 T t_2xjpveoabcdefg ▾
- 用 16 位用户名与 32 位密码登录接口：200，/api/me={"id":553,"username":"t_2xjpveoabcdefg","xiangqiScore":1000,"pokerChips":0,"createdAt":"2026-12-01T11:54:23.949Z"}
- 用户名 3 位 + 密码 6 位：用户名="twm" 密码长度=6 确认一致 → 地址 /register，页面提示=[]
- 中文用户名：用户名="测试ei4" 密码长度=6 确认一致 → 地址 /register，页面提示=[]
- 重复用户名：用户名="测试ei4" 密码长度=6 确认一致 → 地址 /register，页面提示=[]
- AC1 新账号注册：用户名="t_j8jjsvu" 密码长度=9 确认一致 → 地址 /register，页面提示=[]
- 注册后进入大厅：地址 /lobby，“我的战绩”：我的战绩 象棋积分 1000 德扑账户筹码 0 象棋：联机赢 +10，输 −10，最低 
- 点“退出登录”后地址：/login?reason=logout
- 退出后打开 /lobby 地址：/login
- 错误密码登录：地址 /login，页面提示=["用户名或密码错误，请重新输入。"]，密码框为密码类型=true
- 错误密码接口：401 {"error":{"code":"INVALID_CREDENTIALS","message":"用户名或密码错误，请重新输入。"}}；随后 /api/me：401
- 错误密码后打开 /lobby 地址：/login
- 不存在的用户名登录接口：401
- 正确密码登录：地址 /lobby，顶栏：DeonGame / 游戏大厅 ♜ 象棋积分1000 ♠ 德扑筹码0 T t_j8jjsvu ▾
- 页面源码中是否出现密码明文：false

### 注册被拒时对应项旁的提示（逐项读取表单文字）

- 用户名 2 位（"ab"）：地址 /register，红色提示=["用户名需为 3～16 位中文、字母、数字或下划线"]
- 用户名 17 位（"t_xxxxxxxxxxxxxxx"）：地址 /register，红色提示=["用户名需为 3～16 位中文、字母、数字或下划线"]
- 非法字符（"ab-c!"）：地址 /register，红色提示=["用户名需为 3～16 位中文、字母、数字或下划线"]
- 密码 5 位（"t_ok23k"）：地址 /register，红色提示=["密码需为 6～32 位"]
- 密码 33 位（"t_okxyh"）：地址 /register，红色提示=["密码需为 6～32 位"]
- 两次密码不一致（"t_okrh0"）：地址 /register，红色提示=["两次输入的密码不一致"]
- 全部未填（""）：地址 /register，红色提示=["请输入用户名","请输入密码","请再输入一次密码"]
- 界面注册成功的边界账号 "twm" 用密码登录接口：200，/api/me={"id":554,"username":"twm","xiangqiScore":1000,"pokerChips":0,"createdAt":"2026-12-01T11:54:29.883Z"}
- 界面注册成功的边界账号 "测试ei4" 用密码登录接口：200，/api/me={"id":555,"username":"测试ei4","xiangqiScore":1000,"pokerChips":0,"createdAt":"2026-12-01T11:54:31.917Z"}
