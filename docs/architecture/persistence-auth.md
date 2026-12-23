# 用户系统与数据持久化（Phase 0 RFC）

- 状态：Phase 0 已落地（只加基础设施，不改现有页面行为）
- 日期：2026-11-22
- 范围：Supabase Auth / Postgres / RLS / workspace 模型 / 提醒任务 / 分享 / 备份
- 非范围：Phase 1 的登录 UI、API 实现、localStorage 迁移（见文末路线图）

---

## 1. 结论

采用 **Cloudflare Workers（现有 OpenNext 应用）+ Supabase**：

| 能力 | 选型 | 说明 |
| --- | --- | --- |
| 认证 | Supabase Auth | 邮箱密码 + Google；验证、重置、会话、管理台 |
| 主库 | Supabase Postgres（Tokyo） | 用户/工作区/自选/提醒/研究/回测/分享 |
| 数据访问 | Worker BFF `/api/*` → Supabase PostgREST + RLS | 浏览器不直连数据库，不暴露 service key |
| 行情数据 | 不落库 | 继续走 `lib/cache.ts` / Cache API / Yahoo → Nasdaq |
| 文件 | Cloudflare R2 | CSV、回测曲线、分享快照、导出 |
| 提醒 | Cloudflare Cron + 独立 jobs Worker + Postgres RPC | 关页也能触发 |
| 公共缓存 | 内存 LRU → Cache API（可选 KV L2） | 跨 isolate 共享行情/新闻缓存 |
| 后台任务 | Cloudflare Queues + Cron | 提醒通知、新闻抓取、邮件 |
| 分享 | `share_links` token + 只读快照 | 不暴露原表 |

**核心原则：能重新从上游取到的数据不进数据库；用户产生的、丢了会心疼的数据才进数据库。**

---

## 2. 数据归属

| 数据 | 存储 | 原因 |
| --- | --- | --- |
| 报价 / K 线 / 指数 / 板块 / 恐惧贪婪 | 内存 + Cache API | 按秒变化、可重取、体量大 |
| 新闻列表 / 财报 / 13F 原始数据 | 现有服务端缓存 | 公共数据；只存用户收藏/关注 |
| 自选股 / 分组 / 排序 | Postgres | 跨设备、团队共享 |
| 图表偏好 / 指标 / 间隔 / 主题 / 语言 | `user_settings.data` JSONB | 高频小字段，避免频繁迁移 |
| 价格提醒 / 触发记录 | Postgres | 关页也要触发 |
| 研究池 / 回测库 / 预设 / 快照 | Postgres（大对象进 R2） | 用户资产 |
| 回测曲线 / CSV / 分享快照 | R2 | 大对象，不进数据库 |
| 新闻收藏 / 笔记 | Postgres | 个人资产 |
| 头像 | R2 或 Supabase Storage | 小文件 |
| 会话 | Supabase Auth Cookie | 安全边界 |

---

## 3. 目标架构

```text
Browser
  ├─ 未登录：localStorage（匿名可用，不强制登录）
  └─ 已登录：httpOnly Cookie
        │
        ▼
Cloudflare Worker（Next.js / OpenNext）
  ├─ /api/me/*、/api/workspaces/*  ── 用户 JWT ──▶ Supabase PostgREST ── RLS ──▶ Postgres
  ├─ /api/quotes|chart|news ──▶ 内存 LRU → Cache API → Yahoo / Nasdaq
  ├─ Cron + Queue ──▶ 提醒评估 / 通知 / 新闻抓取
  └─ R2 ──▶ CSV / 回测曲线 / 分享快照 / 头像
```

访问约定：

1. 浏览器只带 Cookie 调 Worker，不持有 Supabase Secret key（原 `service_role`）。
2. Worker 用 `@supabase/ssr` 读取用户 JWT，调用 PostgREST 时带 `Authorization`，RLS 生效。
3. 定时任务/管理操作使用 service role，放在独立模块，`import "server-only"` 隔离。
4. 所有用户数据表都带 `workspace_id` 或 `user_id`，服务端查询显式过滤，RLS 兜底。

---

## 4. Workspace 模型

个人用户注册时自动创建一个 **Personal Workspace**，因此“个人版”和“团队版”共用一套模型，不需要以后迁移。

