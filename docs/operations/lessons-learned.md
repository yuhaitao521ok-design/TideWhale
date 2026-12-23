# 经验教训索引（踩过的坑）

> 每条都标注了**现象 → 根因 → 现在的做法**，并指向细节文档。
> 新加的功能上线前，先扫一眼第 5 节「上线前自检」。

## 1. 超管在后台显示成「普通用户」

- **现象**：`/admin` 用户列表里，环境变量白名单里的超管显示「普通用户」；改角色、封禁原因写入也一直失败
- **根因**：`platform_members` / `account_bans` 两张表只 `enable row level security`，**没有 grant 表级权限给 `service_role`**。PostgREST 返回 `42501 permission denied`，而 `admin-users.ts` 的读取层把非 2xx 静默变成 `[]`
- **现在的做法**：
  - 迁移 `20261128170000_grant_service_role.sql` 显式 `grant select/insert/update/delete ... to service_role` + `revoke ... from anon, authenticated`
  - 角色解析统一走 `effectiveRole(email, dbRole, allowlist)`（环境变量白名单优先，DB 读失败也不会把超管降级）
  - 读取失败必须 `console.warn`，不准静默吞错
- **细节**：README「运营后台」+ [supabase-field-notes.md](supabase-field-notes.md) 的迁移章节

## 2. `/api/health` 突然 503、登录全挂

- **现象**：`503 {"status":"degraded","auth":{"enabled":false},"database":{"reachable":false}}`
- **根因**：一次裸的 `npx wrangler deploy`（当时 `deploy:cf` 遇到 API 超时）把 **Dashboard 里的明文变量**清空；`wrangler secret` 不受影响，所以只有 `AUTH_ENABLED`/`SUPABASE_URL` 丢失
- **现在的做法**：非机密变量全部写进 `wrangler.jsonc` 的 `vars`，任何部署路径都会带上；`--keep-vars` 保留（多一层保险）
- **细节**：README「部署到 Cloudflare」的变量说明

## 3. 合并后线上没更新

- **现象**：几个 PR 合并后 `wrangler deployments list` 看不到新部署
- **根因**：① 早期几次构建**根本没触发**（GitHub 授权过期）；② 授权恢复后 **PR 预览构建**用 Cloudflare 默认的 `npx wrangler versions upload`，目标预览 Worker 名（`data-insider-<分支>`）与 `wrangler.jsonc` 的 `data-insider` 不一致 → 构建成功、最后 5 秒 deploying 失败
- **现在的做法**：生产分支（main）构建本身是正常的，会自动部署；**PR 上的红叉是装饰性的**，不阻塞合并。要看 PR 效果用常驻 staging Worker
- **细节**：README「Workers Builds 面板怎么填」

## 4. 仓库没有 CI，回归全靠人肉

- **现象**：改完只靠本地手动跑 typecheck / test
- **根因**：`.github/workflows/` 里只有备份任务
- **现在的做法**：`ci.yml` 在 PR 与 push main 时跑 `npm ci` + `typecheck` + `check:i18n` + `test`（约 30 秒），不部署、不需要密钥
- **细节**：README「CI（GitHub Actions）」

## 5. 上线前自检（合并前逐条过）

```powershell
npm run typecheck        # 类型
npm run check:i18n       # 新增文案是否补了简/繁/英
npm test                 # 单元测试
npm run build            # 改了 app/ 路由或 metadata 时必须
```

合并后：

```powershell
git fetch --prune && git pull --ff-only     # 同步
curl -s https://offlineinvest.com/api/health # status=ok
npx wrangler versions view <id> --name data-insider  # 7 secret + 7 var 都在
```

收尾清理见 [git-hygiene.md](git-hygiene.md)。

## 6. 价格提醒的邮件链路「写完没验证」

- **现象**：`alert_events` 长期为 0，Resend / 退订 token / `List-Unsubscribe` 全都没被真实触发过
- **根因**：功能上线时只验证了"评估逻辑"，没验证"发信与退订"
- **现在的做法**：造一条临时提醒端到端跑一遍（发信 → 收信 → 退订），跑完清理；步骤与清理 SQL 见 [workers/alerts/README.md](../../workers/alerts/README.md) 的「端到端验证」

## 7. 提醒 cron 频率与交易时段

- **现象**：24h 内 1,441 轮里有 513 轮（35.6%）`partial` —— 那些分钟提醒完全没被评估
- **根因**：每分钟都拉 Yahoo/Nasdaq，出口 IP 被限流
- **现在的做法**：cron 改 5 分钟 + `ALERT_MARKET_HOURS=regular`（只在美国交易时段拉报价，其余时段只写 `skipped` 心跳）。上游请求 1,950/天 → 约 78/天
- **待办**：**必须在一个真实交易日复核 partial 率**（周末/闭市时段全是 `skipped`，证明不了效果）
- **细节**：[cost-guardrails.md](cost-guardrails.md)

## 8. curl 拿到的是旧页面 / 404

- **现象**：`/sitemap.xml` 明明刚上线，`curl` 却返回 404 的 HTML
- **根因**：Cloudflare 边缘缓存（或刚部署完的旧版本仍在传播）
- **现在的做法**：验证时加 `-H 'cache-control: no-cache'` 和随机 query，例如
  `curl -s "https://offlineinvest.com/sitemap.xml?x=$RANDOM"`；同时确认 `content_type` 而不是只看状态码

