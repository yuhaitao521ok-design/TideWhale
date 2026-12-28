# 部署（Cloudflare Workers）

> 从 [README.md](../../README.md) 迁出（2026-11-29），避免 README 过长；文档索引见 [docs/README.md](../README.md)。
> 相关：[git-hygiene.md](git-hygiene.md)（收尾检查）、[cost-guardrails.md](cost-guardrails.md)（配额与花费）、
> [lessons-learned.md](lessons-learned.md)（踩过的坑）。

# 部署（Cloudflare Workers）

## Cloudflare Workers（OpenNext）

本项目使用 **`@opennextjs/cloudflare`（OpenNext 适配器）** 部署为 Worker + Static Assets，不是 Cloudflare Pages / `next-on-pages`，**不需要**把 API 路由改成 Edge Runtime。

仓库中已包含：

- `wrangler.jsonc`：Worker 入口 `.open-next/worker.js`、`nodejs_compat`、静态资源 `ASSETS` 绑定
- `open-next.config.ts`：OpenNext 构建配置（当前无 ISR，默认配置即可）
- `public/_headers`：`/_next/static/*` 与 `/fonts/*` 长缓存，以及 `/*` 安全响应头（HSTS / nosniff / frame deny / Referrer-Policy / Permissions-Policy / CSP Report-Only）。`_headers` 只作用于静态资源；`/login` 这类 SSR 页面由 `next.config.ts` 带上同一组头。预览构建仍由 `scripts/cf-preview-assets.mjs` 移除 `_headers`，避免 wrangler preview 10021。
- `package.json` 脚本：`build:cf` / `preview:cf` / `deploy:cf` / `deploy:ci` / `upload:cf`

### Workers Builds 面板怎么填

| 字段 | 填写 |
| --- | --- |
| Build command | `npm run build:cf`（必须是这个，否则 deploy 阶段必挂） |
| Deploy command | `npx wrangler deploy --keep-vars`（保持默认即可，生产用） |
| Preview command | 留空（Cloudflare 会用默认的 `npx wrangler versions upload`） |
| Root directory | `/` |
| Build watch paths | include `*`，exclude `node_modules/**, .git/` |

> ⚠️ Build command 必须是 `npm run build:cf`（`npm run build` 只产 `.next`）。OpenNext 产物缺失、预览 `_headers` 报错、`previews` 块缺失等排查见 [常见问题（FAQ）](../faq.md)。
>
> **PR 构建的红叉是装饰性的（2026-11-29 实测）**：非生产分支由 Cloudflare 用**默认预览命令** `npx wrangler versions upload` 部署到「预览 Worker」（`data-insider-<分支>`），而 `wrangler.jsonc` 的 `name` 固定是 `data-insider`，于是构建成功后最后 5 秒报
> `X [ERROR] The name in your wrangler.jsonc file (data-insider) must match the name of your Worker.`
> ——这个失败**不影响生产分支（main）的构建与自动部署**，也不阻塞合并。PR 想看效果请用常驻 staging Worker（`npm run deploy:staging`）。
> 若哪天确实要启用预览构建，可在 Previews 里把预览命令配成 `npm run deploy:ci`（`scripts/cf-deploy.mjs`：预览分支默认跳过并退出 0，设 `CF_PREVIEW_DEPLOY=1` 才会带探测到的 Worker 名上传版本）。
>
> **运行时变量分两类，别混淆**：
> - **非机密**（`AUTH_ENABLED` / `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` / `LLM_*`）已写进 `wrangler.jsonc` 的 `vars` → 任何部署路径（Workers Builds / `deploy:cf` / 裸 `wrangler deploy`）都会带上，不会再因为漏 `--keep-vars` 而丢；
> - **机密**（`SUPABASE_SECRET_KEY` / `INTERNAL_API_TOKEN` / `UNSUBSCRIBE_SECRET` / `RESEND_API_KEY` / `ALERT_EMAIL_FROM` / `TURNSTILE_*`）是 `wrangler secret`，**任何 deploy 都不会删除**。
>
> `--keep-vars` 保护的是「曾经只存在于 Dashboard 的明文变量」：2026-11-28 有一次裸 `wrangler deploy` 就是这么把 `AUTH_ENABLED` / `SUPABASE_URL` 清空、让 `/api/health` 变 503 的。现在这些值进了配置，即使命令里漏掉 `--keep-vars` 也不会再出事；保留它只是多一层保险。