```text
auth.users 1─1 profiles
profiles 1─N workspace_members N─1 workspaces
workspaces 1─N watchlists 1─N watchlist_groups
workspaces 1─N watchlists 1─N watchlist_items
workspaces 1─N research_pools 1─N research_pool_items
workspaces 1─N backtest_presets / backtest_runs / backtest_snapshots
workspaces 1─1 backtest_library
profiles 1─N price_alerts 1─N alert_events
profiles 1─N news_bookmarks
workspaces 1─N share_links
```

角色：

| 角色 | 读 | 改内容 | 管成员 | 删工作区 |
| --- | --- | --- | --- | --- |
| owner | ✅ | ✅ | ✅ | ✅ |
| admin | ✅ | ✅ | ✅（不能动 owner） | ❌ |
| member | ✅ | ✅ | ❌ | ❌ |
| viewer | ✅ | ❌ | ❌ | ❌ |

约束与索引在 `supabase/migrations/20261122000000_init.sql`：

- 每个 workspace 只有一个默认自选列表 / 研究池（partial unique index）。
- `watchlists (id, workspace_id)`、`research_pools (id, workspace_id)` 作为复合外键，保证子表不会跨 workspace。
- 自选股上限 50、分组上限 12、名称 ≤12 字等业务限制仍在应用层（复用现有 `lib/watchlist.ts` 的 sanitize）。
- `version` 字段用于团队协作的乐观锁（Phase 2 的 reorder RPC 会校验）。

---

## 5. RLS 设计

每个用户表都启用 RLS，策略只依赖 `auth.uid()` 与 security-definer 辅助函数：

| 函数 | 用途 |
| --- | --- |
| `is_ws_member(ws)` | 任一成员可读 |
| `can_edit_ws(ws)` | owner / admin / member 可写 |
| `is_ws_admin(ws)` | owner / admin 可管成员与分享 |
| `is_ws_owner(ws)` | 仅 owner 可删工作区 |
| `shares_workspace_with(user)` | 同工作区成员可互相看到显示名 |

为什么用 security definer：避免 RLS 策略递归查询 `workspace_members` 自身。函数内部查询以表 owner 身份执行，`set search_path = public` 防注入。`EXECUTE` 只授予 `authenticated` / `service_role`（见 `20261223181000_function_hardening.sql`），避免 `anon` 直接调用这些 helper。

规则摘要：

- `profiles`：本人可改 `display_name / avatar_url / locale / timezone`；同工作区成员可读（用于成员列表）；`email` 通过列权限禁止本人修改。
- `workspaces`：成员可读；admin 可改；owner 可删。
- `workspace_members` / `workspace_invites`：成员可读；admin 可写。
- `watchlists / watchlist_groups / watchlist_items`：成员可读；owner/admin/member 可写；viewer 只读。
- `research_pools / research_pool_items / backtest_*`：同上。
- `price_alerts / notification_preferences / push_subscriptions / news_bookmarks`：仅本人。
- `alert_events`：本人可读；写入只允许 service role（jobs Worker）。
- `share_links`：成员可读；可写者管理；公开页面用 service role 校验 token 后读取。
- `audit_logs`：admin 可读；本人可插入自己的操作记录。
- `job_runs`：启用 RLS 且无策略，仅 service role 可访问。

**Service role 永远只出现在服务端**；客户端/浏览器不得持有。

---

## 6. 认证与会话

- Supabase Auth，邮箱密码 + Google。
- `@supabase/ssr` 管理 Cookie：`httpOnly + Secure + SameSite=Lax`。
- 服务端每个请求校验用户：优先 `getClaims()` 本地校验（非对称 JWT），需要时再 `getUser()`；不要只信 `getSession()`。
- 开启 refresh token 轮换；支持退出所有设备。
- 注册/登录/重置接口加 Cloudflare Turnstile + WAF 限流。
- 账号删除：`auth.admin.deleteUser` → cascade 删除 profiles/自选/提醒；先转移或删除 workspace；清理 R2 文件；写审计日志。
- 账号导出：`GET /api/me/export` 返回 JSON/CSV。

注册触发器 `handle_new_user()` 自动完成：

1. 建 `profiles`；
2. 建 Personal Workspace；
3. 加 owner membership；
4. 建默认自选列表 / 研究池；
5. 建 `user_settings`、`notification_preferences`、`backtest_library`。

因此 Phase 1 不需要在业务代码里写“注册后初始化”的特殊分支。

---

## 7. 提醒（关页也能触发）

