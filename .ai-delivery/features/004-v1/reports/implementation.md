# 修复 IR-363 实现报告

## 进度

- 已完成：① 测试辅助与 IR-363 复现测试（修改前失败）；② 单元测试；③ `src/db/startup.ts`、`src/db/migrate.ts` 两处小改、`src/main.ts` 一行（AC1、AC2、AC5、AC6、AC7）；④ 子进程用例：一开始就可用（AC5）、迁移中途连接中断（FR-009）、总时限内一直不可达（AC3）、认证失败（非连接类错误）；⑤ AC4 集成测试 `test/integration/startup-migrate-error.test.ts`；⑥ 端到端用例 `e2e/startup.spec.ts`（本机对已启动的服务运行通过）；⑦ 准备测试环境退回（SMK-001～SMK-004 `ERR_MODULE_NOT_FOUND`）的修复，见“测试环境退回的处理”。
- 正在做：无。
- 剩余：无。
- 关键决定：② 与 ③ 合在一个提交里（单元测试引用的 `startup.ts` 不存在时 `npm run lint` 不通过）；开发者命令 `runtime/deployment.json` 在编码计划阶段已存在且与计划第 7 节一致，不改；冒烟失败判为用例运行方式的问题（非产品错），在端到端配置中自备依赖，冒烟清单命令不变。
- 下一步：无。

## 复现测试的两次运行（AC7）

命令：`npx vitest run test/integration/startup-db-retry.test.ts -t "复现 IR-363"`

### 修改前（src 与提交 6c6a90a 一致，2026-12-10 05:37 UTC）：失败，用时约 10.6 秒

```
× 复现 IR-363：启动时数据库不可达、若干秒后恢复，服务完成迁移并提供 /healthz 10188ms
AssertionError: 服务在数据库恢复前已退出（退出码 1）；最后几行日志：
{"ts":"2026-12-10T05:37:47.532Z","level":"fatal","msg":"数据库迁移失败","event":"migrate_failed","err":{"name":"Error","message":"connect ECONNREFUSED 127.0.0.1:39991",...}}
```

服务第一次连接被拒绝后即写 fatal“数据库迁移失败”并以退出码 1 退出，与 IR-363 的症状一致（原报告为连接超时，这里为连接被拒绝，同属连接类错误、同一代码路径 `src/main.ts:18-24`）。

### 修改后（2026-12-10 05:39 UTC）：通过，用时约 16.1 秒

```
 Test Files  1 passed (1)
      Tests  1 passed (1)
   Duration  16.11s
```

数据库前 10 秒不可达期间写出 4 条 `migrate_retry` warn（第 1～4 次重试），代理开放后完成迁移、写 `migrated` 与 `started`，`/healthz` 200 `{"status":"ok"}`，无 fatal，日志不含口令。

## 其余验证

- 迁移中途连接中断（R1）：把 `src/db/migrate.ts` 临时换回提交 6c6a90a 的版本运行该用例，服务写 fatal“未捕获的异常”（`Connection terminated unexpectedly`）并以退出码 1 退出，用例失败；恢复修改后通过。证明 `migrate.ts` 的 `error` 监听是必需的。
- 认证失败用例验证了计划中的假设 H1：dev 实例拒绝错误口令（`28P01`），服务立即写 fatal 退出，没有重试日志。
- AC4 用例（`startup-migrate-error.test.ts`）在旧代码上因 `migrateOnStartup` 不存在而无法运行；“SQL 出错不重试”本身是旧行为，该用例是防回归用例。
- 测试结束后 dev 实例中没有残留的 `it_` 模式，临时迁移目录已删除。

## 测试运行记录（2026-12-10，本会话）

| 命令 | 结果 | 用时 |
|---|---|---|
| `npm run lint` + `npm run build` | 通过 | 约 1 秒 |
| `npm run test:unit` | 114 个通过（其中新增 42 个） | 16.5 秒 |
| `npm run test:integration` | 11 个文件、78 个通过（其中新增 6 个，无跳过；SSLMODE=disable） | 3 分 2 秒（AC3 用例约 121 秒） |
| `npx playwright test -c e2e/playwright.config.ts e2e/startup.spec.ts`（对本机 `node dist/main.js`，`AIDH_SERVICE_DEONGAME_URL=http://localhost:18080`） | 2 个通过 | 0.6 秒 |

没有运行：既有的端到端用例（按约定由平台在测试环境中执行全量端到端与冒烟集）；没有在测试环境中验证。

## 测试环境退回的处理（SMK-001～SMK-004）

