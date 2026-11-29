# Supabase 配置手册（Phase 0）

这份手册按顺序做即可。**不需要写代码**，全部在 Supabase / Google / Resend 后台点选。

> 实战踩坑记录见 [supabase-field-notes.md](supabase-field-notes.md)。
>
> 安全约定：`Secret key`、数据库密码、Google Client Secret、Resend API Key、`age` 私钥
> **不要贴到聊天里**。需要我用的值，放到本地 `.env.local`（已被 gitignore）或 GitHub Secrets；**不要提交/推送 `.env.local`**；
> 只告诉我“配好了”即可。

---

## 0. 总览：你需要做的 6 件事

1. 建 Supabase 项目（Tokyo / Free）。
2. 复制 Project URL、Publishable key、Secret key；再拿数据库连接串。
3. 配 Auth：Site URL、Redirect URLs、Email、Google。
4. 配 Resend SMTP（不然朋友收不到验证/重置邮件）。
5. 用 Supabase CLI 把 `supabase/migrations/` 推到云上。
6. 配 GitHub Secrets + R2，跑一次备份。

做完后告诉我：**项目 ref、区域、是否已 push migration、是否已配 Google/Resend**。
不需要把 secret 发给我。

---

## 1. 建项目

1. 打开 <https://supabase.com/dashboard>，登录。
2. **New project**：
   - Organization：默认即可。
   - Name：`tidewhale`（或 `data-insider`）。
   - Database Password：生成强密码并**保存到密码管理器**（后面 CLI / 备份要用）。
   - Region：**Northeast Asia (Tokyo) / `ap-northeast-1`**（当前项目已分配该区域）。
   - Plan：**Free**（先开发；上线前再升 Pro）。
3. 创建后等 1–2 分钟初始化完成。

---

## 2. 复制连接信息

### 2.1 先认识新版 API Keys

Supabase 正在弃用 `anon` / `service_role`（计划 2026 年底），新项目只显示：

| 控制台名称 | 前缀 | 用途 | 环境变量 |
| --- | --- | --- | --- |
| **Publishable key** | `sb_publishable_...` | 浏览器 / 客户端可用，受 RLS 限制 | `SUPABASE_PUBLISHABLE_KEY` |
| **Secret keys** | `sb_secret_...` | 服务端 / jobs，**绕过 RLS** | `SUPABASE_SECRET_KEY` |
| **JWT Keys** | — | Auth 签发 / 校验用户 JWT；第一期不用改 | — |
| Legacy API keys | `anon` / `service_role` | 旧项目兼容；新项目忽略 | — |

路径：**Project Settings → API Keys**，或 Dashboard 顶部的 **Connect** 对话框。

- Publishable key：直接复制。
- Secret keys：点 **Create new secret key**，名字 `tidewhale-server`，复制一次（只显示一次）。
- JWT Keys：**不要轮换**，否则已有登录会话会失效。
- 新版 key 不是 JWT：SDK 会放在 `apikey` 头；不要手动塞到 `Authorization: Bearer`。

Project URL 在 **Project Settings → Data API → Project URL**，或 Connect 对话框里。

### 2.2 数据库连接串

Dashboard 顶部 **Connect** → **Connection string** → **Session pooler**；
或 **Project Settings → Database → Connection string**。

- 选 **Session mode**（端口 `5432`），不是 Transaction mode（`6543`）。
- 复制 host / user / password / database：
  - host 形如 `aws-1-ap-northeast-1.pooler.supabase.com`（当前项目为 `aws-1-...`；始终以 Dashboard → Connect → Session pooler 复制出来的为准）
  - user 形如 `postgres.<project-ref>`
  - database：`postgres`
  - port：`5432`

> 为什么要 Session pooler：GitHub Actions / 本地 CLI 是 IPv4，Supabase 直连数据库通常是 IPv6；
> Session pooler 兼容 IPv4，且 `pg_dump` 需要 session 模式。

把这些写进 `.env.local`（不要提交）：

```bash
AUTH_ENABLED=0
SUPABASE_URL=https://<ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
SUPABASE_DB_HOST=aws-1-ap-northeast-1.pooler.supabase.com
SUPABASE_DB_USER=postgres.<ref>
SUPABASE_DB_PASSWORD=<database password>
SUPABASE_DB_NAME=postgres
SUPABASE_DB_URL=postgresql://postgres.<ref>:<password>@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres
```

> `SUPABASE_SECRET_KEY` 等价于旧的 `service_role`：**只在服务端使用，绝不进浏览器**。

本地跑登录 UI（Phase 1a）：

```bash
# .env.local
AUTH_ENABLED=1
SUPABASE_URL=https://<ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
# 登录只用 publishable + 用户 Cookie；SUPABASE_SECRET_KEY 是 jobs/admin 才用
```

