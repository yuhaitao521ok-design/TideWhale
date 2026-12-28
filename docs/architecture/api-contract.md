# API 契约

本文定义 `/api/*` 的契约。**注意区分"设计稿"与"已实现"**——第 0 节列出了当前未实现的端点，
不要照着它们写客户端。

---

## 0. 现状速查（写客户端前必看）

已实现并稳定使用的接口（与 `app/api/**/route.ts` 一一对应，共 44 个）：

```
公共行情   GET /api/quotes  /api/batch-chart  /api/chart  /api/news  /api/indices
           GET /api/markets  /api/fundamentals  /api/search  /api/fear-greed  /api/config
           GET /api/earnings/calendar  /api/earnings/detail
           GET /api/institutions/13f  /api/institutions/ownership  /api/institutions/correlation
           GET /api/insight                  （启用登录时需登录；每用户 10 分钟 6 次；可选 model）
           GET /api/ai/models                （AI 解读可选模型与可用状态，不耗模型额度）
认证       POST /api/auth/login  signup  logout  forgot  update-password
           GET  /api/auth/session  /api/auth/google
账号数据   GET/PATCH        /api/me/settings
           GET/PUT          /api/me/watchlist        （Personal 默认列表，原子替换）
           GET/POST/PATCH/DELETE /api/me/watchlists  （多列表 CRUD）
           GET/PUT          /api/me/alerts  /api/me/notification-preferences
           GET/PUT          /api/me/research-pool  /api/me/backtest-snapshots
           GET/PATCH        /api/me/backtest-library
           GET/POST/DELETE  /api/me/share-links
           GET              /api/me/workspaces
团队       GET   /api/workspaces/[id]/team
           PATCH/DELETE /api/workspaces/[id]/members
           POST/DELETE  /api/workspaces/[id]/invites
           GET/POST     /api/invites/[token]
内部       GET  /api/internal/quotes              （X-Internal-Token）
后台       GET  /api/admin/overview  /api/admin/users  /api/admin/users/[id]
           GET  /api/admin/insights?days=7|30|90
           POST/DELETE /api/admin/roles
           POST/DELETE /api/admin/users/ban
系统       GET  /api/health   POST /api/unsubscribe
```

**尚未实现（下面章节里带 ⛔ 的表格）**：

| 端点 | 现状 / 替代方案 | 备注 |
| --- | --- | --- |
| `GET /api/me`、`PATCH /api/me` | 没有独立路由；`displayName`/`locale` 可直接读 `/api/auth/session` 与 `profiles` 表 | 需要改昵称/头像时再实现 |
| `GET /api/me/export` | 未实现。导出能力目前只有 Supabase 侧备份（`.github/workflows/backup-supabase.yml`） | 面向 GDPR 时优先做 |
| `DELETE /api/me` | 未实现（删账号目前只能用 Supabase 后台或 service role 脚本） | 同上 |
| `PUT /api/me/settings`（全量替换） | 未实现；用 `PATCH` 按 section 合并 | 有意不做，减少覆盖冲突 |
| `GET/POST /api/workspaces`、`GET/PATCH/DELETE /api/workspaces/:id` | 未实现；工作区靠 `GET /api/me/workspaces` 读取，创建/改名暂无入口 | 多人协作才需要 |
| 自选股「分组」CRUD / 原子重排 | 列表级 CRUD 已有（`/api/me/watchlists`）；分组仍随 `PUT /api/me/watchlist` 整体替换，没有独立的分组接口 | 与工作区分组重叠，需先定产品 |
| `POST /api/internal/alerts/evaluate` | 未实现；jobs Worker 直接调 `evaluate_price_alerts` RPC | 不需要 HTTP 中转 |

维护约定：**实现了就把对应行从这张表删掉**，并在下方章节写上"已实现"与验证方式；
不要长期保留"计划中"却不排期的条目。改动路由后请回来核对这张清单
（当前清单由 `app/api/**/route.ts` 的 `export async function <METHOD>` 汇总而来）。

---

## 1. 通用约定

- 全部走 HTTPS，JSON 请求/响应（CSV 导出除外）。
- 认证：Supabase Auth Cookie（httpOnly）。服务端 `requireUser()` 校验，缺失/过期返回 401。
- 所有写操作校验 `Origin`，并复用现有 sanitize 纯函数做输入收敛。
- 响应错误沿用现有风格，并增加稳定 `code`：

```json
{ "error": "自选股名称已存在", "code": "watchlist_name_conflict" }
```

| 状态码 | 场景 |
| --- | --- |
| 400 | 参数格式错误 |
| 401 | 未登录 / 会话过期 |
| 403 | 不是工作区成员或角色不足 |
| 404 | 资源不存在或无权查看 |
| 409 | 版本冲突 / 名称冲突 / 邀请已接受 |
| 422 | 业务校验失败（上限、非法代码） |
| 429 | 限流 / 配额 |
| 500 | 未预期错误 |

