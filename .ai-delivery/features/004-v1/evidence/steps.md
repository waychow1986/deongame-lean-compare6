# 复现步骤（第 9 步独立核验，2026-12-10，测试环境 cand-70422b953c13，候选提交 f5a19b2f）

驱动脚本为仓库外的临时 Playwright（1.65.1）脚本，用完已弃；地址取 `AIDH_SERVICE_DEONGAME_URL`，机密只从环境变量读取，不写入任何证据文件。

## A. 健康检查与迁移结果的公开可见部分（AC5）
1. `GET /healthz` 连续 3 次 → 记录状态码、Content-Type、响应体；另用 curl 取一次（见 `ac5/api-responses.json`）。
2. `POST /api/auth/login`，随机生成、不存在的用户名 → 期望 401 `INVALID_CREDENTIALS`（`users` 表已由迁移 001 建好；表不存在时会是 500 INTERNAL）。
3. `GET /api/<不存在>` → 期望 404 `NOT_FOUND`。
4. Chromium 1440×900 与 390×844 各打开 `/healthz`、`/`（跳转 `/login`），截图，记录 `scrollWidth` 与 `clientWidth`，并检查页面收到的每个响应体是否含数据库口令（只记布尔值）。
   - 截图：`ac5/healthz-desktop-1440.png`、`ac5/healthz-mobile-390.png`、`ac5/login-page-desktop-1440.png`、`ac5/login-page-mobile-390.png`

## B. 用户路径确认迁移建出的表可读写（AC5）
1. 1440 宽：打开 `/register`，填写随机 `t_` 开头用户名与随机口令，点“注册” → 期望进入 `/lobby`（写 `users`、`sessions`）。截图 `ac5/01-register-page.png`、`ac5/02-register-filled.png`、`ac5/03-after-register.png`。
2. 同一会话 `GET /api/leaderboard/xiangqi` → 期望 200，`me.username` 为本账号、积分 1000（排行榜读取迁移 001～003 建出的数据）。
3. 另开 390 宽的独立浏览器上下文，用同一账号在 `/login` 登录 → 期望进入 `/lobby`。截图 `ac5/04-login-new-context-390.png`。
4. 清理：`DELETE /api/test/users/{账号}`（头 `X-Test-Hooks-Key`，`Content-Type: application/json`）→ 204；再登录 → 401。见 `ac5/cleanup.txt`。
   - 说明：`ac5/register-login-flow.json` 末尾两步是第一次清理尝试，因漏带 `Content-Type` 得到 415（造数入口要求 JSON），所以那里“清理后再登录”仍为 200；实际清理以 `ac5/cleanup.txt` 为准（两个测试账号 t_v4kqs97e、t_v4nbbdz2 均 204 删除，再登录 401）。t_v4kqs97e 是第一次脚本在登录步骤超时中断时留下的账号。

## C. 不可在测试环境制造或观察的条件（AC1～AC4、AC6、AC7，以及 AC5 的日志部分）
- 测试环境只开放 HTTPS 服务地址；核验会话不能停启服务进程、不能让依赖 PostgreSQL 在服务启动时不可达、不能改迁移文件，也读不到服务的标准输出日志与进程退出码（提示给出的部署日志路径在本 Pod 中不存在：`find / -name "*candidate-deploy*"` 无结果）。见 `env-limits.txt`。