```bash
npm install
npm run dev
```

打开 <http://localhost:3000/login> 。

### 2.3 三种执行方式（按你的环境选）

| 方式 | 适合 | 密钥是否离开本机 |
| --- | --- | --- |
| **A. Supabase SQL Editor** | 只能聊天 / 不想装 CLI | 不需要 API key，只登录 Dashboard |
| **B. 本地 CLI** | 有 Node / npm / 终端 | 数据库密码只在本地 |
| C. 云端工作区 | 能直接访问 `/workspace` | 需要把 DB URL 放进云端 `.env.local` |

> **绝对不要把 `.env.local` 提交或推送到 GitHub**：里面有 Secret key / 数据库密码，
> 会进入 Git 历史。误提交请立即在 Supabase 轮换 Secret key 和数据库密码。

#### A. Supabase SQL Editor（当前最推荐）

不需要本地 clone，也不需要把任何 key 发给我。

1. 打开仓库 `supabase/migrations/` 目录，按文件名升序**逐个**打开（当前共 20 个；init 文件的 Raw 地址示例：
   `https://raw.githubusercontent.com/yuhaitao521ok-design/TideWhale/main/supabase/migrations/20261122000000_init.sql`）。
2. 每个文件全选复制到 Supabase Dashboard → **SQL Editor → New query**，点 **Run**。
3. 如果提示扩展权限：**Database → Extensions** 启用 `pgcrypto`、`citext`，再重跑。
4. 后续新增迁移也要同样执行；更推荐直接用方式 B 的 `supabase db push --remote` 一次推完。

> ⚠️ 只执行 `20261122000000_init.sql` **不够**：RPC、团队、分享、权限等都在后面的迁移里。

迁移中的建表/索引/触发器都写了 `if not exists` / `drop ... if exists`，重复执行是安全的。

验证（SQL Editor）：

```sql
select tablename from pg_tables where schemaname = 'public' order by 1;
select tablename, policyname from pg_policies where schemaname = 'public' order by 1, 2;
```

再去 **Authentication → Users → Add user** 建一个测试用户，然后：

```sql
select id, email, display_name from public.profiles;
select id, name, owner_id from public.workspaces;
select id, workspace_id, name, is_default from public.watchlists;
```

应自动出现 1 条 profile、1 个 Personal workspace、1 个默认列表。

> 以后如果改用 CLI：`supabase db push --remote` 可能会认为这条迁移没记录过；因为脚本是幂等的，重跑不会重复建表。
> 也可以先执行 `npx supabase migration repair --status applied 20261122000000` 补记历史。

#### B. 本地 CLI

```bash
git clone https://github.com/yuhaitao521ok-design/TideWhale.git
cd TideWhale
npx supabase login
npx supabase link --project-ref wosopgzeikqyfgvhdyzw
npx supabase migration list --remote
npx supabase db push --remote
```

- `link` 会提示数据库密码，只在本地终端输入。
- 如果报 IPv6 / 连接失败，改用 Session pooler：

```bash
npx supabase db push "--remote=postgresql://postgres.wosopgzeikqyfgvhdyzw:<password>@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres?sslmode=require"
```

> 示例里的 ref / host 仅作占位；实际值以 Dashboard → Connect → Session pooler 复制出来的为准（当前项目是 `aws-1-...`）。

执行完**不需要 push 回 GitHub**；数据库迁移不改代码。

#### C. 云端工作区（仅当你能访问 `/workspace`）

在云端 `.env.local` 填 `SUPABASE_DB_URL`，让 Cline 执行 `db push --remote`。当前你的使用方式不适用这一项。

---

## 3. 配置 Auth

### 3.1 URL Configuration

路径：**Authentication → URL Configuration**

- **Site URL**：
  - 开发：`http://localhost:3000`
  - 上线后改成正式域名（如 `https://tidewhale.example.com`）
- **Redirect URLs** 添加：
  - `http://localhost:3000/auth/callback`
  - `http://127.0.0.1:3000/auth/callback`
  - `https://<你的域名>/auth/callback`（上线后）

### 3.2 Email

路径：**Authentication → Providers → Email**

- Enable Email provider：开。
- Confirm email：**开**（朋友注册后需点邮件确认）。
- Secure password change：开。
- Minimum password length：**8** 或以上。

### 3.3 Google 登录

#### Google Cloud 侧

1. 打开 <https://console.cloud.google.com/>，新建/选择项目。
2. **APIs & Services → OAuth consent screen**：
   - User type：External。
   - App name：TideWhale。
   - Support email、Developer contact：你的邮箱。
   - Scopes：`openid`、`email`、`profile`。
   - 测试阶段把 5 个朋友的邮箱加到 **Test users**；正式上线再 Publish。
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**：
   - Application type：Web application。
   - Name：TideWhale Web。
   - **Authorized JavaScript origins**：
     - `http://localhost:3000`
     - `https://<你的域名>`
   - **Authorized redirect URIs**：
     - `https://<project-ref>.supabase.co/auth/v1/callback`
   - 创建后保存 **Client ID / Client Secret**。

