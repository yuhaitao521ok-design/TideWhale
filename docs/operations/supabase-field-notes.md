# Supabase 实战笔记（TideWhale）

- 更新时间：2026-12-23
- 当前状态：**Phase 3 大部分完成**：Phase 1a / 1b / 1c、Phase 2 服务端提醒、团队邀请 / 角色、四类分享、审计 UI、Turnstile 与自定义域名已上线；剩余 TH / VI / JA / KO 多语言与 Web Push
- 适用项目：Cloudflare Workers（OpenNext）+ Supabase（Tokyo / Free）
- 重要：本文所有命令中的密码、key 都用占位符；**不要把真实值写进仓库或聊天**

---

## 0. 快速索引：遇到问题先看这里

| 症状 | 去看 |
| --- | --- |
| `migration list` 报 `ECONNREFUSED 127.0.0.1:54322` | [CLI 3.x 默认本地](#cli-3x-默认本地) |
| `tenant/user ... not found` | [Pooler host/user 写错](#pooler-hostuser-写错) |
| Direct connection 报 `Network is unreachable` | [WSL 没有 IPv6](#wsl-没有-ipv6) |
| `supabase db dump` 报 Docker 连接失败 | [db dump 依赖 Docker](#db-dump-依赖-docker) |
| `postgresql-client-17` 找不到 | [安装 PostgreSQL 17 客户端](#安装-postgresql-17-客户端) |
| 部署后 `auth: false` / 变量消失 | [Runtime vs Build 变量](#runtime-vs-build-变量) |
| Workers Builds 一开始就报 `build token ... deleted or rolled` | README FAQ「build token 被删除或 rolled」 |
| `db push` 报 `Connection terminated unexpectedly` | [用 .env.local 全自动推迁移](#用-envlocal-全自动推迁移不用手输密码)（pooler 抖动，重跑一次） |
| GitHub Actions 全部 `Missing secret` | [Environment secrets](#environment-secrets) |
| 删除 Auth 用户失败 | [删除用户被外键阻止](#删除用户被外键阻止) |
| 两个账号自选股一样 | [localStorage 全局共享](#localstorage-全局共享) |
| `supabase db push` 推到了本地 | [CLI 3.x 默认本地](#cli-3x-默认本地) |

---

## 1. 今天完成了什么

| 阶段 | 内容 | 关键提交 |
| --- | --- | --- |
| Phase 0 | Supabase schema、RLS、workspace 模型、API 契约、配置手册、备份方案 | `b24f171` |
| 文档修正 | 新版 API Keys（Publishable / Secret）、CLI `--remote` | `66bb041`、`45c2ddd` |
| 删除用户修复 | `auth.users` 删除触发器，处理 owned workspace | `875f7a1` |
| Phase 1a | 登录 / 注册 / Google / 忘记密码 / 重置密码 / Header 账号菜单 | `45edaa8` |
| Phase 1b | 自选股 + 分组 + 排序按账号云同步 | `f46ce94` |
| 并发修复 | 云端保存串行化，避免快速修改互相覆盖 | `14d5953` |
| 备份 | R2 自动备份、age 加密、R2 lifecycle、GitHub Environment secrets | `7931454` 等 |
| 部署运维 | Workers Builds 的 build token 失效排查（被删 / Roll 后新建并 Retry） | `a8fdabf`（#169） |

当前验证：

- 22 张业务表已建；
- 账号 A/B 自选股、分组、排序互相隔离；
- 邮箱注册、Google 登录、邀请邮件、密码重置可用；
- 本地 `pg_dump` 备份 + R2 自动备份均成功；
- `npm test` 346 通过；`npm run typecheck` / `npm run check:i18n` / `npm run build:cf` 通过。

---

## 2. 当前数据库/账号模型

```text
auth.users
  └─ profiles (1:1)
       └─ workspace_members N─1 workspaces
                             ├─ watchlists
                             │    ├─ watchlist_groups
                             │    └─ watchlist_items
                             ├─ research_pools / research_pool_items
                             ├─ backtest_presets / runs / snapshots
                             ├─ backtest_library
                             └─ share_links

profiles
  ├─ user_settings
  ├─ price_alerts / alert_events
  ├─ notification_preferences / push_subscriptions
  └─ news_bookmarks
```

关键表：

| 表 | 作用 |
| --- | --- |
| `workspaces` | 个人 / 团队工作区；`owner_id` |
| `watchlists` | 列表元数据、`version` 乐观锁 |
| `watchlist_groups` | 分组 |
| `watchlist_items` | **每只股票一行**：symbol / group_id / sort_order |
| `price_alerts` | 提醒（已按账号云同步，服务端 Worker 评估） |
| `user_settings` | 图表偏好 JSONB |
| `share_links` | 只读分享 token |

注册触发器 `handle_new_user()` 自动创建：

1. `profiles`
2. Personal Workspace
3. owner membership
4. 默认 `My Watchlist`
5. 默认 Research Pool
6. `user_settings` / `notification_preferences` / `backtest_library`

RLS 辅助函数：

- `is_ws_member(ws)`：读权限
- `can_edit_ws(ws)`：owner/admin/member 写权限
- `is_ws_admin(ws)`：成员/邀请管理
- `is_ws_owner(ws)`：owner 专属
- `shares_workspace_with(user)`：同 workspace 可见 profile

> `security definer` 只用于这些 helper；数据查询仍然走用户 JWT + RLS。

---

## 3. 认证（Phase 1a）

### 3.1 新版 API Keys

Supabase 正在弃用 `anon` / `service_role`：

| 控制台 | 前缀 | 用途 | 环境变量 |
| --- | --- | --- | --- |
| Publishable key | `sb_publishable_...` | 浏览器 / 服务端普通请求，受 RLS | `SUPABASE_PUBLISHABLE_KEY` |
| Secret key | `sb_secret_...` | jobs / 管理，绕过 RLS | `SUPABASE_SECRET_KEY` |
| JWT Keys | — | Auth 签发用户 JWT；不要随便轮换 | — |

- 新版 key 不是 JWT，放在 `apikey` header，不要手动放 `Authorization: Bearer`。
- Publishable key 可以公开；Secret key 绝不能进浏览器/Git/聊天。
- 登录只使用 Publishable；Secret 目前还没用到。

### 3.2 环境变量

本地 `.env.local`：

```bash
AUTH_ENABLED=1
SUPABASE_URL=https://<ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# 登录阶段不需要 Secret key
```

Cloudflare Worker 运行时：

```text
AUTH_ENABLED = 1
SUPABASE_URL = https://<ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY = sb_publishable_...
```

### 3.3 代码结构

```text
middleware.ts                     # 仅 auth / api/me 路由刷新会话
lib/auth/config.ts                # env + isAuthEnabled
lib/auth/route.ts                 # route handler Supabase client + cookies
lib/auth/session.ts               # SessionUser DTO
lib/auth/validation.ts            # email/password/displayName 校验
app/api/auth/*                    # login/signup/logout/session/google/forgot/update-password
app/auth/callback/route.ts        # OAuth / email code exchange
app/(auth)/*                      # login/signup/forgot/reset 页面
components/AuthMenu.tsx           # Header 账号菜单
```

安全点：

- Cookie `httpOnly + SameSite=Lax + Secure（https）`
- 所有写操作校验 `Origin`
- Auth 响应 `Cache-Control: private, no-store`
- 服务端专用 key 不下发浏览器

### 3.4 Google / 邮件

- Google Cloud 的 **Authorized redirect URI** 必须是：
  `https://<ref>.supabase.co/auth/v1/callback`
- Supabase → Authentication → URL Configuration：
  - Site URL：本地 `http://localhost:3000`，生产 `https://offlineinvest.com`
  - Redirect URLs：本地 + 生产 `/auth/callback`
- 应用自己的回调是 `/auth/callback`；Google 里填的是 Supabase 的回调，两者不同。
- 邮件使用 Resend 自定义 SMTP：
  - Host `smtp.resend.com`
  - Port `465` / `587`
  - Username `resend`
  - Password = Resend API Key
  - 发件人必须属于 Resend 已验证域名
- Free 内置 SMTP 只发给组织成员、约 2 封/小时；**必须配自定义 SMTP**。

---

## 4. 自选股云同步（Phase 1b）

### 4.1 为什么之前账号共享

认证只解决了“谁在登录”；Dashboard 仍然直接读写全局 localStorage：

```text
data-insider:watchlist:v1
data-insider:watchlist-groups:v1
data-insider:watchlist-group-map:v1
```

这些 key 没有用户 ID，所以同一个浏览器里 A/B/游客共用一份；退出登录也不会清空。

Phase 1b 后：

- 登录：读取 Supabase Personal Workspace 的默认列表；
- 修改：800ms 防抖写回；
- 第一次登录：把当前游客列表导入一次；
- 退出：整页刷新，回到游客 localStorage；
- 本地缓存 key 变成 `data-insider:user:<userId>:watchlist:v1`。

### 4.2 数据库 RPC

`20261122130000_watchlist_sync.sql`：

| 函数 | 作用 |
| --- | --- |
| `get_my_watchlist()` | 找到当前用户 Personal Workspace 的默认列表并返回 JSON |
| `replace_my_watchlist(list_id, expected_version, groups, items)` | 原子替换分组/股票，校验版本 |
| `watchlist_payload(list_id)` | 统一输出 JSON |

全部是 `SECURITY INVOKER`，所以 RLS 仍然生效。

返回结构：

```json
{
  "workspaceId": "...",
  "watchlist": {
    "id": "...",
    "name": "My Watchlist",
    "version": 3,
    "items": [{ "symbol": "AAPL", "groupId": null, "sortOrder": 0 }],
    "groups": [{ "id": "...", "name": "Tech", "sortOrder": 0 }]
  }
}
```

### 4.3 API

```text
GET /api/me/watchlist   # 当前用户默认列表
PUT /api/me/watchlist   # 原子替换
```

PUT body：

```json
{
  "listId": "...",
  "expectedVersion": 3,
  "groups": [{ "id": "uuid", "name": "Tech", "sortOrder": 0 }],
  "items": [{ "symbol": "AAPL", "groupId": "uuid|null", "sortOrder": 0 }]
}
```

- 版本冲突返回 `409`，并带最新 `watchlist`；
- 前端保存串行化：保存期间的新修改标记 dirty，当前请求完成后再用新 version 保存；
- 分组 ID 是 UUID；旧 `g...` ID 在首次导入时自动映射。

### 4.4 查询数据

每只股票在 `watchlist_items`：

```sql
select p.email, w.name as workspace, wl.name as list, wi.symbol, wg.name as group
from public.profiles p
join public.workspaces w on w.owner_id = p.id
join public.watchlists wl on wl.workspace_id = w.id
left join public.watchlist_items wi on wi.watchlist_id = wl.id
left join public.watchlist_groups wg on wg.id = wi.group_id
order by p.email, wi.sort_order;
```

按分组统计 + 列出股票：

```sql
select
  p.email,
  wl.name as list_name,
  wg.name as group_name,
  count(wi.id) as stock_count,
  coalesce(string_agg(wi.symbol, ', ' order by wi.sort_order), '—') as symbols
from public.profiles p
join public.workspaces w on w.owner_id = p.id
join public.watchlists wl on wl.workspace_id = w.id
join public.watchlist_groups wg on wg.watchlist_id = wl.id
left join public.watchlist_items wi
  on wi.watchlist_id = wl.id and wi.group_id = wg.id
-- where p.email = 'your@email.com'
group by p.id, p.email, w.id, w.name, wl.id, wl.name, wl.sort_order,
         wg.id, wg.name, wg.sort_order
order by p.email, wl.sort_order, wg.sort_order;
```

---

## 5. 部署与环境变量（Cloudflare）

### 5.1 Runtime vs Build 变量

| 位置 | 用途 |
| --- | --- |
| **Settings → Variables and Secrets** | Worker 运行时 `process.env` |
| **Settings → Build → Variables and Secrets** | 仅 Workers Builds 构建阶段 |

登录配置必须放 **Runtime**；放 Build 里运行时读不到，表现就是 `/api/config` 的 `auth: false`。

### 5.2 部署会清掉 Dashboard 变量

`wrangler deploy` 以 `wrangler.jsonc` 为期望状态；Dashboard 手工加的 Variables 默认可能被覆盖。两种解法：

**A. Deploy command 加 `--keep-vars`（本项目当前采用）**

```text
npx wrangler deploy --keep-vars
```

**B. 把非 Secret 写进 `wrangler.jsonc` 的 `vars`**

```jsonc
"vars": {
  "AUTH_ENABLED": "1",
  "SUPABASE_URL": "https://<ref>.supabase.co",
  "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_..."
}
```

Secret（`SUPABASE_SECRET_KEY`）用：

```bash
npx wrangler secret put SUPABASE_SECRET_KEY
```

### 5.3 自定义域名与 Supabase URL

- 应用域名：`offlineinvest.com`（Cloudflare Workers Custom Domain，2026-11 绑定）
- 发信域名：`send.offlineinvest.com`（Resend 验证，可选）
- 本地：Supabase Site URL `http://localhost:3000`
- 生产：Site URL `https://offlineinvest.com`
- Redirect URLs 同时保留 localhost / workers.dev / 自定义域名，避免环境切换时反复改
- Google Authorized origin 增加生产域名；redirect URI 始终是 Supabase 的 `/auth/v1/callback`

### 5.4 Worker 互调：service binding 与 Cron

提醒 Worker（`workers/alerts`）需要主站报价，**不能用 `https://data-insider.<acct>.workers.dev` 公共域名互调**：
两个 Worker 都在 `workers.dev` 同一区，子请求会被边缘直接处理、绕过目标 Worker，表现是 `internal quotes 404`（同样代码用浏览器/Postman 请求却是 200）。

正确做法是在 `workers/alerts/wrangler.jsonc` 声明 service binding，并优先走绑定：

```jsonc
"services": [{ "binding": "MAIN_WORKER", "service": "data-insider" }]
```

```ts
const response = env.MAIN_WORKER
  ? await env.MAIN_WORKER.fetch(new Request(url, { headers }))
  : await fetch(url, { headers }); // 本地/回退
```

Cron 相关：

- 新增 / 修改 / 删除 Cron **全球生效最长约 15 分钟**，期间会漏跑；首次部署先用 `/run` 手动验证。
- 免费套餐：每账号最多 **5 个 Cron**、Cron 单次 CPU **10ms**、**50 subrequest/次**；提醒量上来后调 `ALERT_BATCH_SIZE` 或改 `*/2 * * * *`。
- `wrangler secret put` 对已部署 Worker **即时生效**（无需重新 deploy），可用线上接口立刻验证。

---

## 6. 迁移标准流程（CLI 3.x）

> 🔴 **新建表 / 视图 / 函数时，必须显式授权，否则 PostgREST 会 403**
>
> `enable row level security` 只是"行级闸门"，**表级权限是另一回事**。用 `scripts/db-sql.mjs`
> （直连 pooler）建出来的表，如果没 grant，`service_role` 也会收到：
>
> ```json
> {"code":"42501","message":"permission denied for table platform_members",
>  "hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.platform_members TO service_role;"}
> ```
>
> 2026-11-28 就是这么踩的：`platform_members` / `account_bans` 只开了 RLS 没 grant，导致
> 后台用户列表把所有角色都显示成「普通用户」（读取层把非 2xx 静默变成 `[]`）、改角色失败、
> 封禁原因写不进去。修复见 `supabase/migrations/20261128170000_grant_service_role.sql`。
>
> 建表模板（务必带上最后三行）：
>
> ```sql
> create table if not exists public.my_table (...);
> alter table public.my_table enable row level security;
> comment on table public.my_table is '...';
>
> -- 服务端（jobs / 后台）需要读写
> grant select, insert, update, delete on table public.my_table to service_role;
> -- 浏览器角色一律不许直接碰（即使以后误加了策略）
> revoke all on table public.my_table from anon, authenticated;
>
> notify pgrst, 'reload schema';
> ```
>
> 自检（用 `.env.local` 里的 secret key，而不是直连 SQL）：
>
> ```bash
> curl -s -o /dev/null -w "%{http_code}\n" \
>   -H "apikey: $SUPABASE_SECRET_KEY" -H "Authorization: Bearer $SUPABASE_SECRET_KEY" \
>   "$SUPABASE_URL/rest/v1/my_table?select=*&limit=1"      # 期望 200（空数组也算成功）
> ```
>
> 直连 SQL 能查到数据 ≠ REST 能查到数据，这两条路走的权限检查不一样。

### CLI 3.x 默认操作本地

`migration list` 和 `db push` **默认目标是本地** `127.0.0.1:54322`；操作云端必须加 `--remote`：

```bash
npx supabase migration list --remote
npx supabase db push --remote
```

如果本地报：

```text
ECONNREFUSED 127.0.0.1:54322
```

不是配置错，是本地 Docker 栈没启动；不需要为了推云端去启动它。

### 用 `.env.local` 全自动推迁移（不用手输密码）

把 Session pooler 连接串填进 `.env.local`（只在本机、已被 `.gitignore` 的 `.env*.local` 忽略）：

```bash
SUPABASE_DB_URL=postgresql://postgres.<ref>:<database password>@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require
```

然后从 URL 里解析密码交给 CLI，即可无人值守推送：

```powershell
$line = (Get-Content .env.local | Where-Object { $_ -match '^SUPABASE_DB_URL=' } | Select-Object -First 1)
$raw  = ($line -replace '^SUPABASE_DB_URL=','').Trim().Trim('"')
$parts = (($raw -split '://',2)[1].Split('@')[0]).Split(':',2)
$env:SUPABASE_DB_PASSWORD = [uri]::UnescapeDataString($parts[1])

npx --yes supabase@latest db push --remote --yes
npx --yes supabase@latest migration list --remote
```

四个必须记住的点：

1. **`?sslmode=require` 不能省**。Supabase Session pooler 强制 SSL；CLI 自己会加 SSL（所以「CLI 推得上去」不代表脚本能连），但 `pg_dump` / `psql` / 备份脚本必须显式带上，否则报 SSL / `no pg_hba.conf entry` 一类错误。
2. **密码要做 URL 编码**（`@` → `%40`、`#` → `%23`、`%` → `%25`、`/` → `%2F`、`:` → `%3A`）。尤其 `#`：在 `.env` 里会被当成注释，后面的内容会整段丢失，表现为 `hasPassword=False` / `user` 为空。
3. **主机名以 Dashboard → Connect → Session pooler 复制出来的为准**（本项目是 `aws-1-…`；配置手册里的 `aws-0-…` 只是占位示例）。
4. **pooler 偶尔报 `Connection terminated unexpectedly`**（常见于 `db push` 之后紧接 `migration list`）：**重跑一次即可**，不是密码错、不是迁移失败。连续失败再考虑 `--debug` 或换 Direct connection。

> ⚠️ Reset 数据库密码后，必须同步更新 GitHub Secret `SUPABASE_DB_PASSWORD`（`.github/workflows/backup-supabase.yml` 用它做 `pg_dump`），否则当晚的 R2 备份会认证失败；本机 `.env.local` 的 `SUPABASE_DB_URL` 也要一起改。

### 常用命令

```bash
# 新建迁移
npx supabase migration new add_something

# 看本地/云端版本
npx supabase migration list --remote

# 推云端
npx supabase db push --remote

# 预览
npx supabase db push --remote --dry-run

# 本地开发（需要 Docker Desktop）
npx supabase start
npx supabase db reset
```

### 规则

- **不要修改已执行的 migration**；永远新建一个；
- 不要用 Dashboard 手工改生产 schema；
- 如果已经手工改过，用 `supabase db pull` 拉回 migration；
- 迁移文件跟代码一起进 Git / PR；
- SQL Editor 只适合查数据/应急，不适合作为迁移记录。

### 迁移历史

云端 `supabase_migrations.schema_migrations` 记录已执行版本；Local / Remote 两列不是两个数据库，是“本地文件清单 vs 云端施工记录”。

---

## 7. 备份与恢复

### 7.1 手动备份（本地）

需要 PostgreSQL 17 客户端 + Session pooler（IPv4）：

```bash
pg_dump \
  --no-owner --no-privileges \
  "postgresql://postgres.<ref>:<password>@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require" \
  -f "backups/tidewhale-$(date +%Y%m%d).sql"
```

检查：

```bash
ls -lh backups
grep -c "CREATE TABLE" backups/tidewhale-*.sql
grep -c "^COPY public" backups/tidewhale-*.sql
```

> `supabase db dump` 依赖 Docker（即使目标是远程）；没有 Docker 时直接用 `pg_dump` 更简单。

### 7.2 自动备份 workflow

`.github/workflows/backup-supabase.yml`：

```text
GitHub Actions（每天 18:17 UTC / 02:17 SGT）
  → docker postgres:17 pg_dump
  → age 公钥加密
  → 上传 R2 tidewhale-backups/backups/YYYY/MM/
  → 同时上传 .sha256
```

需要的 Secrets：

```text
SUPABASE_DB_HOST       # aws-1-ap-northeast-1.pooler.supabase.com（以 Dashboard 为准）
SUPABASE_DB_USER       # postgres.<ref>
SUPABASE_DB_PASSWORD
SUPABASE_DB_NAME       # postgres
SUPABASE_DB_PORT       # 5432
R2_ACCOUNT_ID
R2_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY
R2_BUCKET              # tidewhale-backups
AGE_PUBLIC_KEY         # age1...
```

R2 凭据位置：

```text
R2 → Manage R2 API Tokens → Create API token
Permissions: Object Read & Write
Bucket: tidewhale-backups
→ Access Key ID / Secret Access Key（只显示一次）
```

`R2_ACCOUNT_ID` 在 Cloudflare 首页右侧栏或 R2 URL 里。

workflow 频率：`cron: "17 18 * * *"`（UTC）= 新加坡时间次日 02:17；
改频率直接改 `.github/workflows/backup-supabase.yml` 的 cron 行。

**重要：如果 Secret 放在 Environment `TideWhale_Secrets`，workflow job 必须写：**

```yaml
jobs:
  backup:
    environment: TideWhale_Secrets
```

否则 9 个 secret 全部显示 `Missing GitHub secret`。

### 7.3 age 密钥

```bash
sudo apt install -y age
age-keygen -o age-key.txt
chmod 600 age-key.txt
grep "public key" age-key.txt
```

- 公钥 `age1...` → `AGE_PUBLIC_KEY`
- 私钥 `AGE-SECRET-KEY-1...` → 离线保存，绝不进 GitHub / R2 / 聊天
- `age-key.txt` 已被 `.gitignore` 忽略；不要改名、不要 `git add -f`、不要 `git clean -xfd`

### 7.4 恢复

```bash
# 1. 解密
age -d -i age-key.txt -o /tmp/tidewhale.dump backups/tidewhale-....dump.age

# 2. 只列内容（安全验证）
pg_restore -l /tmp/tidewhale.dump | head -30

# 3. 恢复到新 Supabase 项目（只恢复 public，避免覆盖 auth/storage）
pg_restore --no-owner --no-privileges --schema=public --clean --if-exists \
  -d "postgresql://postgres.<new-ref>:<password>@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require" \
  /tmp/tidewhale.dump
```

- 不要直接对生产库 `--clean`；先恢复到临时项目演练；
- `pg_restore -l` 能列出表，就说明文件完整、私钥正确；
- `.sha256` 用来比对下载后的哈希，防止文件损坏。

### 7.5 R2 lifecycle

```text
R2 → tidewhale-backups → Settings → Object Lifecycle Rules → Add rule
Rule name: expire-backups-90d
Prefix: backups/
Action: Delete objects
Days: 90
```

或：

```bash
npx wrangler r2 bucket lifecycle add tidewhale-backups expire-backups-90d backups/ --expire-days 90
```

---

## 8. 踩坑对照表

### CLI 3.x 默认本地

- 症状：`migration list` 报 `ECONNREFUSED 127.0.0.1:54322`，或 `db push` 没更新云端。
- 原因：CLI 3.x 的 `migration list` / `db push` 默认目标是本地 Docker 栈。
- 解决：加 `--remote`。

### Pooler host/user 写错

- 症状：`FATAL: tenant/user postgres.<ref> not found`。
- 原因：host 和 user 不是 Dashboard 的那一组；本项目实际是 `aws-1-ap-northeast-1...`，不是 `aws-0...`。
- 解决：Dashboard → Connect → Session pooler → Copy，不要手写；先 `psql` 测通再 `pg_dump`。

### WSL 没有 IPv6

- 症状：Direct `db.<ref>.supabase.co` 解析到 IPv6，报 `Network is unreachable`。
- 原因：Direct 连接是 IPv6-only；WSL 没有 IPv6 路由。
- 解决：用 Session pooler（IPv4）、Windows 上的 pg_dump，或 Docker。

### db dump 依赖 Docker

- 症状：`failed to connect to the docker API ... dockerDesktopLinuxEngine`。
- 原因：`supabase db dump` 即使连远程也会用 Docker 里的 `pg_dump`。
- 解决：启动 Docker Desktop，或直接使用本地 `pg_dump`。

### 安装 PostgreSQL 17 客户端

- 症状：`Unable to locate package postgresql-client-17`。
- 原因：Ubuntu 默认源只有旧版本。
- 解决：加 PGDG 源（Ubuntu noble）：

```bash
sudo apt update
sudo apt install -y curl ca-certificates lsb-release
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  https://www.postgresql.org/media/keys/ACCC4CF8.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" \
  | sudo tee /etc/apt/sources.list.d/pgdg.list
sudo apt update
sudo apt install -y postgresql-client-17
```

- 不要只装 `postgresql-client`，可能装到 16，dump PG17 会版本不匹配。

### password 里的尖括号

- 症状：连接失败 / 密码错误。
- 原因：文档里的 `<password>` 是占位符，实际不能带 `< >`。
- 解决：只写真实密码；特殊字符需 URL 编码。

### Runtime vs Build 变量

- 症状：`/api/config` 返回 `auth: false`，但 AI 是 true。
- 原因：登录变量填到了 **Build**，不是 Runtime；或者部署时被 `wrangler deploy` 覆盖。
- 解决：Runtime Variables 设置；Deploy command 加 `--keep-vars`，或写进 `wrangler.jsonc` 的 `vars`。

### Environment secrets

- 症状：workflow 全部 `Missing GitHub secret`。
- 原因：Secret 加在 Environment 里，但 job 没有声明 `environment:`。
- 解决：job 加 `environment: TideWhale_Secrets`，或改回 Repository secrets。

### 删除用户被外键阻止

- 症状：Dashboard 删除 Auth 用户失败。
- 原因：`workspaces.owner_id` 对 `profiles` 是 `ON DELETE RESTRICT`。
- 解决：`20261122120000_handle_user_delete.sql` 在删除前转移/删除 owned workspace；不要直接删 `profiles`。

### localStorage 全局共享

- 症状：同一浏览器切账号，自选股一样；退出登录也不恢复。
- 原因：旧 Dashboard 只读写 `data-insider:watchlist:v1`，没有用户 ID，也没接 Supabase。
- 解决：Phase 1b：登录读取 Personal Workspace，写入 `data-insider:user:<id>:...`，退出全页刷新；首次登录导入一次本地列表。

### 快速修改互相覆盖

- 症状：连续拖拽后云端只保留前一次修改，或出现 409。
- 原因：两个 PUT 使用同一个 `expectedVersion`。
- 解决：保存串行化 + dirty 标记；当前请求完成后再用新 version 保存。

### workflow 文件推不上去

- 症状：push 被拒：`refusing to allow a GitHub App to create or update workflow ... without workflows permission`。
- 原因：自动化账号没有 `workflows` 权限。
- 现状：`.github/workflows/backup-supabase.yml` 已是仓库内的**唯一权威版本**（早年放 `docs/` 的副本已删除，避免两份 drift）；修改它需要 token 具备 `workflow` scope。

### Worker 互调 404

- 症状：提醒 Worker 调主站 `/api/internal/quotes` 一直 `404`，但同样 URL 在浏览器 / Postman 返回 200。
- 原因：两个 Worker 同属 `*.workers.dev` 区，Worker 子请求不会重新进入目标 Worker（同区回源）。
- 解决：加 service binding `MAIN_WORKER → data-insider`，用 `env.MAIN_WORKER.fetch(...)`；公共 URL 只作本地回退。

### Cron 部署后不跑

- 症状：`wrangler deploy` 显示 `Deployed triggers`，但 `job_runs` 十几分钟没有新行。
- 原因：Cron Trigger 变更全球传播最长约 15 分钟（官方明确会漏跑）。
- 解决：先用 `GET /run` 手动验证业务链路，再等传播；`wrangler triggers deploy` 可强制重推。

### 本地 `build:cf` 会把 `.env.local` 打进产物

- 症状：本地构建后部署的 Worker（例如新建的 staging）明明没配变量，`/api/config` 却是 `auth: true`、`/api/health` 显示 `supabaseConfigured: true`，实际连的是生产库。
- 原因：OpenNext 构建时读取 `.env.local`，生成 `.open-next/cloudflare/next-env.mjs` 并随 Worker 上传；
  Next 的增量缓存还会把旧的“内联模块”留在 `.next` 里，只移走 `.env.local` 而不清缓存仍可能泄漏。
- 解决：
  1. 本地部署前移走 `.env.local`，并**删掉 `.next` / `.open-next`** 再构建；
  2. 推荐直接用 `npm run deploy:staging`（脚本已内置隔离 + 清理 + 恢复）；
  3. 生产与 staging 的自动构建走 Workers Builds（CI 里没有 `.env.local`），本地产物只用于本地预览。
- 自查：`Select-String -Path .open-next -Recurse -Pattern 'wosopgzeikqyfgvhdyzw'` 应为空。

### 提醒偶发 `internal quotes 502`

- 症状：`job_runs` 偶尔 `partial`，`failures=["internal quotes 502 https://.../api/internal/quotes?..."]`，
  下一分钟又自己恢复 `ok`。
- 原因：主站 `loadQuotes` 的缓存是**进程内**（Worker 冷启动即为空），冷 isolate 下会直接打上游；
  Yahoo 被限流切到 Nasdaq，而 BTC-USD 这类加密代码 Nasdaq 不覆盖 → 整批抛 502。
- 解决：提醒 Worker 对 5xx / 网络错误**重试一次**（700ms 退避，4xx 不重试），
  仍失败则记为 `partial`，下一分钟自然重试；价格提醒按分钟粒度，漏一轮不会漏掉穿越判断。

### 提醒第一次真正触发就 400

- 症状：平时 `job_runs` 全是 `ok`，一旦有价格穿越，立刻变成
  `status=partial`、`failures=["evaluate_price_alerts 400"]`，邮件一封不发。
- 直接调 RPC 能看到真实报错：
  `{"code":"22P02","message":"malformed array literal: \"email\""}`。
- 原因：`evaluate_price_alerts` 里 `channels_value text[] || 'email'` 的右边是**未定型字面量**，
  Postgres 优先匹配 `anyarray || anyarray`，于是把 `'email'` 当数组字面量解析。
  之前的运行 `triggered` 一直是 0，这行从没执行过，所以问题被藏住了。
- 解决：显式加类型 `channels_value || 'email'::text`（`20261126152000_fix_alert_channels_concat.sql`）。
  用 `array[]::text[]` 初始化也不对，应为 `'{}'::text[]`；两者都要改。
- 回归保护：`tests/alert-evaluation-sql.test.ts` 静态检查**最新一版**函数定义，
  CI 没有本地 Postgres 也能挡住这类回退。

---

## 9. 安全检查清单

- [ ] `.env.local` 不提交；`.gitignore` 已包含 `/backups/`、`age-key.txt`、`*.dump*`。
- [ ] Secret key / 数据库密码 / Resend API Key / Google Client Secret / age 私钥从未进入 Git 或聊天。
- [ ] 数据库密码如果在聊天/日志中出现过，立即重置，并更新 `.env.local` / GitHub Secrets。
- [ ] Publishable key 可以公开；Secret key 只在服务端。
- [ ] 所有用户表启用 RLS；`job_runs` 无 policy，仅 service role。
- [ ] `watchlist` / `research` / `backtest` 查询都带 workspace 过滤；RLS 兜底。
- [ ] Auth 写操作校验 Origin；Cookie httpOnly / SameSite / Secure。
- [ ] Google redirect URI 是 Supabase `/auth/v1/callback`，不是应用 `/auth/callback`。
- [ ] 备份至少成功解密 + `pg_restore -l` 一次；每季度恢复演练。
- [ ] R2 `backups/` lifecycle 90 天；私钥离线保存。

---

## 10. 下一步

### Phase 1c

1. ✅ 图表设置同步（`user_settings`）：周期 / 间隔 / 指标 / 图表模式 —— `GET/PATCH /api/me/settings`、`20261123120000_user_settings_sync.sql`；
2. ✅ 价格提醒同步（`price_alerts`）：跨设备 —— `GET/PUT /api/me/alerts`、`20261123130000_alerts_sync.sql`；触发仍在页面内；
3. ✅ 研究池同步（`research_pools`）：默认研究池的标的与顺序 —— `GET/PUT /api/me/research-pool`、`20261123150000_research_pool_sync.sql`；多研究池 UI 留给 Phase 3；
4. ✅ 回测库 / 快照同步（`backtest_library` / `backtest_snapshots`）—— `GET/PATCH /api/me/backtest-library`、`GET/PUT /api/me/backtest-snapshots`、`20261123140000_backtest_sync.sql`；
5. ✅ 多自选列表：后端（`GET/POST/PATCH/DELETE /api/me/watchlists`、`20261123160000_watchlist_lists.sql`）+ Dashboard 切换 / 新建 / 改名 / 删除 UI（最多 6 个列表，切换前自动落库，未登录保持单列表）。

### Phase 2

- ✅ 提醒评估：`evaluate_price_alerts` / `active_alert_symbols` RPC（`20261123170000_alert_evaluation.sql`）+ `/api/internal/quotes`（`INTERNAL_API_TOKEN`，常量时间比较）；
- ✅ jobs Worker + Cloudflare Cron：`workers/alerts/`（每分钟、批量报价、`job_runs` 心跳；`npm run deploy:alerts` 单独部署）；
- ✅ 通知偏好 + 退订：`GET/PUT /api/me/notification-preferences`、`/unsubscribe` 确认页 + `POST /api/unsubscribe`（HMAC token，`UNSUBSCRIBE_SECRET`）；
- ✅ Resend 邮件：worker 渲染中 / 英邮件 + `List-Unsubscribe`，结果记 `job_runs.detail.emails`；需要 `RESEND_API_KEY` / `ALERT_EMAIL_FROM` / `PUBLIC_APP_URL`；
- ✅ `/api/health`：公开健康检查（认证状态 + Supabase 可达性），用于 Free 项目暂停 / 外部 uptime 告警；
- ⬜ Web Push（iOS 需 PWA）；应用内通知设置 UI 已在 Phase 3 完成。

### Phase 3

- ✅ 免打扰（quiet hours）在服务端生效：`is_quiet_hours()` + `evaluate_price_alerts` 内延后判断（`20261127120000_alert_quiet_hours.sql`）；
- ✅ 应用内通知设置 UI：价格提醒面板「通知设置」——邮件开关、免打扰时间（自动写入浏览器时区）；
- ✅ `job_runs` 保留 7 天：`prune_job_runs()`（`20261127130000_prune_job_runs.sql`），Worker 每天 03:xx UTC 清理一次；
- ✅ 只读分享链接：`POST/GET/DELETE /api/me/share-links` + 公开页 `/s/<token>`（`20261127140000_share_snapshot.sql`），支持 watchlist / research_pool / backtest / report 四类快照；
- ✅ 团队邀请 / 角色 / 审计 UI：`/team` 面板、`/api/me/workspaces`、`/api/workspaces/[id]/team|members|invites`；
- ✅ Cloudflare 自定义域名 `offlineinvest.com` 与生产 Site URL 收尾；
- ✅ Turnstile（登录 / 注册 / 找回密码）；WAF 限流仍待配置；
- ⬜ 多语言 TH / VI / JA / KO；
- ⬜ Web Push（iOS 需 PWA）。

---

## 11. 相关文件

| 文件 | 内容 |
| --- | --- |
| `supabase/migrations/20261122000000_init.sql` | 22 张表 + RLS + 触发器 |
| `supabase/migrations/20261122120000_handle_user_delete.sql` | 删除 Auth 用户时处理 workspace |
| `supabase/migrations/20261122130000_watchlist_sync.sql` | 自选股 RPC |
| `supabase/migrations/20261123120000_user_settings_sync.sql` | 图表设置 RPC |
| `supabase/migrations/20261123130000_alerts_sync.sql` | 价格提醒 RPC |
| `supabase/migrations/20261123140000_backtest_sync.sql` | 回测库 / 快照 RPC |
| `supabase/migrations/20261123150000_research_pool_sync.sql` | 研究池 RPC |
| `supabase/migrations/20261123160000_watchlist_lists.sql` | 多自选列表 RPC |
| `supabase/migrations/20261123170000_alert_evaluation.sql` | 服务端提醒评估 RPC |
| `supabase/migrations/20261223181000_function_hardening.sql` | `set_updated_at` 固定 search_path；收回 PUBLIC/anon 对 RLS helper 的 EXECUTE |
| `docs/architecture/persistence-auth.md` | 架构 RFC |
| `docs/architecture/api-contract.md` | API 契约 |
| `docs/operations/supabase-setup.md` | 配置手册 |
| `.github/workflows/backup-supabase.yml` | 备份 workflow（权威版本，唯一一份） |
| `docs/operations/supabase-field-notes.md` | 本文 |