- 分页：`?limit=50&cursor=<opaque>`，返回 `{ data, nextCursor }`；默认 limit 50，最大 100。
- 时间：ISO 8601 UTC；前端按 `profiles.timezone` 展示。
- 金额/比例：数据库 `numeric`，JSON 用 number；价格保留 6 位小数，百分比 2 位。
- 幂等：写操作支持 `Idempotency-Key`（创建类接口），重复 key 返回首次结果。
- 版本冲突：资源带 `version`；更新/重排需传 `expectedVersion`，冲突返回 409。

---

## 2. 认证

Supabase Auth 由服务端代理，浏览器不直接持有 Supabase key。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/auth/signup` | 邮箱密码注册；触发确认邮件 |
| POST | `/api/auth/login` | 邮箱密码登录，写 Cookie |
| POST | `/api/auth/logout` | 清除会话 |
| POST | `/api/auth/forgot` | 发送重置邮件 |
| POST | `/api/auth/update-password` | 用 token 设置新密码 |
| GET | `/auth/callback` | Google OAuth / 邮件链接回调，换 session |
| GET | `/api/auth/session` | 返回当前用户与工作区列表（前端启动用） |

```json
// GET /api/auth/session
{
  "user": { "id": "uuid", "email": "a@b.com", "displayName": "Alex", "locale": "en" },
  "workspaces": [
    { "id": "uuid", "name": "Personal", "role": "owner", "plan": "free" }
  ],
  "activeWorkspaceId": "uuid"
}
```

---

## 3. 当前用户

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me` | profile + settings + notification preferences |
| PATCH | `/api/me` | 改 displayName / avatarUrl / locale / timezone |
| GET | `/api/me/settings` | 返回 `{ version, data }` |
| PUT | `/api/me/settings` | 全量替换 JSONB；带 `expectedVersion` |
| PATCH | `/api/me/settings` | 合并顶层 key（推荐，减少覆盖冲突） |
| GET | `/api/me/export` | ZIP/JSON 导出（异步任务，返回下载 URL） |
| DELETE | `/api/me` | 删除账号；需二次确认 + 重新验证 |