```text
Cloudflare Cron（每分钟）
  → tidewhale-jobs Worker
      ├─ service role 读 active alerts（去重 symbol）
      ├─ service binding 调主 Worker /api/internal/quotes
      ├─ Postgres RPC evaluate_price_alerts(payload)
      │    ├─ 比较 last_checked_price 与现价，判断穿越
      │    ├─ 更新 price_alerts
      │    └─ 插入 alert_events（dedupe_key 唯一）
      └─ 写 Queues
            → Queue Consumer：Resend 邮件 / Web Push
```

关键点：

- **原子性**：比较、更新、插事件放在一个 RPC 里，避免并发重复触发。
- **幂等**：`alert_events.dedupe_key = alert_id + 触发分钟`，唯一索引；Queue 至少一次投递不会重复发信。
- **批量**：所有 active alert 的 symbol 去重，按 60 个一批报价。
- **限流/降级**：Yahoo 限流时走 Nasdaq；提醒量大时再接 Finnhub / Polygon。
- **心跳**：`job_runs` 记录每轮开始/结束；超过 3 分钟没跑就告警。
- **通知偏好**：`notification_preferences` 管邮件/推送/免打扰；邮件带退订 token。
- **邮件优先**：Web Push 在 iOS 需要“添加到主屏幕”，不能作为唯一通道。
- **休市跳过**：按 `lib/session.ts` 的交易时段判断，盘前盘后仍可触发；夜盘无逐笔价格时不触发。

---

## 8. 分享

- `share_links` 只存 `token_hash`（sha256），不存原始 token。
- 公开页 `/s/[token]`：服务端校验 hash + `expires_at` + `revoked_at` → service role 读取资源 → 渲染只读快照。
- 快照放 R2 或 `backtest_snapshots.result`，不直接暴露原表。
- `noindex`、限流、可撤销；分享链接默认需要显式创建。
- 资源类型：`watchlist` / `research_pool` / `backtest` / `report`。
  **状态（2026-11-29）**：`watchlist` / `research_pool` / `backtest` / `report` 四类均已实现（快照冻结 + `/s/<token>`）；`backtest` / `report` 由客户端冻结后提交，服务端只做形状 / 大小校验，不重算。

---

## 9. 区域、语言与合规

### 区域

- 主区域：**Supabase Tokyo（`ap-northeast-1`）**。日韩约 20–50ms，新加坡/泰国/越南约 50–90ms；5 个人用完全够。
- 如果东南亚用户明显增长、延迟成为问题，再加 Singapore 只读副本；第一期不做多区域双写。
- Cloudflare 开启 Smart Placement，让 DB 重的 API 靠近东京。

### 语言

- 现有：`zh-Hans` / `zh-Hant` / `en`。目标用户还需要 `th` / `vi` / `ja` / `ko`。
- 当前 `t()` 缺词条回退顺序：**当前语言 → English → 中文原文**（`pickTranslation`，只对词表/长文命中生效，短语替换仍按当前语言）。
  **现状（2026-11-27）**：已实现；三本词典目前零缺口，回退主要给后续 TH/VI/JA/KO 用。
- 优先翻译：登录/注册/重置、导航、自选股、提醒、设置；营销页与新闻翻译后续补。
- 服务端错误文本目前是中文；Phase 1 起 API 返回稳定错误码，前端按 `t()` 展示。

### 合规（非法律意见）

- 新加坡 PDPA、泰国 PDPA、越南 Decree 13、日本 APPI、韩国 PIPA。
- 必须：隐私政策、服务条款、注册同意记录、数据导出/删除、DPA（Supabase/Resend）、最小化数据。
- 不存券商账户、持仓、身份证件；只存邮箱、显示名、偏好、自选、提醒。
- 18+ 声明 + 投资免责声明；安全事件响应流程。

---

## 10. Free vs Pro 与备份

### 当前决定

- 开发 + 5 个朋友试跑：**先用 Free**。
- 真实数据开始依赖 / 邮件提醒上线前：升 **Pro（$25/月）**。
- 升级原地完成，不迁移架构。

### Free 必须补的三件事

1. **Resend SMTP**：内置 SMTP 只发组织成员、约 2 封/小时；配 Resend 后 30 封/小时起，可调。
2. **备份**：Free 没有自动备份。仓库里已有 `.github/workflows/backup-supabase.yml`（每天 `pg_dump` → `age` 加密 → R2），启用步骤见该文件顶部注释与 `docs/operations/supabase-field-notes.md`。
3. **暂停预案**：Free 项目约 7 天低活跃会暂停；1 年内可在 Dashboard Resume。提醒 Cron 会保持活跃，但不能当作 SLA；加 `/api/health` 告警。