### Cloudflare 环境变量

在 Worker 的 **Settings → Variables and Secrets** 添加（仅运行时需要，构建阶段不需要）：

| 变量 | 类型 | 说明 |
| --- | --- | --- |
| `LLM_API_KEY` | Secret | 可选，通用大模型 Key（对所有 provider 生效） |
| `LLM_PROVIDER` | Text | 可选，AI 解读 provider：`perplexity`（默认）/ `deepseek` / `openrouter`（线上在用）/ `custom` |
| `LLM_MODEL` | Text | 可选，AI 解读模型，默认 `sonar` |
| `LLM_FALLBACK_MODELS` | Text | 可选，仅 `openrouter`：备用模型，逗号分隔，也是用户可选的模型。不要加 NVIDIA 的 `:free` 模型：其试用条款禁止生产使用 |
| `LLM_BASE_URL` | Text | 可选，OpenAI 兼容地址；`custom` 必填 |
| `PERPLEXITY_API_KEY` | Secret | 可选，Perplexity 专用 Key |
| `DEEPSEEK_API_KEY` | Secret | 可选，DeepSeek 专用 Key |
| `OPENROUTER_API_KEY` | Secret | 可选，OpenRouter 专用 Key；不要改用 `LLM_API_KEY`，否则报价兜底会把它发给 DeepSeek |
| `CUSTOM_LLM_API_KEY` | Secret | 可选，自定义 OpenAI 兼容服务 Key |
| `QUOTE_LLM_PROVIDER` | Text | 可选，报价兜底 provider，默认 `deepseek` |
| `QUOTE_LLM_MODEL` | Text | 可选，报价兜底模型，默认 `deepseek-flash` |
| `QUOTE_LLM_BASE_URL` | Text | 可选，报价兜底地址 |
| `NEWS_TRANSLATE_PROVIDER` | Text | 可选，新闻翻译渠道：`google`（默认）/ `mymemory` / `llm` / `off` |
| `AUTH_ENABLED` | Text | 可选，`1` 打开登录 / 注册 / 云同步；`0` 或未设置时保持匿名模式 |
| `SUPABASE_URL` | Text | 开启登录时必填，`https://<ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Text | 开启登录时必填，`sb_publishable_...` |
| `SUPABASE_SECRET_KEY` | Secret | 可选，`sb_secret_...`，仅服务端（jobs / admin）使用 |
| `INTERNAL_API_TOKEN` | Secret | 可选，jobs Worker 调 `/api/internal/*` 的共享密钥；不配置时内部接口 404 |
| `UNSUBSCRIBE_SECRET` | Secret | 可选，邮件退订链接签名；不配置时 `/api/unsubscribe` 返回 501 |

> 这些是**运行时**变量：配好后访问 `/api/config`，`auth` 字段应为 `true`；如果是 `false`，先确认 `AUTH_ENABLED=1` 与三个 `SUPABASE_*` 都加在 Worker 的 **Variables and Secrets**（而不是仅 Build variables），详见 [supabase-field-notes.md](../operations/supabase-field-notes.md)。

### 本地与命令行

```bash
cp .dev.vars.example .dev.vars   # 填入 PERPLEXITY_API_KEY（可留空）
npm run preview:cf               # 构建并在本地 Workers 运行时预览
npm run deploy:cf                # 构建并直接部署（需 wrangler login 或 CLOUDFLARE_API_TOKEN）
```

> ⚠️ **运行时变量分两类**：
> 1. **非机密**（`AUTH_ENABLED` / `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` / `LLM_*`）已写进 `wrangler.jsonc` 的 `vars`，**任何部署方式都会带上**，不需要 `--keep-vars`；
> 2. **机密**（`SUPABASE_SECRET_KEY` / `INTERNAL_API_TOKEN` / `UNSUBSCRIBE_SECRET` / `RESEND_API_KEY` / `ALERT_EMAIL_FROM` / `TURNSTILE_*`）用 `wrangler secret put` 管理，部署不会丢。
>
> 历史教训：这些明文变量原先只存在于 Dashboard，一次裸的 `npx wrangler deploy` 就把它们清空了，`/api/health` 立刻变成 `503 {"auth":{"enabled":false},"database":{"reachable":false}}`。现在写进配置就不会再发生；用 `npx wrangler versions view <id> --name data-insider` 可核对 Bindings。

### 注意事项

- 建议使用 **Workers Paid** 计划：免费套餐单请求 10ms CPU，`MAX` 周期解析较大的 JSON 时可能超限；付费为 30s。
- `lib/cache.ts` 是 per-isolate 内存缓存，Workers 上实例更多，命中率低于单实例 Node；如需跨实例缓存，可按 OpenNext 文档接 R2 incremental cache。
- 云厂商出口 IP 可能被 Yahoo / Nasdaq 限流。部署后先访问 `/api/quotes?symbols=AAPL` 验证；若两个源都被封，建议在 `lib/market.ts` 再接入一个带 Key 的数据源（Finnhub / Twelve Data / Polygon）作为第三层兜底。
- Workers 免费计划子请求上限 50/请求，本项目正常情况 ≤ 12 个。
- `AUTH_ENABLED=0` 时页面与 API 行为与匿名版完全一致（`/api/me/*` 返回 404 `auth_disabled`）；打开登录后 Worker 会多出 Supabase 的若干子请求（登录态校验 + 自选读写），仍在免费额度内。

## 部署后确认新版本真的生效

- Workers Builds 的 check run 变 `completed / success` 后，边缘还有 30–60 秒传播与缓存，别立刻下结论。
- 用一个**只有新版本才有的探针**判断，并加随机 query 绕缓存：

  ```powershell
  Invoke-WebRequest -UseBasicParsing "https://offlineinvest.com/api/fear-greed?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())"
  ```

  本次探针是响应头 `X-Data-Source: cnn`；首页 SSR HTML 只能证明组件存在，不能证明版本（数据区是客户端加载的）。

- 构建命令必须是 `npm run build:cf`；`npm run build` 只产 `.next`，随后的 `wrangler deploy` 会报 `Could not find compiled Open Next config`。

## 质量闸门（GitHub Actions CI）

`.github/workflows/ci.yml`：PR 与 push `main` 时跑**三道闸门**，不部署、不需要任何密钥（测试用 fetch stub），通常 30 秒内完成。

```yaml
npm ci → npm run typecheck → npm run check:i18n → npm test
```

- 与 Cloudflare Workers Builds **互相独立**：CI 负责"代码对不对"，Workers Builds 负责"打包上线"
- 任何一项红都不要合并；本地也可以用同样三条命令先自测
- 2026-11 加的：之前仓库完全没有 CI，回归只能靠人肉跑

## 依赖与安全

```powershell
npm audit --omit=dev        # 看运行时与构建链的已知漏洞
```

- 2026-11-29 处理完：`next` 升到 **16.4.6**、`@opennextjs/cloudflare` 升到 1.20.19、`wrangler` 升到 4.169 —— `npm audit --omit=dev` 从 **10 个降到 0**
- 判断严重性时先看**链路位置**：Worker 运行时是 workerd，`wrangler → miniflare → undici` 这类只影响构建机，不等于线上可被利用
- Next 16 的验证方式：`build:cf` → staging 部署 → 逐个页面 200 + `/api/quotes` 真实取价，再合并（详见 [lessons-learned.md](lessons-learned.md) 第 9 条）

## 收尾检查清单（每次任务必做）

完整命令与解释见 [docs/operations/git-hygiene.md](../operations/git-hygiene.md)，一句话版：

```powershell
git status -sb                 # 期望 ## main...origin/main
git branch -a                  # 期望只有 main + origin/main
git stash list                 # 期望空
git for-each-ref --format='%(refname)' | Where-Object { $_ -notmatch '^refs/(heads|remotes|tags)' }   # 期望空（有 refs/agents/*、refs/cline/* 就是检查点残留）
git ls-remote --heads origin   # 期望只有 refs/heads/main
```

不符合就跑：`git fetch --prune origin` → 删本地已合并分支 → `git update-ref -d <检查点引用>` → `git gc --quiet`。

> 这一轮踩过的所有坑（表权限 403、变量被清空导致 503、PR 构建红叉、邮件链路没验证、缓存导致误判等）整理在
> [docs/operations/lessons-learned.md](../operations/lessons-learned.md)，新功能上线前建议扫一遍第 5 节「上线前自检」。

## 生产域名

- 主站：`https://offlineinvest.com`（Cloudflare Workers Custom Domain，绑定到 `data-insider`）
- 旧的 `https://data-insider.yuhaitao521ok.workers.dev` 会 **307 临时重定向**到主域（保留路径与查询串），这样老书签、老分享链接、老邀请链接都会自动落到新域名
  - 用 307 而不是 301/308：浏览器不会永久缓存，将来想换回或换别的域名不会有人被卡在旧跳转上
  - 只有 `GET / HEAD` 会跳；`/api/*`、`/_next/*`、PR 预览域名、staging Worker 都不跳
  - 规则在 `lib/legacy-redirect.ts`，可用 `wrangler secret put CANONICAL_HOST` / `LEGACY_HOSTS`（逗号分隔）覆盖默认值，无需改代码
- 分享 / 邀请 / 邮件链接都用**请求 origin** 生成，换域名无需改代码；**注意**：cookie 与 localStorage 按域名隔离，新域名下需要重新登录

## 健康检查与告警

`GET https://offlineinvest.com/api/health`（公开、无密钥、`no-store`）：

| 字段 | 含义 |
| --- | --- |
| `status` | `ok` / `degraded`；**degraded 时 HTTP 返回 503**，任何 uptime 服务都能按状态码告警 |
| `auth.supabaseReachable` | Supabase auth 是否可达（Free 项目被暂停时这里最先变 `false`） |
| `database.reachable` / `latencyMs` | 真实查一次 Postgres（读最新 `job_runs` 行），不是只看 auth 端点 |
| `cron.lastRunAgeMinutes` / `stale` | 提醒 Worker 最近一次心跳距今多久；超过 30 分钟算 `stale` |

**已内置告警（推荐，无需额外账号）**：alerts Worker 每 10 分钟通过 service binding 打一次 `/api/health`。单轮失败只写入 `job_runs.health_check`，**连续 2 轮**（约 20 分钟）仍不健康才给 `ADMIN_ALERT_EMAIL` 发邮件（冷却 60 分钟），避免跨区域 Auth 探测抖动造成误报。它每 5 分钟跑一轮，比任何外部 cron 都及时，也不受 GitHub 定时任务延迟影响。另外，当行情源**连续 6 轮**（约 30 分钟）全部失败时会单独发一封「价格提醒暂停评估」告警（冷却 120 分钟），避免静默漏报。

可选的第二层：`docs/operations/uptime-workflow.yml` 是一个 GitHub Actions 模板（每 15 分钟打一次，失败会让 workflow 失败 → GitHub 邮件）。放在 `docs/` 而不是 `.github/workflows/`，因为推送 workflow 文件需要 token 具备 `workflow` scope；启用方式见文件顶部注释。

> 想要分钟级 / 多渠道告警（短信 / Slack / 微信），把 UptimeRobot / BetterStack / Cronitor 指向同一个 URL 即可：按 HTTP 200/503 判断，或用 keyword 监控 `"status":"ok"`。

> 想要分钟级或多渠道告警（短信 / Slack / 微信），把 UptimeRobot / BetterStack / Cronitor 指向同一个 URL 即可：按 HTTP 200/503 判断，或用 keyword 监控 `"status":"ok"`。GitHub 的 cron 是"尽力而为"，高峰期可能延迟十几分钟，但对"项目被暂停"这类事故足够。

## 运营后台（`/admin`）与平台角色

**平台角色**（与「工作区角色」是两套东西，存在 `platform_members` 表，RLS 只允许 service role 访问）：

| 角色 | 能看到后台 | 能改权限 |
| --- | --- | --- |
| `super_admin` 超级管理员 | ✅ | ✅（可委派管理员 / VIP） |
| `admin` 管理员 | ✅（只读，界面显示「只读模式」） | ❌ |
| `vip1` / `vip2` / `vip3` | ❌ | ❌ |
| 普通用户（无记录） | ❌ | ❌ |

- 超级管理员默认 `yuhaitao521ok@gmail.com`，可用 `SUPER_ADMIN_EMAILS="a@x.com,b@y.com"` 覆盖（**环境白名单优先于数据库**，防止把自己锁在外面）
- 管理员 / 超级管理员登录后，右上角账号菜单里会出现 **后台管理**，点进去就是控制台
- 环境变量里的超管（`SUPER_ADMIN_EMAILS`，默认 `yuhaitao521ok@gmail.com`）**在用户列表里始终显示「超级管理员」**，即使 `platform_members` 表里没有对应行或读取出错——这条规则和登录态判定共用 `effectiveRole()`
- 超级管理员在后台「用户管理」里对任意用户改角色或封禁；**不能授权超级管理员、不能修改自己、不能动已有的超管**（含只在环境变量里的超管）
- 每次改角色 / 封禁 / 解封都写 `audit_logs`（`platform.role_changed` / `platform.account_banned` / `platform.account_unbanned`）

后台内容：

- **服务状态**：认证服务 / 数据库（含延迟）/ 定时任务（上次运行距今）
- **配置开关**：登录、Supabase、service role、Turnstile、邮件 —— **只显示开关，不显示任何密钥**
- **数据总览**：用户、工作区、成员、待接受邀请、活跃提醒、24h 触发、分享链接、有效分享、24h Cron 次数、失败次数（带百分比）
- **用户管理**：全量用户列表 + **按邮箱 / 昵称模糊搜索** + 分页；每行可直接改角色（普通 / 管理员 / VIP1-3）或封禁 / 解封
  - 封禁走 **Supabase Auth admin API**（`ban_duration`），刷新令牌立即失效；`account_bans` 记录原因与操作人
  - 管理员只能看列表，没有下拉与按钮（服务端同样拦截）
- **最近记录**：审计日志、分享链接（浏览数 / 状态）、Cron 任务、注册用户
- **后台外观**：头部右侧「外观」按钮展开面板，**三个色槽各自独立**
  - **页面**：页面底色（最底层整页背景）—— 16 个内置色（浅色 8 + 深色 8）
  - **卡片**：框里面的颜色（卡片 / 弹层 / 弱化块）—— 16 个内置色
  - **按钮**：按钮色（主按钮、链接、聚焦环）—— 16 个高饱和色
  - 每行末尾还有取色器，可以挑**任意** hex；另有 **10 套预设方案**（午夜蓝 / 森林 / 赛博 / 落日 / 奶油 / 樱花 / 海盐 / 紫罗兰 / 沙漠 / 极简）和 **随机配色**（按同类 / 互补 / 三分关系生成，自动调剂对比度）
  - **作用域：共用 / 亮色 / 暗色** —— 「共用」一套两处都用；给亮色或暗色单独设一套后，右上角 ☀/☾ 切明暗时配色会自动跟着换（没单独设的那一侧仍沿用「共用」）。作用域按钮上的小圆点表示这一格已经存了自己的配色
  - 实现：`lib/admin-appearance.ts` 的 `buildAdminThemeVars()` 把三个色槽算成 `--background` / `--card` / `--popover` / `--muted` / `--border` / `--border-strong` / `--overlay` / `--hover` / `--accent*` / `--foreground` / `--muted-foreground`，**内联在后台根节点**上，主站不受影响
  - 文字色按 WCAG 相对亮度自动选择（≥ 4.4:1），页面与卡片明暗相反时会把页面底往卡片方向微调，避免出现读不清的组合
  - 底色另有一层 `fixed inset-0 -z-10` 铺满视口，否则只有内层容器变色、页面边缘仍是默认底
  - **跟着账号走**：登录状态下配色会同步到 `user_settings.data.appearance`（走 `GET/PATCH /api/me/settings` 的 `appearance` 分区，与图表设置同一套 RPC / 版本冲突处理），换设备登录直接带上；面板底部会显示「已同步到账号」或「仅保存在本机」。未登录 / `AUTH_ENABLED=0` / 迁移未应用（501）时**静默降级为仅本机**，不弹错
  - 本地缓存 `data-insider:admin-appearance:v2` = `{ updatedAt, set: { shared, light, dark } }`；老键 `data-insider:admin-palette:v1`（只有一套配色）会被自动迁移成 `shared`，并在下一次写入时删掉，避免「跟随站点」被旧配色复活。本地/云端按 `updatedAt` 取新的，相同时间戳不写回
  - 亮暗开关复用全站 `data-insider:theme`，与主站共用同一个偏好

鉴权在服务端完成：未登录 → 提示登录；无控制台权限 → 提示无权限（**不加载任何数据**）；`/api/admin/overview` 与 `/api/admin/roles` 各自校验（401 / 403）。页面 `noindex`。

## Staging（常驻预览站）

合并到 `main` 后想直接看效果、又不想动生产，可以部署一个**常驻 staging Worker**（URL 固定，不随分支删除而消失）：

- URL：`https://data-insider-staging.yuhaitao521ok.workers.dev`
- 配置：`wrangler.staging.jsonc`（复用同一份 `.open-next` 产物，独立 Worker 名）
- 手动部署：`npm run deploy:staging`（脚本会先移走 `.env.local` 并清 `.next` / `.open-next`，避免把本地密钥打进产物）
- **自动更新（推荐）**：Cloudflare Dashboard → Workers & Pages → Create → **Import a repository** → 选同一个仓库，然后填：
  - Build command：`npm run build:cf`
  - Deploy command：`npx wrangler deploy --config wrangler.staging.jsonc --keep-vars`
  - Production branch：`main`

之后每次合并进 `main`，staging 都会自动重建，URL 永远不变；生产 Worker 不受影响。

> ⚠️ **不要用本地 `npm run build:cf` 的产物部署 staging / 生产**：
> OpenNext 会在构建时把 `.env.local` 写进 `.open-next/cloudflare/next-env.mjs` 并随 Worker 上传，
> 等于把生产 Supabase secret key 打进了产物。`npm run deploy:staging` 已内置隔离；
> 生产请始终用 Workers Builds（CI 里没有 `.env.local`）。

> 注意：
> - Staging 默认**不配变量**（`AUTH_ENABLED` 未设置 = 0），所以登录 / 云同步不可用，适合看行情与 UI；
> - 想测登录请**单独建一个 Supabase 项目**，不要让 staging 连生产库（避免测试数据污染）；
> - staging 的 Secret 在它自己的 Worker 里配（`npx wrangler secret put <NAME> --config wrangler.staging.jsonc`），和生产互不影响。

## 定时提醒 Worker（Phase 2）

`workers/alerts/` 是独立于主站的小 Worker：Cloudflare Cron **每 5 分钟**在**美股交易时段**评估云端价格提醒（关页也能触发），批量拉报价 → 写 `alert_events` → 记 `job_runs` 心跳；非交易时段只写一条 `skipped` 心跳，不碰上游。成本与配额说明见 [docs/operations/cost-guardrails.md](../operations/cost-guardrails.md)，细节见 [workers/alerts/README.md](../../workers/alerts/README.md)。

```bash
# 主 Worker 先加 Secret：INTERNAL_API_TOKEN=<随机串>（Settings → Variables and Secrets）
npm run deploy:alerts   # wrangler deploy --config workers/alerts/wrangler.jsonc
npm run dev:alerts      # 本地 Cron 调试（--test-scheduled）
```

- 该 Worker 需要几个 Secret：`SUPABASE_URL`、`SUPABASE_SECRET_KEY`、`INTERNAL_API_TOKEN`、`UNSUBSCRIBE_SECRET`（`npx wrangler secret put <NAME> --config workers/alerts/wrangler.jsonc`），其中 `INTERNAL_API_TOKEN` / `UNSUBSCRIBE_SECRET` 必须与主 Worker 完全一致。
- 邮件（可选）：再加 `RESEND_API_KEY` 与 `ALERT_EMAIL_FROM`（Resend 验证过的域名）；不配则只把触发结果写进 `job_runs`，不发信。
- Web Push 尚未接入；邮件底部带 `/unsubscribe?token=` 退订链接。

## Vercel / 其他平台

1. 将仓库导入 Vercel，框架会自动识别为 Next.js；
2. 在 Project Settings → Environment Variables 添加 `LLM_API_KEY` 或对应 provider 的专用 Key（见上文环境变量表，均可省略）；
3. Deploy。

也可以部署到任何支持 Node.js 20+ 的平台（需 Node Runtime；Cloudflare Workers 请使用上面的 OpenNext 方案）。