#### Supabase 侧

1. **Authentication → Providers → Google**：Enable。
2. 填 Client ID / Client Secret。
3. 保存后，Supabase 页面会显示 Callback URL，确认与 Google 里填的一致。

> 注意：Google 里填的是 **Supabase 的 callback**（`/auth/v1/callback`），不是我们应用的
> `/auth/callback`。应用的 callback 在 Supabase 的 Redirect URLs 里。

---

## 4. 配置 Resend SMTP（免费也能用）

内置 SMTP 只发给组织成员、约 2 封/小时，不能给朋友发验证/重置邮件。

1. 注册 <https://resend.com>，免费额度约 3,000 封/月。
2. **Domains → Add Domain**：填你的域名（如 `tidewhale.example.com`）。
3. 按提示到 DNS 添加 SPF / DKIM / DMARC 记录，点 Verify。
   - 没有域名时，Resend 提供测试发件地址，但只能发到自己的邮箱；**给朋友用必须有域名**。
4. **API Keys → Create API Key**：权限选 Sending，名称 `supabase-smtp`，保存 key。
5. Supabase：**Authentication → Emails → SMTP Settings**：
   - Host：`smtp.resend.com`
   - Port：`465`（SSL）或 `587`（STARTTLS）
   - Username：`resend`
   - Password：Resend API Key
   - Sender email：`no-reply@你的域名`
   - Sender name：`TideWhale`
6. 保存后发一封测试邮件；到 **Authentication → Rate Limits** 把 “emails per hour” 调到 30+。

> Free 项目只要配置了自定义 SMTP，就可以自定义邮件模板；不配则只能用默认模板且只发组织成员。

---

## 5. 推送数据库迁移

本项目已经带好 `supabase/config.toml` 和 `supabase/migrations/20261122000000_init.sql`。

> Supabase CLI 3.x 的 `migration list` / `db push` **默认目标是本地数据库**（127.0.0.1:54322）。
> 要操作云端项目，必须加 `--remote`；本地报 `ECONNREFUSED 54322` 不是配置错误，是没启动本地 Docker 栈。

```bash
# 安装 CLI（任选其一）
npm install -g supabase
# 或 npx supabase ...

supabase login
supabase link --project-ref <project-ref>
supabase migration list --remote
supabase db push --remote
```

- `link` 会要求数据库密码（第 1 步保存的那个）。
- `db push` 会执行迁移：建表、索引、RLS、触发器、函数。
- 删除 Auth 用户时，`20261122120000_handle_user_delete.sql` 会先把该用户拥有的 workspace 转给其他成员；没有其他成员则删除 workspace。没有这条迁移时，直接删用户会被 `workspaces.owner_id` 外键阻止。
- 如果提示 migration 已存在/冲突，先确认这是新项目，不要在有数据的库上强推。

### 验证迁移

Supabase Dashboard → **SQL Editor**：

```sql
-- 应该看到 profiles / workspaces / watchlists / price_alerts / job_runs 等
select tablename
from pg_tables
where schemaname = 'public'
order by tablename;

-- 应该看到大量 policy
select tablename, policyname
from pg_policies
where schemaname = 'public'
order by tablename, policyname;
```

再用 Dashboard 的 **Authentication → Users → Add user** 建一个测试用户（邮箱+密码），然后：

```sql
select id, email, display_name from public.profiles;
select id, name, owner_id from public.workspaces;
select id, workspace_id, name, is_default from public.watchlists;
```

应该自动出现 1 条 profile、1 个 Personal workspace、1 个默认自选列表。
如果没有，先看 **Database → Logs / Postgres Logs** 里 trigger 的报错。

---

## 6. 备份到 R2

### 6.1 建 R2 bucket

Cloudflare Dashboard → **R2 → Create bucket**：

- 名称：`tidewhale-backups`
- 位置：默认（APAC 可选，非强制）
- **Settings → Object lifecycle rules**：`backups/` 前缀，90 天后删除。

### 6.2 建 R2 API Token

**R2 → Manage R2 API Tokens → Create API token**：

- Permissions：Object Read & Write
- Bucket：只选 `tidewhale-backups`
- 保存 `Access Key ID` / `Secret Access Key`（只显示一次）
- 记下 Account ID（R2 首页/URL 里）