## 9. 依赖审计里的"高危"要看清在哪条链路

- **现象**：`npm audit --omit=dev` 报 10 个（6 high / 4 moderate）
- **根因**：其中 8 个在**构建工具链**（`@opennextjs/cloudflare → glob`、`wrangler → miniflare → undici`），不在 Worker 运行时（线上跑 workerd）
- **现在的做法**：`@opennextjs/cloudflare 1.20.19` + `wrangler 4.169` 先把工具链的 8 个清掉（10 → 2）；随后把 `next` 从 15.5.29 升到 **16.4.6**（OpenNext 1.20.19 的 peer 已支持 `>=16.4.5`），最后剩的 `next → postcss` 也消失，**`npm audit --omit=dev` 归零**
- **大版本升级怎么验证**（可复用）：`npx tsc --noEmit` → `npm test` → `npm run build:cf` → `npm run deploy:staging` → 逐个页面 curl 状态码 + `/api/quotes` 真实取价 → 才合并到 main
- **细节**：README「依赖与安全」

## 10. 本地「通过」但 CI 挂：因为解析 tsc 输出时把错误吞掉了

- **现象**：本地 `npx tsc --noEmit` 看起来干净，推送后 CI 的 Typecheck 报
  `tests/dashboard-storage.test.ts(30,3): error TS2322: Type 'number' is not assignable to type 'string'`
- **根因**：为了少看噪音，把输出 `Out-File` 成 UTF-16 再用 `(Get-Content ...) -ne ''` 过滤，
  管道里只剩下 `True`，真正的 `error TS` 行被过滤掉/编码成乱码
- **现在的做法**：判错要用**退出码或精确模式**，不要靠"看起来没有输出"：
  ```powershell
  npx tsc --noEmit; $LASTEXITCODE                      # 0 = 通过
  npx tsc --noEmit 2>&1 | Select-String 'error TS'     # 只看错误行
  ```
  同理适用于 `npm test`（看 `ℹ fail 0`）和 `npm run build`（看 `Compiled successfully`）。
- **附带教训**：`PriceAlert.createdAt` 是 **ISO 字符串**、`triggeredPrice` 是必填字段——
  构造测试假数据时按接口定义来，别凭印象写数字时间戳。

## 11. 一个取不到报价的代码，会让整批报价 502，提醒静默停摆

- **现象**：`job_runs` 里 100% 的 `partial` 都写着
  `internal quotes 502 …?symbols=BTC-USD%2CSKHY`，两条提醒在那段时间完全没被评估
- **根因**：`BTC-USD` 是加密对，Nasdaq 接口不覆盖；Yahoo 一旦进入 60 秒冷却，
  `loadQuotes` 的**整批**请求就全灭 → 502，一个代码拖死所有代码
- **现在的做法**：
  1. 交给 Nasdaq 之前先用 `nasdaqCovers()` 过滤（加密 / 指数 / 期货不参与）
  2. 批量失败或不完整时，按**单个代码**走图表接口抢救（`lib/quotes-rescue.ts`）
  3. `/api/internal/quotes` 在部分失败时返回 200 + `errors`；alerts Worker 若仍遇到整批 5xx，拆成单代码重试，健康代码继续评估
- **怎么发现的**：把「复核 partial 率」固化成 `npm run stats:jobs`（带失败原因 Top3）后一眼看到。2026-12 生产仍出现 `BTC-USD,SKHY` 整批 502 → `evaluated: 0`，所以上面第 3 步是补上的隔离
- **细节**：[cost-guardrails.md](cost-guardrails.md) 的「2026-11-29 已定位的一个真实原因」

## 12. `/api/health` 偶发 503，Auth 探测超时被当成宕机

- **现象**：生产站反复收到 `[TideWhale] 健康检查失败：http_503`；payload 始终是 `auth.supabaseReachable: false`，同时 `database.reachable: true`、cron 也不 stale。几分钟后再打 `/api/health` 又是 200
- **根因**：主 Worker 从 Cloudflare PoP 跨区域访问东京 Supabase。`probeSupabaseAuth()` 只有 **2.5s、无重试**，超时后请求经常到不了 `/auth/v1/health`；alerts Worker 又在**第一轮失败就发信**
- **现在的做法**：
  1. Auth 探测改为与数据库相同的 **8s** 预算，失败再重试 1 次，并 `console.warn` 留下原因
  2. 健康巡检把每轮结果写入 `job_runs.health_check`，**连续 2 轮**失败才发 `health_alert`（冷却仍 60 分钟）
- **细节**：[api-contract.md](../architecture/api-contract.md) 的健康检查、[workers/alerts/README.md](../../workers/alerts/README.md) 的「健康巡检」

## 13. 本地引用越攒越多（见 git-hygiene）

- **现象**：`git branch -a` 里一堆已合并的 `origin/*`，`for-each-ref` 里还有 `refs/cline/*`、`refs/agents/*` 检查点
- **根因**：远端删分支后本地缓存不会自动消失；agent 工具会写本地检查点引用
- **现在的做法**：**每次任务收尾固定跑 5 条检查**（详见 [git-hygiene.md](git-hygiene.md)）