> ⛔ **未实现**：`GET/PATCH/DELETE /api/me`、`GET /api/me/export` —— 现状与替代方案见 [§0 现状速查](#0-现状速查写客户端前必看)。已落地的是 `GET/PATCH /api/me/settings`（见下）与通知偏好接口。

`settings.data` 建议结构（与现有 localStorage 对齐）：

```json
{
  "chart": { "range": "1M", "mode": "line", "intervals": {}, "indicators": [] },
  "watchlist": { "sort": "manual", "layout": "scroll", "collapsed": {} },
  "ui": { "navStyle": "crystal" }
}
```

#### 已实现（Phase 1c）：`GET` / `PATCH /api/me/settings`

Phase 1c 先只落地图表设置一个分区，`PUT`（全量替换）**有意不做**（`PATCH` 按 section 合并能减少覆盖冲突，见 §0）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/settings` | `{ settings: { version, data } }`；迁移尚未应用时返回 501 `settings_unavailable`（前端静默跳过） |
| PATCH | `/api/me/settings` | `{ sections: { chart: { updatedAt, value }, appearance: { updatedAt, value } }, expectedVersion? }`，服务端按 section 合并 |

- `data` 接受两个分区：
  - `chart`：`{ range, mode, intervals, indicators }`；
  - `appearance`（后台 `/admin` 外观）：`{ shared, light, dark }`，每项是 `{ page, card, accent }` 或 `null`（`null` = 跟随站点）；`shared` 亮暗共用，`light` / `dark` 单独覆盖。
  - 服务端用与前端相同的 `lib/user-settings.ts` / `lib/admin-appearance.ts` 再 sanitize 一次（非 hex、缺色槽的那一格直接丢弃）。
- `updatedAt` 是 epoch 毫秒，客户端据此决定云端/本地谁赢；相同时间戳不写回，避免两台设备来回覆盖。
- 版本冲突：409 + `code: "version_conflict"`，并带回最新 `settings`。
- 体积上限：单个 section 序列化后超过 16KB 返回 400 `settings_too_large`。
- RPC：`get_my_settings()`、`patch_my_settings(p_sections, p_expected_version)`，均 `SECURITY INVOKER`，RLS 仍然生效。

#### 已实现（Phase 2c）：`GET` / `PUT /api/me/notification-preferences`

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/notification-preferences` | `{ preferences: { emailEnabled, pushEnabled, quietHoursStart, quietHoursEnd, timezone } }`；没有行时返回默认（邮件开 / 推送关 / 无免打扰 / `Asia/Singapore`） |
| PUT | `/api/me/notification-preferences` | 全量替换 5 个字段；免打扰必须两端齐全且不同（否则视为关闭）；时区非法回默认；`emailEnabled` / `pushEnabled` 非布尔 → 400 `invalid_preferences` |

- 每用户一行，RLS 只允许本人读写；注册触发器已建默认行，缺失时按默认值返回。
- 邮件退订见 §9「邮件退订」。
- 前端入口（Phase 3）：价格提醒面板底部「通知设置」——邮件开关、免打扰时间（保存时自动写入浏览器时区），并显示「免打扰生效中」。

---

## 4. 工作区与成员

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/workspaces` | 登录 | 我加入的工作区 |
| POST | `/api/workspaces` | 登录 | `{ name }` → RPC `create_workspace` |
| GET | `/api/workspaces/:id` | 成员 | 工作区详情 + 我的角色 |
| PATCH | `/api/workspaces/:id` | admin | 改名 / slug |
| DELETE | `/api/workspaces/:id` | owner | 软删 30 天后清理 |
| GET | `/api/workspaces/:id/members` | 成员 | 成员列表（id/name/avatar/role） |
| PATCH | `/api/workspaces/:id/members/:userId` | admin | 改角色；不能动 owner，至少保留一个 owner |
| DELETE | `/api/workspaces/:id/members/:userId` | admin | 移除成员；不能移除 owner |
| POST | `/api/workspaces/:id/invites` | admin | `{ email, role }` 发邀请 |
| GET | `/api/workspaces/:id/invites` | admin | 待接受邀请 |
| DELETE | `/api/workspaces/:id/invites/:inviteId` | admin | 撤销 |
| POST | `/api/invites/:token/accept` | 登录 | RPC `accept_workspace_invite`（先校验邮箱） |

> ⛔ **未实现**：`GET/POST /api/workspaces`、`GET/PATCH/DELETE /api/workspaces/:id` —— 见 [§0 现状速查](#0-现状速查写客户端前必看)。已落地的是 `GET /api/me/workspaces` 与 `/api/workspaces/[id]/team|members|invites`（见下）。

邀请规则：

- 只存 token hash；邮件里是原始 token。
- 7 天过期；接受时邮箱必须与登录账号一致。
- 已有成员重复接受 → 幂等返回 workspaceId。
- 邀请/角色变更写 `audit_logs`。

#### 已实现（Phase 3）：团队邀请 / 角色 / 审计

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/me/workspaces` | 登录 | `{ workspaces: [{ id, name, role, isOwner, memberCount, personal, createdAt }] }`；个人工作区排在最前 |
| GET | `/api/workspaces/:id/team` | 成员 | 面板聚合：`workspace / role / canManage / members / invites / audit`；`invites` 与 `audit` 仅 admin+ 返回 |
| POST | `/api/workspaces/:id/invites` | admin+ | `{ email, role: admin\|member\|viewer, expiresInDays? }` → 201 `{ invite: { id, email, role, expiresAt, url, emailSent } }`；token 只出现一次 |
| DELETE | `/api/workspaces/:id/invites?id=` | admin+ | 撤销待接受邀请（删除待接受行，旧链接立即失效） |
| PATCH | `/api/workspaces/:id/members` | admin+ | `{ userId, role }` 改角色；`owner` 只能由 owner 授予 / 收回 |
| DELETE | `/api/workspaces/:id/members?userId=` | admin+ | 移除成员（owner 需先转让所有权） |
| GET | `/api/invites/:token` | 公开 | 预览：`workspaceName / email（脱敏）/ role / status / expiresAt`；service role 读，`no-store` |
| POST | `/api/invites/:token` | 登录 | RPC `accept_workspace_invite` → `{ workspaceId }`；邮箱不符 403、过期 410、无效 404 |
| GET | `/invite/:token` | 公开页 | 预览 + 一键接受；未登录时跳 `/login?next=/invite/:token`，`noindex` |

- 邀请 token 与分享链接同一套规则：32 字节随机 → `sha256` 存库，原始 token 只在创建响应出现一次；默认 **7 天**，可调 1–30 天。
- 同一邮箱重复邀请会**轮换** token（先删待接受行再插入），旧链接自动失效，不会堆积多条。
- 接受时 RPC 校验 `expires_at`、`accepted_at` 与 `profiles.email`，链接泄露也无法被其他账号兑换。
- 角色边界由 RLS + `protect_workspace_owner` 触发器双重保证：admin 不能动 owner，owner 退出前必须转让；API 把触发器消息映射为 403 / 409，而不是 500。
- 审计 action：`invite.created` / `invite.revoked` / `invite.accepted` / `member.role_changed` / `member.removed`；写入 best-effort，失败不影响主流程。
- 非管理员拿到的成员邮箱是脱敏的（`a***@domain`）；管理员可见完整邮箱，便于识别成员。
- 创建邀请时若配置了 `RESEND_API_KEY` + `ALERT_EMAIL_FROM`，会 best-effort 发送双语邀请邮件（发信失败不影响邀请落地，响应里 `emailSent: false`，前端退回复制链接）。

---

## 5. 自选股 / 分组 / 列表

自选列表属于 workspace；个人用户只有一个 Personal Workspace，但可以建多个列表。

#### 已实现（Phase 3）：按工作区读写自选股

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/watchlists?workspaceId=` | 指定工作区的列表元数据（缺省仍是个人工作区） |
| GET | `/api/me/watchlist?workspaceId=` | 指定工作区的默认（或第一个）列表内容；无列表时 `watchlist: null` |
| GET | `/api/me/watchlist?listId=` | 单列表内容（listId 已隐含工作区，RLS 校验） |
| PUT | `/api/me/watchlist` | 原子替换 `replace_my_watchlist`（按列表校验版本；RLS 校验可编辑） |
| POST | `/api/me/watchlists` | `{ name, workspaceId? }` → `create_workspace_watchlist` |
| PATCH | `/api/me/watchlists` | `{ id, name, workspaceId? }` → `rename_workspace_watchlist` |
| DELETE | `/api/me/watchlists?id=&workspaceId=` | `delete_workspace_watchlist` |

- 新 RPC（`20261128120000_workspace_watchlists.sql`）：`get_workspace_watchlist(s)` / `create_workspace_watchlist` / `rename_workspace_watchlist` / `delete_workspace_watchlist`，全部 `SECURITY INVOKER`：先 `is_ws_member` 再 `can_edit_ws`，把 RLS 的静默过滤变成明确的 `workspace_not_found`（404）与 `forbidden`（403）。
- `viewer` 可读不可写：写接口 403，前端同时隐藏列表增删改与加标的入口。
- 前端把选择存在 `data-insider.active-workspace.v1`；**切换工作区会整页重载**，避免 A 工作区的同步状态写进 B（`cloudListId` / 版本号 / 每列表缓存都绑定在单个列表上）。
- 首次登录的「本地列表导入云端」只在个人工作区执行，绝不把个人列表灌进团队工作区。
- 迁移执行：`node scripts/db-sql.mjs supabase/migrations/xxx.sql`（用 `.env.local` 的 `SUPABASE_DB_URL`，事务包装）。

研究池 / 回测数据同样支持 `workspaceId`（`20261128130000` 研究池与回测库、`20261128140000` 对比快照）：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET / PUT | `/api/me/research-pool[?workspaceId=]` | `get_workspace_research_pool` / `replace_workspace_research_pool` |
| GET / PATCH | `/api/me/backtest-library[?workspaceId=]` | `get_workspace_backtest_library` / `replace_workspace_backtest_library` |
| GET / PUT | `/api/me/backtest-snapshots[?workspaceId=]` | `get_workspace_backtest_snapshots` / `replace_workspace_backtest_snapshots` |

- 同样是 `SECURITY INVOKER`：`workspace_not_found` → 404，`forbidden` → 403；`viewer` 只读。
- **团队工作区不读写本地缓存**：个人缓存（研究池 / 回测库 / 快照）只服务个人工作区，避免把个人数据灌进共享池，也避免团队数据留在本地。
- 回测对比快照在工作区内**仍按用户隔离**（`user_id`）：同事看不到彼此的对比曲线，只共享「所属工作区」这一层。

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/workspaces/:ws/watchlists` | 成员 | 列表 + 每个列表的 items（可选 `?include=items`） |
| POST | `/api/workspaces/:ws/watchlists` | member+ | `{ name }` |
| PATCH | `/api/workspaces/:ws/watchlists/:id` | member+ | 改名 / 设为默认 / 排序 |
| DELETE | `/api/workspaces/:ws/watchlists/:id` | member+ | 不能删最后一个默认列表 |
| POST | `/api/workspaces/:ws/watchlists/:id/items` | member+ | `{ symbol, groupId? }` |
| DELETE | `/api/workspaces/:ws/watchlists/:id/items/:symbol` | member+ | 移除 |
| PATCH | `/api/workspaces/:ws/watchlists/:id/items/:symbol` | member+ | 改 group / note |
| POST | `/api/workspaces/:ws/watchlists/:id/reorder` | member+ | 原子重排 items / groups |

重排请求（乐观锁）：

```json
{
  "expectedVersion": 7,
  "itemOrder": ["uuid-a", "uuid-b", "uuid-c"],
  "groupOrder": ["uuid-g1", "uuid-g2"]
}
```

- 服务端在事务/RPC 中校验 `version`，成功 `version += 1`；失败 409 并返回最新状态。
- 上限：每列表 50 只、每工作区 12 个分组、分组名 ≤12 字；复用 `lib/watchlist.ts` 的 `sanitize`。
- 符号格式沿用 `^[A-Z0-9.^=-]{1,12}$`，服务端再次校验。

### 5.1 已实现（Phase 1b）：`/api/me/watchlist`

Phase 1b 只落地了「当前用户 Personal Workspace 的默认列表」这一最小闭环：**列表级 CRUD 已由 `/api/me/watchlists` 提供**（GET/POST/PATCH/DELETE，见 §0），但**分组（group）仍随 `PUT /api/me/watchlist` 整体替换**，没有独立的分组接口（⛔，与工作区分组重叠，需先定产品）。实际可用的是：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/watchlist` | 返回 `{ watchlist }`；未登录 401，`AUTH_ENABLED=0` 时 404 `auth_disabled` |
| PUT | `/api/me/watchlist` | 原子替换分组与标的，带 `expectedVersion` |

PUT body：

```json
{
  "listId": "uuid",
  "expectedVersion": 3,
  "groups": [{ "id": "uuid", "name": "Tech", "sortOrder": 0 }],
  "items": [{ "symbol": "AAPL", "groupId": "uuid|null", "sortOrder": 0 }]
}
```

- 版本冲突：`409` + `code: "version_conflict"`，响应里直接带回最新 `watchlist`，前端可立即重试。
- 参数非法 / 超上限：`400` + `code: "invalid_watchlist"`；跨站请求：`403` + `code: "invalid_origin"`。
- 服务端走 RPC（`supabase/migrations/20261122130000_watchlist_sync.sql`）：`get_my_watchlist()`、`replace_my_watchlist(p_list_id, p_expected_version, p_groups, p_items)`、`watchlist_payload(list_id)`，全部 `SECURITY INVOKER`，RLS 仍然生效。
- 响应结构：

```json
{
  "workspaceId": "uuid",
  "watchlist": {
    "id": "uuid",
    "name": "My Watchlist",
    "version": 4,
    "items": [{ "symbol": "AAPL", "groupId": null, "sortOrder": 0 }],
    "groups": [{ "id": "uuid", "name": "Tech", "sortOrder": 0 }]
  }
}
```

#### 已实现（Phase 1c）：多列表元数据、CRUD 与切换 UI

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/watchlists` | `{ workspaceId, lists: [{ id, name, isDefault, version, itemCount, groupCount }] }`；迁移未应用时 501 `watchlists_unavailable` |
| POST | `/api/me/watchlists` | `{ name }` → 201 `{ id, workspaceId, lists }`；重名 409 `watchlist_name_conflict`，满 6 个 422 `too_many_watchlists` |
| PATCH | `/api/me/watchlists` | `{ id, name }` → `{ workspaceId, lists }`；不存在 404 `watchlist_not_found` |
| DELETE | `/api/me/watchlists?id=<uuid>` | → `{ workspaceId, lists }`；删最后一个 422 `cannot_delete_last_list`，删除默认列表时自动把最早的剩余列表设为默认 |

- 列表名 1–20 字（`sanitizeWatchlistName` + SQL 双重校验），每个工作区最多 **6** 个列表。
- 列表内容仍走 `GET /api/me/watchlist?listId=<uuid>` 与 `PUT /api/me/watchlist`（body 带 `listId`）；不带 `listId` 时行为与 Phase 1b 完全一致（默认列表）。
- `409 version_conflict` 现在返回**同一个 `listId`** 的最新内容（此前固定回默认列表，多列表下会拿错数据）。
- RPC（`20261123160000_watchlist_lists.sql`）：`watchlist_summaries` / `watchlists_payload` / `get_my_watchlists` / `create_my_watchlist` / `rename_my_watchlist` / `delete_my_watchlist`，均 `SECURITY INVOKER`。
- Dashboard 已接入：登录后自选股面板顶部显示列表 tab（≤6 个），点击切换、双击或点铅笔改名、垃圾桶删除（至少保留一个）；选中的列表按账号记在 `localStorage`（`data-insider:user:<id>:watchlist:active`），换设备回落到默认列表。
- 切换 / 新建前会先把当前列表 800ms 防抖中的改动落库（最多等约 2 秒）；排空失败则中止操作并提示，避免把旧列表的改动写到新列表上。
- 未登录仍是单列表，行为与 Phase 1b 完全一致（不显示列表 tab）。

---

## 6. 价格提醒

提醒默认个人，不随 workspace 共享；`workspaceId` 只用于上下文。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/alerts` | `?status=active\|triggered\|paused` |
| POST | `/api/me/alerts` | `{ symbol, direction, targetPrice, note?, workspaceId? }` |
| PATCH | `/api/me/alerts/:id` | 改目标价 / 状态 / 备注 |
| DELETE | `/api/me/alerts/:id` | 删除 |
| GET | `/api/me/alerts/events` | 触发记录，分页 |
| GET | `/api/me/notification-preferences` | 邮件 / 推送 / 免打扰 |
| PUT | `/api/me/notification-preferences` | 更新 |
| POST | `/api/me/push-subscriptions` | 浏览器 Push 订阅 |
| DELETE | `/api/me/push-subscriptions/:id` | 取消订阅 |

创建：

```json
{
  "symbol": "AAPL",
  "direction": "above",
  "targetPrice": 250.5,
  "note": "突破前高",
  "workspaceId": "uuid"
}
```

服务端行为：

- 校验方向、正数价格、代码格式、每用户 active 上限（建议 100）。
- 插入时 `last_checked_price = null`，首轮评估只记录现价，不触发（避免刚创建就误报）。
- 触发由 jobs Worker 写 `alert_events`；`dedupe_key = alert_id + 触发分钟`。
- 通知渠道由 `notification_preferences` 决定；邮件带退订 token。

#### 已实现（Phase 1c）：`GET` / `PUT /api/me/alerts`

Phase 1c 先落地「提醒定义 + 触发状态」的整表同步；逐条 CRUD（`/api/me/alerts/:id`）与服务端评估留到 Phase 2：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/alerts` | `{ alerts: CloudAlert[] }`；迁移未应用时 501 `alerts_unavailable`（前端静默跳过） |
| PUT | `/api/me/alerts` | `{ alerts }` 全量替换：删除缺失项（级联删 `alert_events`），按 `id` upsert |

- `CloudAlert = { id(uuid), symbol, direction, targetPrice, status, triggeredAt, triggeredPrice, createdAt }`；前端旧 id（base36）首次同步时映射为 uuid。
- 上限 30 条、序列化 16KB；非法 uuid / symbol / 方向 / 价格 → 400 `invalid_alerts`。
- RPC：`get_my_alerts()`、`replace_my_alerts(p_alerts)`，`SECURITY INVOKER`；`on conflict ... where user_id = auth.uid()` 防止跨账号覆盖。
- 冲突策略：全量替换（last-write-wins）。`last_checked_price` / `last_checked_at` 由 Phase 2 的 jobs Worker 维护，本阶段不写。
- 客户端合并：同 `symbol + direction + price` 视为同一条，云端优先（带触发状态），本地独有的提醒追加后统一上行。

---

## 7. 研究与回测

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| GET | `/api/workspaces/:ws/research-pools` | 成员 | 研究池 + items |
| POST | `/api/workspaces/:ws/research-pools` | member+ | 新建 |
| PATCH | `/api/workspaces/:ws/research-pools/:id` | member+ | 改名 / 排序 |
| DELETE | `/api/workspaces/:ws/research-pools/:id` | member+ | 删除 |
| POST | `/api/workspaces/:ws/research-pools/:id/items` | member+ | 增删标的 |
| GET | `/api/workspaces/:ws/backtest/presets` | 成员 | 预设列表 |
| POST | `/api/workspaces/:ws/backtest/presets` | member+ | 保存策略参数 |
| PATCH | `/api/workspaces/:ws/backtest/presets/:id` | member+ | 更新 |
| DELETE | `/api/workspaces/:ws/backtest/presets/:id` | member+ | 删除 |
| GET | `/api/workspaces/:ws/backtest/library` | 成员 | v2 标的库 JSON |
| PUT | `/api/workspaces/:ws/backtest/library` | member+ | 带 expectedVersion |
| POST | `/api/workspaces/:ws/backtest/runs` | member+ | 保存一次回测摘要 |
| GET | `/api/workspaces/:ws/backtest/runs` | 成员 | 历史 |
| GET | `/api/workspaces/:ws/backtest/snapshots` | 成员 | 对比快照 |
| POST | `/api/workspaces/:ws/backtest/snapshots` | member+ | 保存快照 |

大对象规则：

- `backtest_runs.summary` 只存指标与元数据；净值曲线 / 逐笔交易降采样后写 R2，`artifact_key` 指向对象。
- 分享 / 回放从 R2 读取，按需签名 URL（有效期 5 分钟）。
- 回测计算仍在浏览器完成（`lib/backtest.ts`），服务端只存输入与摘要。

#### 已实现（Phase 1c）：回测库与快照同步

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/backtest-library` | `{ library: { version, data } }`；`data` 是 v2 标的库 `{ symbols, groups, assignment, weights }` |
| PATCH | `/api/me/backtest-library` | `{ data, expectedVersion }`；服务端用 `sanitizeLibrary` 再清洗，32KB 上限，冲突 409 |
| GET | `/api/me/backtest-snapshots` | `{ snapshots: [{ id, label, result, createdAt }] }` |
| PUT | `/api/me/backtest-snapshots` | `{ snapshots }` 全量替换（≤6 组、≤512KB），按 id upsert，删除缺失项 |

- RPC（`20261123140000_backtest_sync.sql`）：`my_workspace_id()`（个人 workspace，owner 优先、成员兜底）、`get_my_backtest_library()` / `replace_my_backtest_library(p_data, p_expected_version)`、`get_my_backtest_snapshots()` / `replace_my_backtest_snapshots(p_snapshots)`，均 `SECURITY INVOKER`。
- 快照的 `result` 里放 `{ symbol, range, interval, params, equity, stats, createdAt }`，`name` 列存展示名 `label`；本地旧 id（`<epoch>-<symbol>`）首次同步映射为 uuid。
- 迁移未应用时两个路由都返回 501，前端静默跳过。
- 冲突策略：标的库用 `version` 乐观锁（409 时前端应用服务端最新值）；快照整表替换（last-write-wins），同 `symbol + label + createdAt` 视为同一组、云端优先。

---

#### 已实现（Phase 1c）：研究池同步

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/me/research-pool` | `{ pool: { id, name, version, symbols } }`；迁移未应用时 501 `research_pool_unavailable`（前端静默跳过） |
| PUT | `/api/me/research-pool` | `{ symbols, expectedVersion? }` 原子替换标的与顺序；≤100 只、8KB，冲突 409 带回最新 `pool` |

- 只同步当前 Personal Workspace 的默认研究池（`research_pools.is_default` + `research_pool_items.symbol`），多研究池与切换 UI 留给 Phase 3。
- RPC（`20261123150000_research_pool_sync.sql`）：`research_pool_payload(pool_id)`、`get_my_research_pool()`、`replace_my_research_pool(p_symbols, p_expected_version)`，均 `SECURITY INVOKER`，RLS 仍然生效。
- 符号沿用 `^[A-Z0-9.^=-]{1,12}$`；服务端先整体校验再删除旧行，非法 payload 不会清空已有研究池；重复符号按首次出现去重，顺序即展示顺序。
- 冲突策略：`version` 乐观锁（409 时前端直接应用服务端最新值）。首次登录时云端有标的以云端为准（尊重另一台设备的删除）；云端为空则以该账号缓存为准（空缓存也权威），只有从未登录过该账号的设备才导入匿名本地列表。

---

## 8. 分享

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| POST | `/api/workspaces/:ws/share-links` | member+ | `{ resourceType, resourceId, expiresInDays }`，返回一次原始 token |
| GET | `/api/workspaces/:ws/share-links` | 成员 | 已创建的链接（不含 token） |
| DELETE | `/api/workspaces/:ws/share-links/:id` | member+ | 撤销 |
| GET | `/s/:token` | 公开 | 只读页面；服务端校验后渲染 |

安全：

- 只存 `sha256(token)`；原始 token 只在创建响应出现一次。
- 校验 `expires_at` / `revoked_at`；公开页 `noindex`。
- 公开页用 service role 读快照，不暴露原表；限流防爬。

#### 已实现（Phase 3）：只读分享（watchlist / research_pool）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/me/share-links` | `{ resourceType: "watchlist" \| "research_pool", resourceId?, expiresInDays? }` → 201 `{ link: { id, url, token, expiresAt, title } }`；token 只在此响应出现一次 |
| GET | `/api/me/share-links` | 当前用户创建的链接（不含 token）：`id / resourceType / resourceId / expiresAt / revokedAt / viewCount / createdAt / title` |
| DELETE | `/api/me/share-links?id=` | 撤销（写 `revoked_at`），链接立即失效 |
| GET | `/s/<token>` | 公开只读页：`sha256(token)` 查 `share_links`（service role），渲染冻结的 `snapshot`；`noindex` |

- 快照在创建时冻结（`share_links.snapshot`），之后改列表 / 删列表都不影响已发出的链接。
- 列表接口**永不返回 URL**（数据库只存 `sha256(token)`）。需要重新分发时用 `POST` 生成新链接并撤销旧链接——UI 的「重新生成」按钮就是这两步。
- 有效期默认 **30 天**（1–365）；过期 / 撤销 / token 错误统一提示，且不返回原表数据。
- token = 32 字节随机 base64url；数据库只存 `sha256(token)`；原始 token 只在创建响应出现一次。
- 页面会 best-effort 累加 `view_count` / `last_viewed_at`。
- 目前支持 `watchlist` / `research_pool` / `backtest` / `report`。
- `backtest`：回测在浏览器里算，客户端把结果冻结后提交 `{ resourceType: "backtest", resourceId, snapshot }`；服务端只做形状/大小校验（`buildBacktestShareSnapshot`），不重算。曲线降采样到 ≤120 点，指标（总收益 / 年化 / 最大回撤 / 夏普 / 交易次数）原样冻结。
- `report`：市场简报，同样是客户端冻结 + 服务端校验（`buildReportShareSnapshot`）。内容为指数表（≤12）、自选概览（家数 / 涨跌 / 平均涨跌幅）、波动最大的自选（≤20）与 ≤280 字备注；`resource_id` 由服务端生成 UUID。

---

## 9. 内部接口（jobs Worker 专用）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/internal/quotes?symbols=...` | 供 jobs Worker 批量报价；`X-Internal-Token` 校验 |
| POST | `/api/internal/alerts/evaluate` | 可选：让 jobs Worker 触发一轮评估 |
| GET | `/api/health` | DB / Auth / 队列健康检查（不返回敏感信息） |

- 这些路由不暴露给浏览器；`X-Internal-Token` 用 Worker secret，定期轮换。
- jobs Worker 通过 service binding 调主 Worker，不经过公网。

#### 已实现（Phase 2）：内部报价

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/internal/quotes?symbols=AAPL,MSFT` | 复用 `loadQuotes`（Yahoo → Nasdaq → 逐符号抢救）；返回 `{ quotes: [{ symbol, price }], errors, fetchedAt, provider, stale }` |

- `INTERNAL_API_TOKEN` 未配置时返回 404 `internal_disabled`（接口默认不存在）；令牌不匹配返回 401 `unauthorized`。
- 部分代码失败时仍返回 **200**：成功的报价放在 `quotes`，失败代码放在 `errors`。只有全部失败才 502。alerts Worker 若仍收到整批 5xx，会拆成单代码重试，避免 `evaluated: 0`。
- 令牌比较走 `lib/internal.ts` 的 `constantTimeEqual`，不会因前缀匹配长度泄漏信息。
- `POST /api/internal/alerts/evaluate` **⛔ 未实现**（当前 worker 直接调 RPC，不需要 HTTP 中转；见 [§0 现状速查](#0-现状速查写客户端前必看)）。
- jobs Worker 见 `workers/alerts/`：Cron **每 5 分钟**，且仅在美国交易时段（`ALERT_MARKET_HOURS=regular`，09:30–16:00 ET）调 `active_alert_symbols` → 本接口 → `evaluate_price_alerts`；闭市时段只写一条 `skipped` 心跳。
- 触发后 worker 查 `profiles` 邮箱，按 `channels` 用 Resend 发信（`List-Unsubscribe` 指向 `/unsubscribe?token=`）；结果记 `job_runs.detail.emails`，失败不重试。

#### 已实现（Phase 2）：健康检查

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 公开、无敏感信息：`{ status: "ok"\|"degraded", time, auth: { enabled, supabaseConfigured, supabaseReachable } }` |

- 仅当「认证开启 + Supabase 已配置」时才探测 `${SUPABASE_URL}/auth/v1/health`（8s 超时，失败重试 1 次）；两次都失败 → `degraded`，可用于 Free 项目暂停告警。单次跨区域超时不应把健康检查打成 503。
- 不返回任何 key、用户或数据库内容；`Cache-Control: no-store`。

#### 已实现（Phase 2c）：邮件退订

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/unsubscribe?token=...` | 确认页；不直接退订，避免邮件客户端预取链接误触发 |
| POST | `/api/unsubscribe` | `{ token }`；验签通过后把 `notification_preferences.email_enabled` 置 `false`；未配置 `UNSUBSCRIBE_SECRET` 或服务端密钥 → 501 `unsubscribe_unavailable`；令牌无效 → 400 `invalid_token` |

- token = `base64url("v1.<userId>")` + `.` + HMAC-SHA256 签名（`UNSUBSCRIBE_SECRET`），无状态、不落库；验签为常量时间比较。
- 退订只影响邮件，站内提醒与浏览器通知不变；用户可在应用内重新开启。
- 服务端更新走 `lib/db/admin.ts`（secret key，仅 route handler 使用）。

#### 已实现（Phase 2）：提醒评估 RPC

`20261123170000_alert_evaluation.sql`：

| 函数 | 说明 |
| --- | --- |
| `active_alert_symbols()` | 所有 `status = 'active'` 提醒的去重代码数组，供 jobs Worker 拼报价请求 |
| `record_llm_call(p_feature, p_model, p_outcome)` | AI 用量计数：当天（UTC+8）对应的 `llm_usage_daily.calls` 加一；仅 `service_role` 可执行 |
| `prune_job_runs(p_keep_days int default 7)` | 删除 `started_at` 早于 N 天的 `job_runs`（1–365），返回删除行数；`job_runs.started_at` 已建索引 |
| `evaluate_price_alerts(p_quotes jsonb)` | `[{ symbol, price }]` → 逐条更新 `last_checked_price`；穿越时写 `alert_events`、把提醒置为 `triggered`，返回 `{ evaluated, quietDeferred, triggered: [{ eventId, alertId, userId, symbol, direction, targetPrice, price, note, channels }], minute }` |

- 穿越语义与页面内一致：首次观察（`last_checked_price is null`）只记录不触发；上一次不满足、本次满足才触发。
- **免打扰**：`is_quiet_hours(start, end, timezone)` 为真时，该提醒**不触发、也不更新 `last_checked_price`**（`quietDeferred + 1`）。
  时段结束后第一次评估会用「进入免打扰前的价格 vs 最新价」再判断一次，避免「提醒被置为 triggered 但通知被吞掉」。
  支持跨午夜窗口（如 22:30–07:00）；时区非法 / 未配置一律 fail open（不静音）。
- 幂等：`dedupe_key = alert_id + 分钟`（唯一索引），cron 重叠 / 队列重试不会重复发通知。
- `channels` 由 `notification_preferences` 得出（`email_enabled` / `push_enabled`），当前默认邮件开、推送关。
- 两个函数只授予 `service_role`（revoke `anon` / `authenticated`），浏览器与登录用户都无法调用。

---

## 10. 与现有 API 的关系

- `/api/quotes`、`/api/chart`、`/api/markets`、`/api/indices`、`/api/news`、`/api/fundamentals`、`/api/earnings/*`、`/api/institutions/*` 保持公开只读，不要求登录。
- 登录只影响个性化数据（自选 / 提醒 / 研究 / 回测 / 分享）与 AI 配额。
- 不在本阶段改动现有响应结构；新增的 `/api/me/*` 独立命名空间。