> ⚠️ 建完 R2 token 后，**不要**顺手去清理 Profile → API tokens 里的其它 token，这两类凭据都不能动：
>
> - **build token**（Worker → Settings → Build → **API token**，名字形如 `data-insider build token` / `Workers Builds - <日期>`）是 Workers Builds 部署用的。删除或 Roll 之后，所有 Cloudflare 构建都会在初始化阶段失败：`The build token selected for this build has been deleted or rolled`，且下拉里仍会显示旧名字，重新选中无效，必须在 Worker 里新建。排查见 README 的 FAQ。
> - **`tidewhale-backup`**（就是本节建的 R2 token，会出现在 Profile → API tokens 列表里）。删掉它等于 `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` 立刻失效，每天的备份 workflow 会开始报错。它只在 GitHub Secrets 里使用，**不需要**填进 Cloudflare 的 Build variables。

### 6.3 生成 age 密钥

本地（不要提交）：

```bash
age-keygen -o age-key.txt
```

- `age-key.txt` 里的 **public key**（`age1...`）填到 GitHub Secret `AGE_PUBLIC_KEY`。
- **私钥文件离线保存**（密码管理器 / 加密盘）；丢失就无法解密备份。

### 6.4 配 GitHub Secrets

仓库 → **Settings → Secrets and variables → Actions → New repository secret**：

| Secret | 值 |
| --- | --- |
| `SUPABASE_DB_HOST` | `aws-1-ap-northeast-1.pooler.supabase.com` |
| `SUPABASE_DB_USER` | `postgres.<ref>` |
| `SUPABASE_DB_PASSWORD` | 数据库密码 |
| `SUPABASE_DB_NAME` | `postgres` |
| `SUPABASE_DB_PORT` | `5432`（可选，默认 5432） |
| `R2_ACCOUNT_ID` | Cloudflare Account ID |
| `R2_ACCESS_KEY_ID` | R2 token Access Key |
| `R2_SECRET_ACCESS_KEY` | R2 token Secret |
| `R2_BUCKET` | `tidewhale-backups` |
| `AGE_PUBLIC_KEY` | `age1...` |

### 6.5 workflow 文件

`.github/workflows/backup-supabase.yml` **已经在仓库中**，无需手动复制；
`docs/operations/backup-supabase.workflow.yml` 保留为源文件副本。
历史上因为自动化账号没有 `workflows` 权限曾需要手工添加，现已完成；
后续若要修改该 workflow，仍可能需要在 GitHub 网页手动编辑。

### 6.6 跑一次

仓库 → **Actions → Supabase backup to R2 → Run workflow**。

成功后在 R2 里应看到：

```text
backups/2026/11/tidewhale-20261122T...Z.dump.age
```

### 6.7 恢复（演练用）

```bash
age -d -i age-key.txt -o tidewhale.dump tidewhale-....dump.age

# 先在一个新 Supabase 项目上演练，不要直接覆盖生产
pg_restore --clean --if-exists --no-owner --no-privileges \
  -d "$SUPABASE_DB_URL" tidewhale.dump
```

恢复会覆盖现有数据；每次迁移前先手动跑一次备份。

---

## 7. 你需要告诉我什么

配好后只需要说：

- 项目 ref / region（例如 `abcdefgh / ap-northeast-1`）
- migration 是否 `db push` 成功
- Google / Resend 是否已配好
- 备份 workflow 是否跑成功

**不要发**：Secret key、数据库密码、Google Client Secret、Resend API Key、age 私钥。

如果某一步卡住，把**报错截图/文字**发我（先确认截图里没有 secret）。

---

## 8. 何时升 Pro

满足任意一条就升级（Billing → Change plan → Pro）：

- 5 个朋友开始把真实自选/提醒放进来；
- 邮件提醒要 24 小时可靠运行；
- 不想依赖每日 GitHub Actions 备份；
- 需要第二个云项目（staging）；
- 需要邮件支持 / 7 天日志。

Pro 是原地升级，不需要迁移数据。

---

## 9. 常见问题

| 问题 | 处理 |
| --- | --- |
| `supabase db push` 连不上 | CLI 3.x 默认操作本地库，云端要加 `--remote`；IPv6 失败时用 Session pooler URL 传给 `--remote=<url>` |
| 注册后没有 profile | 看 Postgres Logs 的 `handle_new_user` 报错；确认迁移已执行 |
| 找不到 anon / service_role | 新版项目用 Publishable key / Secret key；Legacy 里才有旧 key，不需要 |
| 收不到验证邮件 | 检查 Resend 域名验证、SMTP 密码、Supabase Auth Logs；Free 内置 SMTP 只发组织成员 |
| Google 登录报 redirect_uri_mismatch | Google 里填的是 `https://<ref>.supabase.co/auth/v1/callback` |
| 项目一周没动被暂停 | Dashboard → Resume；正式使用前升 Pro |
| 备份 workflow 失败 | 先看 Secrets 是否齐全；本地用同样参数跑 `pg_dump` 验证 |