**判断：用例运行方式有误，不是产品错。** 四条冒烟命令都在加载 `e2e/playwright.config.ts` 时失败（`Cannot find package '@playwright/test'`），还没有访问服务。根因：平台在只有已提交文件、没有 `node_modules` 的全新检出上直接执行冒烟命令（`npx playwright test -c e2e/playwright.config.ts …`），不先安装依赖；`npx` 落到镜像里全局安装的 `playwright`，它解析不到本仓库的 `@playwright/test`。本次的 `functionalTests` 命令自带 `npm ci`，所以没有出这个问题。冒烟清单 `.ai-delivery/smoke/` 受保护，不能改，所以修改放在用例一侧。

**改了哪些用例文件：**
- `e2e/playwright.config.ts`：不再静态导入 `@playwright/test`，先调用 `ensureLocalPlaywright()`，再动态导入。配置内容不变。
- 新增 `e2e/support/bootstrap.ts`：本地缺少 `@playwright/test` 时先执行 `npm ci --no-audit --no-fund`（同一检出中同时执行的命令用目录锁 `.e2e-install.lock/` 串行化，只装一次），再用本地 Playwright CLI 以相同参数执行本条命令，并以它的退出码结束。依赖已装好时什么都不做。
- `.gitignore`：增加 `.e2e-install.lock/`。

**修改前后（本机，服务 `node dist/main.js` 在 18080，`AIDH_SERVICE_DEONGAME_URL=http://localhost:18080`，全新克隆、无 `node_modules`）：**
- 修改前：`npx playwright test -c e2e/playwright.config.ts e2e/leaderboard.spec.ts` 退出码 1，`Error: Cannot find package '@playwright/test' imported from …/e2e/playwright.config.ts`，与退回日志一致。
- 修改后：SMK-001 退出码 0，3 个通过，35 秒（含 `npm ci`）；SMK-002 退出码 0，1 个跳过；SMK-003 退出码 0，1 个通过、3 个跳过；SMK-004 退出码 0，3 个跳过。跳过的用例需要造数入口 `AIDH_SECRET_TEST_HOOKS_KEY`，本机没有设置；测试环境会注入它。另在新的无依赖检出上同时执行两条命令（leaderboard 与 startup），都通过，锁已清理。依赖已装好的常规路径（`npm ci && npx playwright test … e2e/startup.spec.ts`）2 个通过。

**本次重跑（2026-12-10）：** `npm run lint`、`npm run build` 通过；`npm run test:unit` 114 个通过（15.8 秒）；`npm run test:integration` 11 个文件、78 个通过（182 秒，SSLMODE=disable）。

## 实现中自定的事项

- 重试间隔：按尝试开始时刻排，1、2、4、8、15 秒，之后一直 15 秒，且不小于上一个实际间隔；最后一次尝试截到总时限处开始（规格 A-2，计划 2.2）。总时限 120 秒为人的回答（Q1）。
- 新增 warn 日志：`msg`“数据库暂时连不上，第 N 次重试将在 D 毫秒后进行”，`event=migrate_retry`，字段 `retry`、`delayMs`、`elapsedMs`、`reason{code?,message}`（规格 A-5）。`reason` 只取错误码与消息；`AggregateError` 消息为空时取其中第一个错误的码与消息。
- 连接类错误判定：Node 错误码 `ECONNREFUSED`、`ECONNRESET`、`ETIMEDOUT`、`EHOSTUNREACH`、`ENETUNREACH`、`EHOSTDOWN`、`ENETDOWN`、`EPIPE`、`ECONNABORTED`、`ENOTFOUND`、`EAI_AGAIN`；`pg` 的 “Connection terminated…”“timeout exceeded when trying to connect”“Client has encountered a connection error…” 消息；SQLSTATE `08` 类与 `57P01`/`57P02`/`57P03`（数据库正在启动/重启时拒绝连接，归入“连接被拒绝”，评审可以否决）。其余（含判定不了的）立即失败。
- `migrate.ts`：迁移期间吞掉所取连接的 `error` 事件、`ROLLBACK` 失败不掩盖原始错误（计划 2.5，不改变迁移内容与记录方式）。
- 测试做法：子进程测试用 `PGOPTIONS` 把迁移限定在临时模式，用本机 TCP 代理制造“暂时不可达”与“中途中断”。
- 不得不偏离原型之处：无（本次无界面）。

## 实现中自定的事项（测试环境退回的修复）

- 端到端配置在没有本地依赖时自动执行 `npm ci` 并改由本地 Playwright 执行（见上一节）。这只是测试基础设施的改动，不影响产品行为与业务规则。
- 冒烟用例更新：无。冒烟清单命令保持原样，并已能在全新检出上运行。