### Pro 买的是什么

- 自动每日备份（7 天）、项目不暂停、8GB 库、250GB 出站、100GB 文件、邮件支持、7 天日志。
- **不包含** PITR（约 $100/月）、只读副本、Log Drains；5 个人都不需要。

### 备份策略

- 每日 custom-format dump，`age` 公钥加密，上传 R2 `backups/YYYY/MM/`。
- R2 生命周期：90 天后自动删除。
- 每季度做一次恢复演练；恢复步骤见 `docs/operations/supabase-setup.md`。
- GitHub Secrets：`SUPABASE_DB_HOST/USER/PASSWORD/NAME`、`R2_ACCOUNT_ID`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`、`AGE_PUBLIC_KEY`。
- `age` 私钥离线保存，不入库、不进 GitHub。

---

## 11. 环境变量与 feature flag

Phase 0 不接入运行时，只写样例：

```bash
AUTH_ENABLED=0                 # 0 = 保持现状；1 = Phase 1 打开登录入口
SUPABASE_URL=                  # https://<ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=      # sb_publishable_...；服务端 createServerClient 用
SUPABASE_SECRET_KEY=           # sb_secret_...；仅 jobs/admin，绝不下发浏览器
SUPABASE_DB_URL=               # session pooler，本地迁移/备份用
```

约定：

- `AUTH_ENABLED=0` 时，所有现有页面、API、localStorage 行为不变。
- Secret key（原 `service_role`）只允许被 `lib/db/admin.ts`（Phase 1 新建）引用，并加 `import "server-only"`。
- Worker 生产密钥用 `wrangler secret put`；本地放 `.env.local` / `.dev.vars`，不提交。

---

## 12. 路线图

编号与 `docs/operations/supabase-field-notes.md` §10 保持一致（本文旧版曾把团队排在提醒之前，已废弃）。

| 阶段 | 内容 | 状态 |
| --- | --- | --- |
| Phase 0 | schema/RLS/迁移、RFC、API 契约、配置手册、备份 workflow、env 样例 | ✅ 已完成（`b24f171` / `100ddb9`） |
| Phase 1a | Auth UI、个人 workspace、登录 / 注册 / Google / 重置密码、账号菜单 | ✅ 已完成（`d6ad8d1`） |
| Phase 1b | 自选股 + 分组 + 排序按账号云同步、并发串行化 | ✅ 已完成（`fe77bec` / `b6658ec`） |
| Phase 1c | `user_settings` 图表设置、`price_alerts` 提醒、研究池、回测库 / 快照、多自选列表 UI | ✅ 已完成（5/5） |
| Phase 2 | 服务端提醒：jobs Worker + Cron + `evaluate_price_alerts` RPC + Resend + `job_runs` 心跳 | ✅ 已完成（Web Push 可选，未做） |
| Phase 3 | 团队邀请 / 角色、分享链接、审计 UI、Turnstile、自定义域名 | ✅ 大部分已完成（团队邀请 / 角色、四类分享、审计 UI、Turnstile、自定义域名 `offlineinvest.com` 已上线）；⬜ 剩余 TH/VI/JA/KO 多语言与 Web Push |

---

## 13. 风险与缓解

| 风险 | 缓解 |
| --- | --- |
| RLS 策略写错导致越权 | 两用户集成测试；所有查询显式带 workspace/user 过滤；service role 隔离 |
| Free 项目暂停 | 提醒 Cron 保持活跃 + 健康检查；正式使用前升 Pro |
| 无自动备份 | GitHub Actions 每日 dump 到 R2 + 季度恢复演练 |
| Supabase 区域延迟 | Tokyo + Smart Placement；东南亚增长后加 Singapore 只读副本 |
| 邮件送达率 | Resend + SPF/DKIM/DMARC；退订链接；避免营销内容混入 |
| 团队并发覆盖 | `version` 乐观锁 + RPC 原子重排；冲突返回 409 |
| 供应商锁定 | 标准 Postgres + SQL 迁移在仓库；repository 层隔离 SDK |
| 市场数据条款 | 只做缓存，不转售/批量归档原始行情 |

---

## 14. 参考

- [Supabase Pricing](https://supabase.com/pricing)
- [Project Pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
- [Backups](https://supabase.com/docs/guides/platform/backups)
- [Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- 本仓库：`supabase/migrations/20261122000000_init.sql`、`docs/architecture/api-contract.md`、`docs/operations/supabase-setup.md`
