# TideWhale · 潮鲸 · 美股多周期行情

一个开箱即用的美股行情看板：从 **Yahoo Finance** 获取多周期报价与走势，失败时自动降级到 **Nasdaq** 官方接口，并可选用大模型（**Perplexity / DeepSeek / 任意 OpenAI 兼容服务**）生成带引用来源的 AI 解读。

> 纯前后端一体项目（Next.js App Router），无需数据库，无需 API Key 即可运行。
>
> 🔴 **部署到 Cloudflare Workers 前必读**：Workers Builds 的 **Build command 必须是 `npm run build:cf`**（不是 `npm run build`），否则 Deploy 阶段必定报 `Could not find compiled Open Next config` —— 详见 [常见问题（FAQ）](#常见问题faq)。

![tech](https://img.shields.io/badge/Next.js-15-black) ![tech](https://img.shields.io/badge/TypeScript-5-blue) ![tech](https://img.shields.io/badge/Tailwind%20CSS-4-38bdf8)

## 目录

- [功能亮点](#功能亮点)
- [快速开始](#快速开始)
- [架构与数据源](#架构与数据源)
- [行情看板（首页）](#行情看板首页)
- [功能页](#功能页)
- [界面、主题与多语言](#界面主题与多语言)
- [部署](#部署)
- [开发指南](#开发指南)
- [常见问题（FAQ）](#常见问题faq)
- [免责声明](#免责声明)

## 功能亮点

### 行情与图表

- **8 种周期**：1D / 5D / 1M / 3M / 6M / 1Y / 5Y / MAX，自动选择合适的数据粒度（分钟 / 日 / 周 / 月）
- **可切换 K 线间隔**：每个周期可从 1/2/5/15/30/60/90 分钟、5 日线、日线、周线、月线、季线中选择数据源实际支持的粒度，选择按周期记忆
- **专业走势图**：纯 SVG 实现（无图表库依赖），支持折线 / 蜡烛（K 线）一键切换、十字光标、跟随鼠标的悬浮明细（自动避让边界，含当根 K 线涨跌额与涨跌幅）、成交量、昨收参考线
- **图表缩放**：鼠标滚轮以指针为中心放大 / 缩小 K 线（最少 12 根），Shift + 滚轮平移，双击或点右上角「已放大」按钮复位；缩放后指标、提醒线、盘前盘后阴影都跟着重算
- **技术指标**：一键添加 MA / EMA / MACD / RSI / BOLL，支持自定义参数；MA、EMA、BOLL 叠加主图，MACD、RSI 为副图，指标配置持久化
- **技术面摘要**：图表下方自动给出结论（偏多 / 中性 / 偏空）+ 均线排列、RSI、BOLL 位置、量比、ATR、52 周位置、连涨连跌（固定参数、无需手动加指标）
- **盘前 / 盘后 / 夜盘**：自动识别当前交易时段（盘前 / 交易中 / 盘后 / 夜盘 / 已收盘），盘前盘后价格与涨跌幅直接生效在报价、自选股与排序上；1D 分时图带盘前盘后阴影与淡化 K 线
- **价格提醒**：为任意标的设定「涨到 / 跌破」目标价，价格穿越时弹出页面提示 +（可选）浏览器通知，提醒线与状态持久化到 localStorage；**登录后关页也会由定时 Worker 评估并发送邮件提醒**（可在邮件底部一键退订）
- **CSV 导出**：把当前周期 + 间隔的 OHLCV 数据导出为 CSV（含交易所当地时间与 UTC，方便 Excel / Python 分析）

### 自选股与市场数据

- **自选股**：默认 8 只热门标的，最多 **50 只**，支持搜索添加（含中文别名）、移除；列表超出可视高度时在侧栏内滚动，支持**标签分组**、**鼠标拖动排序**与**按涨跌幅排序**，顺序 / 分组 / 排序状态持久化到 localStorage；**登录后可建多个自选列表**（最多 6 个，切换 / 双击或铅笔改名 / 删除，各自独立的分组与排序，按账号云同步）；**当前列表可一键生成只读分享链接**（30 天有效，快照冻结，撤销即失效；面板内可查看我创建的链接、撤销或重新生成）；**回测快照可一键分享**（冻结净值曲线 + 收益 / 回撤 / 夏普指标）；分享面板里还能**生成市场简报**（全球指数 + 自选涨跌概览 + 波动最大的几只）
- **团队协作（Phase 3）**：工作区可邀请成员并分配角色（owner / admin / member / viewer）；邀请链接 **7 天有效**、需与受邀邮箱的账号一致才能接受，重复邀请自动轮换旧链接；`/team` 面板可查看成员、改角色、移除成员、创建 / 撤销邀请、查看审计日志；**邀请会自动发送邮件**（配置 Resend 后），未配置时退回复制链接；**自选股面板顶部可切换工作区**（个人 / 团队，viewer 只读），团队列表、**研究池与回测数据（库 + 对比快照）**都按工作区独立同步；`/invite/<token>` 直接接受，未登录会先跳到登录再自动返回
- **实时刷新**：报价 30 秒轮询、分时图 60 秒轮询，可一键暂停；自选股列表带迷你走势
- **自选股概览**：一键查看自选股的上涨/下跌家数、平均涨跌幅、最强与最弱标的
- **全球指数概览**：美股（标普 500 / 纳指 100 / 道指 30 / 罗素 2000）+ 亚太（恒生 / 上证 / 沪深 300 / 日经 225 / KOSPI / STI）共 10 个指标，宽卡片 + 迷你走势 + 涨跌幅条，点击即可查看走势；独立 `/api/indices` 接口，单指标失败不影响其它
- **市场全景（右栏）**：板块热力图（11 个 SPDR 行业 ETF，按涨跌幅上色）+ 跨资产（VIX / 美债 10 年 / 美元指数 / 黄金 / 原油 / BTC）+ **恐惧贪婪指数**（CNN Business：0–100 分数、五档刻度与指针、近 30 日走势、昨收 / 一周 / 一月 / 一年前对比），点击板块可直接看走势
- **基本面数据**：市值、市盈率 / 预期市盈率、EPS、股息率、Beta、平均成交量、1 年目标价，以及带现价游标的 52 周区间条
- **关键指标**：昨收、今日高低、成交量、区间涨跌 / 高低、52 周区间

### 数据源与 AI

- **多数据源自动降级**：Yahoo → Nasdaq →（可选）大模型兜底报价，页面明确标注来源
- **AI 解读（可选）**：配置 `LLM_API_KEY`（或 `PERPLEXITY_API_KEY` / `DEEPSEEK_API_KEY`）后才会显示入口与面板；默认 Perplexity `sonar` 联网检索生成中文解读、要点、风险与引用链接。provider 可配：`LLM_PROVIDER`（AI 解读，默认 perplexity）、`QUOTE_LLM_PROVIDER`（报价兜底，默认 deepseek），也支持任意 OpenAI 兼容服务（如小米 MiMo，配 `LLM_BASE_URL`）

### 新闻聚合

- **新闻聚合（`/news`）**：美国大公司突发 + 国际市场要闻 + SEC 8-K 官方备案，11 个免 Key 源并发抓取、跨源标题去重、置顶突发按重要度排序；支持分类筛选、关键词搜索、60 秒自动刷新、点击标的直接跳行情；**标题与摘要自动翻译为当前界面语言（简体 / 繁體），原文链接保持不变**

### 界面与体验

- **深色行情终端风格**，移动端 / 桌面端自适应
- **亮 / 暗双主题**：跟随系统并可手动切换，选择持久化到 localStorage
- **界面风格参考 [OpenRouter](https://openrouter.ai)**：Roboto / Roboto Mono 字体、细边框卡片、靛紫强调色、克制的留白与字号层级

## 快速开始

```bash
npm install
cp .env.example .env.local   # 可选：填入 AI 服务 Key
npm run dev
```

打开 <http://localhost:3000> 。

生产构建：

```bash
npm run build && npm start
```

### 环境变量

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `LLM_API_KEY` | 否 | 通用大模型 Key，对所有 provider 生效；不填时才回退到各 provider 的专用 Key |
| `LLM_PROVIDER` | 否 | AI 解读 provider：`perplexity`（默认）/ `deepseek` / `custom` |
| `LLM_MODEL` | 否 | AI 解读模型，默认 `sonar`（deepseek 默认 `deepseek-flash`） |
| `LLM_BASE_URL` | 否 | OpenAI 兼容的 chat completions 地址；`custom` 必填，也可覆盖内置端点 |
| `PERPLEXITY_API_KEY` | 否 | Perplexity 专用 Key（`LLM_API_KEY` 未设置时使用） |
| `DEEPSEEK_API_KEY` | 否 | DeepSeek 专用 Key |
| `CUSTOM_LLM_API_KEY` | 否 | 自定义 OpenAI 兼容服务的 Key |
| `QUOTE_LLM_PROVIDER` | 否 | 报价兜底 provider，默认 `deepseek` |
| `QUOTE_LLM_MODEL` | 否 | 报价兜底模型，默认 `deepseek-flash` |
| `QUOTE_LLM_BASE_URL` | 否 | 报价兜底的 OpenAI 兼容地址（不继承 `LLM_BASE_URL`） |
| `NEWS_TRANSLATE_PROVIDER` | 否 | 新闻标题 / 摘要翻译渠道：`google`（默认，免 Key）/ `mymemory` / `llm`（复用 LLM Key）/ `off` |
| `AUTH_ENABLED` | 否 | `1` 打开登录 / 注册 / 账号菜单与云同步；`0`（默认）保持匿名模式，行为与未接入账号时完全一致 |
| `SUPABASE_URL` | 开启登录时必填 | `https://<ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | 开启登录时必填 | `sb_publishable_...`，服务端与浏览器都可持有 |
| `SUPABASE_SECRET_KEY` | 否 | `sb_secret_...`，**仅服务端**（jobs / admin），绝不下发浏览器 |
| `INTERNAL_API_TOKEN` | 否 | jobs Worker 调 `/api/internal/*` 的共享密钥；不配置时内部接口返回 404 `internal_disabled` |
| `UNSUBSCRIBE_SECRET` | 否 | 邮件退订链接的 HMAC 密钥；不配置时 `/api/unsubscribe` 返回 501 |
| `RESEND_API_KEY` | 否 | Resend API Key：价格提醒邮件 + 团队邀请邮件；不配置时两者都跳过发送 |
| `ALERT_EMAIL_FROM` | 否 | 发件人（必须是 Resend 已验证域名），邀请邮件复用同一地址 |
| `TURNSTILE_SITE_KEY` | 否 | Cloudflare Turnstile 站点 key（公开）；与 secret 同时配置才生效 |
| `TURNSTILE_SECRET_KEY` | 否 | Turnstile 服务端 key；只配一半时不启用，避免把用户锁在门外 |

不配置 AI Key 时，行情功能完全可用，页面不会显示 AI 入口与面板，主界面更简洁。

### 账号与云同步（可选）

`AUTH_ENABLED=1` 并配好 Supabase 后，页面右上角出现账号菜单，支持邮箱密码、Google 登录、忘记 / 重置密码：

- **登录后**：自选股、分组、组内顺序与多自选列表（`/api/me/watchlist`、`/api/me/watchlists`）、图表设置（周期 / 间隔 / 指标 / 折线-K 线，`/api/me/settings`）、价格提醒（`/api/me/alerts`）、回测库 / 对比快照（`/api/me/backtest-*`）与研究页标的池（`/api/me/research-pool`，最多 100 只）都按账号保存到 Supabase，带版本号 / 合并策略，换设备 / 换浏览器直接同步；
- **未登录**：与以前完全一样，走 localStorage，匿名可用，不强制登录；
- **`AUTH_ENABLED=0`（默认）**：登录入口隐藏，`/api/me/*` 统一返回 404 `auth_disabled`，页面与 API 行为不变。

Supabase 项目、Google 登录、邮件模板、备份的配置步骤见 [docs/operations/supabase-setup.md](docs/operations/supabase-setup.md)，踩坑记录见 [supabase-field-notes.md](docs/operations/supabase-field-notes.md)。

### 人机验证（Turnstile，可选）

登录 / 注册 / 找回密码三个入口支持 Cloudflare Turnstile：

1. Cloudflare Dashboard → Turnstile → Add site，拿到 **Site Key** 与 **Secret Key**
2. 主 Worker 配置：
   ```bash
   wrangler secret put TURNSTILE_SECRET_KEY   # 服务端校验
   ```
   并在 Worker 变量里加 `TURNSTILE_SITE_KEY`（公开值，也可直接写在 `wrangler.jsonc` 的 `vars`）
3. 生效方式：`/api/config` 会返回 `turnstileSiteKey`，前端据此渲染 widget；三个 auth 接口在服务端调 `siteverify` 校验，失败返回 400 `turnstile_failed`

**只配一半 = 不启用**（防止用户被卡在门外）；本地不配也能正常登录。

> **Hostname 必须与访问域名一致**：widget 只会给 Turnstile 里登记过的 hostname 发 token。因为旧域名已 307 跳到主域，所以**只需要登记 `offlineinvest.com`**；如果以后想两个域名都能直接访问（不做跳转），再把 `data-insider.yuhaitao521ok.workers.dev` 加进 site → **Hostnames**，并把 `LEGACY_HOSTS` 清空。
>
> 分享页 `/s/<token>` 与邀请页 `/invite/<token>` 不经过 Turnstile，但旧域名访问时同样会被 307 跳到主域，链接本身仍然有效。

### 自定义域名（可选）

分享 / 邀请链接用的是**请求 origin**，所以换域名后无需改代码：

1. Cloudflare → Workers & Pages → `data-insider` → Settings → Domains & Routes → Add custom domain
2. 按提示在 DNS 加记录（同账号 Cloudflare DNS 一般自动完成）
3. 建议同时把 `wrangler.jsonc` 的 `routes` 写上（`custom_domain: true`），部署时自动绑定

> 注意：Workers Builds 的预览地址（`*.workers.dev`）默认可用；绑定自有域名后可按需关闭 `workers.dev` 子域，减少暴露面。


### 常用脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 本地开发（<http://localhost:3000>） |
| `npm run build` / `npm start` | Node 生产构建（本机 / Vercel） |
| `npm run build:cf` | OpenNext 构建，**部署 Cloudflare 必须用这个** |
| `npm run preview:cf` / `npm run deploy:cf` | 本地 Workers 预览 / 直接部署 |
| `npm run dev:alerts` / `npm run deploy:alerts` | 定时提醒 Worker 本地调试 / 部署（见下文） |
| `node scripts/db-sql.mjs <file.sql>` | 用 `.env.local` 的 `SUPABASE_DB_URL` 在事务里执行迁移；`--query "select 1"` 可跑只读查询。**新表必须显式 `grant ... to service_role`**（RLS 只管策略，表级权限是另一道闸；漏了就会 403，`20261128170000_grant_service_role.sql` 就是补这个） |
| `npm run deploy:staging` | 干净构建并部署 staging Worker（临时移走 `.env.local`，避免内联密钥） |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | esbuild 打包 `tests/*.test.ts` + `node --test` |
| `npm run check:i18n` | 三语覆盖率检查（`-- --strict` 有缺失即失败） |

## 架构与数据源

> 用户系统与数据持久化的设计（Phase 0）见
> [docs/architecture/persistence-auth.md](docs/architecture/persistence-auth.md)，
> 接口契约见 [docs/architecture/api-contract.md](docs/architecture/api-contract.md)，
> Supabase 配置步骤见 [docs/operations/supabase-setup.md](docs/operations/supabase-setup.md)，
> 实战踩坑记录见 [docs/operations/supabase-field-notes.md](docs/operations/supabase-field-notes.md)。

### 目录结构

```text
app/
  layout.tsx / globals.css          全局布局、元信息与 Tailwind 主题
  page.tsx                          行情看板（自选股 / 图表 / 指数 / 全景）
  news/ earnings/ research/         新闻 / 财报站 / 量化研究
  backtest/ institutions/           回测 / 机构持仓
  api/
    quotes/ chart/ batch-chart/     报价、单只走势、批量日线
    markets/ indices/ fear-greed/   市场全景、全球指数、恐惧贪婪
    fundamentals/ search/ insight/  基本面、搜索、AI 解读
    config/                         前端功能探测
    health/                         公共健康检查（uptime / 暂停告警）
    news/                           新闻聚合
    earnings/calendar/ detail/      财报日历与详情
    institutions/13f/ ownership/    13F、机构持股、名人相关性
    institutions/correlation/
    internal/quotes/                jobs Worker 专用报价（X-Internal-Token）
    auth/                           signup / login / google / logout / forgot / update-password / session
    me/watchlist/                   当前用户默认自选列表（GET / PUT，409 version_conflict）
    me/watchlists/                  多自选列表元数据与 CRUD（GET / POST / PATCH / DELETE）
    me/research-pool/               研究页默认标的池（GET / PUT，409 version_conflict）
    me/notification-preferences/    邮件 / 推送 / 免打扰偏好（GET / PUT）
    me/share-links/                 只读分享链接（POST / GET / DELETE）
    me/workspaces/                  我加入的工作区 + 角色 + 成员数（GET）
    workspaces/[id]/team/           团队面板聚合：成员 / 待接受邀请 / 审计（GET）
    workspaces/[id]/invites/        创建 / 撤销邀请（POST / DELETE）
    workspaces/[id]/members/        改角色 / 移除成员（PATCH / DELETE）
    invites/[token]/                邀请预览（GET）与接受（POST）
    unsubscribe/                    token 退订邮件提醒（POST）
  (auth)/                           登录 / 注册 / 忘记密码 / 重置密码
  auth/callback/                    Google OAuth 与邮件链接回调
  s/[token]/                        公开只读分享页
  invite/[token]/                   团队邀请接受页（预览 + 一键加入）
  team/                             团队面板：成员 / 邀请 / 审计日志
  unsubscribe/                      邮件退订确认页（token）
components/
  Dashboard.tsx PriceChart.tsx     主面板、SVG 走势图
  Sparkline.tsx SearchBox.tsx      迷你走势、搜索下拉
  IntervalSelect.tsx IndicatorControls.tsx
  IndexOverview.tsx SectorHeatmap.tsx CrossAssetPanel.tsx
  FearGreedCard.tsx TechnicalSummaryCard.tsx FundamentalsCard.tsx
  PriceAlerts.tsx AlertToasts.tsx SessionBadge.tsx
  GroupPicker.tsx GroupSummary.tsx 自选股分组与分组表现
  SiteHeader.tsx SiteFooter.tsx MobileTabBar.tsx
  AuthMenu.tsx                      账号菜单（未启用登录时不渲染）
  LocaleProvider.tsx LocaleSwitcher.tsx ThemeToggle.tsx NavStyleSwitcher.tsx
  PageShell.tsx BackToTop.tsx InsightPanel.tsx
  news/ NewsDashboard.tsx NewsFeed.tsx NewsAside.tsx
  earnings/ EarningsDashboard.tsx
  research/ ResearchDashboard.tsx SymbolPool.tsx FactorTable.tsx FactorGuide.tsx
            CorrelationMatrix.tsx MomentumHeatmap.tsx TrendAlignment.tsx
            RiskReturnScatter.tsx PortfolioPanel.tsx MonthlyReturnGrid.tsx
  backtest/ BacktestDashboard.tsx StrategyPicker.tsx SymbolPicker.tsx
            SymbolLibrary.tsx BatchResults.tsx EquityChart.tsx DrawdownChart.tsx
  institutions/ InstitutionsDashboard.tsx CongressTrades.tsx
  share/ SharedView.tsx ShareUnavailable.tsx
lib/
  types.ts 共享类型 / 周期配置           http.ts 路由公共工具
  market.ts 数据源编排 + 冷却            yahoo.ts / nasdaq.ts / sina.ts 适配器
  cache.ts LRU 缓存 / 去重 / SWR         quote.ts 涨跌口径 / 美东时间
  session.ts 交易时段                     yahoo-auth.ts Yahoo crumb
  chart.ts K 线几何                       indicators.ts 指标计算
  technical.ts 技术面摘要                 csv.ts CSV 导出
  format.ts 数字时间格式化                scroll.ts 锚点滚动
  local-suggest.ts 本地搜索建议           nav-style.ts / back-to-top.ts 导航与回到顶部
  watchlist.ts 自选股                     alerts.ts 价格提醒
  auth/ Supabase 客户端 / Cookie 会话 / 校验  watchlist-cloud.ts 云端 ↔ localStorage 转换
  markets.ts / market-panels.ts 右栏      indices.ts / index-groups.ts 指数
  fear-greed.ts 纯函数 / cnn.ts 取数      fundamentals.ts 基本面
  news-sources.ts / news-parse.ts        新闻源、解析、分类、评分
  news-translate.ts / news.ts            新闻翻译与编排
  earnings.ts 财报                        institutions.ts 13F
  congress.ts / congress-parse.ts        国会 PTR 取数与解析
  ai.ts / llm.ts AI 解读与兜底报价         i18n.ts / i18n-content.ts 多语言
  quant.ts / research-factors.ts 量化      backtest*.ts 回测引擎 / 标的库 / 策略
public/
  fonts/                            自托管 Roboto / Roboto Mono
  _headers                          Cloudflare 静态资源缓存规则
supabase/migrations/                Phase 0 schema + 各阶段云同步 / 删除用户 RPC
wrangler.jsonc                      Cloudflare Worker 配置（OpenNext）
open-next.config.ts                 OpenNext 适配器配置
```

### 数据源与降级策略

```text
/api/quotes  ──▶ Yahoo v7/spark（1 次请求拿全部代码）
                    │ 429 / 5xx
                    ▼
                 Nasdaq info（4 并发，逐个代码）
                    │ 全部失败
                    ▼
                 大模型兜底（可选，标注为「估算」）

/api/chart   ──▶ Yahoo v8/chart（支持分时）
                    │ 429 / 5xx
                    ▼
                 Nasdaq chart（日线，5Y/MAX 本地聚合为周线/月线）
                    │ 1D / 5D 无兜底
                    ▼
                 返回明确错误 + 引导切换周期
```

细节：

- Yahoo 失败后进入 **60 秒冷却**，期间直接走兜底源，避免每次请求都先撞 429。
- 服务端使用进程内 LRU 缓存 + 请求去重 + `stale-while-revalidate`：报价 15s 新鲜期 / 10min 宽限期，走势按周期 30s–1h。响应同时带 `s-maxage`，部署在 Vercel 时可被 CDN 缓存。
- Yahoo 对机房 IP 限流较严，Nasdaq 兜底可保证页面在多数环境下仍能正常使用；1D / 5D 分时数据仅 Yahoo 提供。
- Yahoo 支持分钟/小时/日/周/月/季全部间隔；Nasdaq 只有日线，周/月/季在 `lib/nasdaq.ts` 内由日线聚合。
- **涨跌幅口径**：所有报价的 `price / previousClose / change / changePercent` 都经 `lib/quote.ts:reconcileChange()` 归一化，优先用「上一个交易日收盘」重算，保证三个数字自洽；`chartPreviousClose`（区间起点前一日收盘）绝不参与涨跌幅计算。
- **报价以 `/api/quotes` 为准**：图表接口返回的 `quote` 可能来自更早的缓存（甚至上一个交易日），只用于补齐缺失标的，不会覆盖批量报价——否则会出现「切换周期后涨跌幅退回上一个交易日」的问题。
- **盘前 / 盘后**：Yahoo 侧在 spark 之后额外请求一次 `v7/finance/quote`（带 crumb，一次覆盖全部代码）补充 `marketState` 与 `preMarket*` / `postMarket*`；该请求失败时静默降级，只失去时段信息，不影响报价。Nasdaq 侧由 `marketStatus` + `primaryData/secondaryData` 直接得到。
- Nasdaq 的成交时间（如 `Oct 28, 2026 9:33 AM ET`）由 `parseEasternTimestamp()` 解析为 UTC（自动处理夏令时），页面因此能显示真实的「美东时间」而不是 `--`。
- Yahoo / Nasdaq 均为公开非官方接口，字段可能变更，请勿用于生产交易决策。

### API 接口

| 路由 | 说明 |
| --- | --- |
| `GET /api/quotes?symbols=AAPL,MSFT` | 批量报价 + 迷你走势（一次最多 60 个代码，服务端缓存 15s）；每条报价带 `session`（pre/regular/post/overnight/closed）与 `extended`（盘前盘后成交） |
| `GET /api/chart?symbol=AAPL&range=1M&interval=1d` | 指定周期 + 间隔的走势与报价；`range` 取 `1D/5D/1M/3M/6M/1Y/5Y/MAX`，`interval` 见下文「周期与 K 线间隔」 |
| `GET /api/markets` | 右栏市场全景：板块 11 个 + 跨资产 6 个（Yahoo → Nasdaq 板块 / Sina 黄金原油 兜底，缓存 30s） |
| `GET /api/fear-greed` | CNN Business 恐惧贪婪指数：当前分数 / 档位、昨收与周 / 月 / 年对比、近 30 日走势（缓存 60s，失败只影响本卡片） |
| `GET /api/indices` | 全球指数概览（美股 4 + 亚太 6），Yahoo → Nasdaq（美股）/ Sina（亚太与美股备用）多级兜底，缓存 30s |
| `GET /api/news?q=Nvidia` | 新闻聚合：美国大公司与国际市场快讯 + SEC 8-K 快讯；`q` 走跨源搜索（Google News 7 天 + SEC 全文检索），`lang=zh-Hans/zh-Hant` 翻译标题与摘要，`refresh=1` 强制刷新；缓存 90s / 宽限 15 分钟 |
| `GET /api/search?q=英伟达` | 代码 / 公司名搜索（Yahoo 不可用时回退到内置热门列表） |
| `GET /api/fundamentals?symbol=AAPL` | 基本面指标（Yahoo `quoteSummary`，失败时退到 Nasdaq summary + dividends；缓存 10 分钟） |
| `GET /api/insight?symbol=AAPL&range=1M` | AI 解读（默认 Perplexity，provider 可切换；未配置 Key 返回 501） |
| `GET /api/config` | 前端探测 AI 功能是否可用 |
| `GET /api/batch-chart?symbols=AAPL,MSFT&range=1Y` | 批量日线（研究页按 8 只一批，最多 16 个；带 `adjClose`，按区间 + 代码缓存） |
| `GET /api/earnings/calendar?date=2026-02-20` | 财报日历（不传 `date` 用默认窗口），Nasdaq 公开接口 |
| `GET /api/earnings/detail?symbol=AAPL` | EPS 实际 / 预期、未来季度与三大报表 |
| `GET /api/institutions/13f?investor=berkshire` | 名人 13F（`?summary=1` 精简、`&refresh=1` 绕过 6 小时缓存） |
| `GET /api/institutions/ownership?symbol=AAPL` | 机构持股、持仓变动与内部人买卖 |
| `GET /api/institutions/correlation?investor=berkshire&quarters=8` | 名人组合相关性（最近 8 季 13F 反推） |

示例：

```bash
curl 'http://localhost:3000/api/chart?symbol=NVDA&range=3M&interval=1d' | jq '.meta, (.points | length)'
curl 'http://localhost:3000/api/chart?symbol=NVDA&range=1Y&interval=1wk' | jq '.interval, (.points | length)'
```

## 行情看板（首页）

首页由左侧自选股、中间走势图、右侧市场全景组成；手机端改为单列 + 底部标签栏（见 [响应式布局](#响应式布局与移动端)）。

### 周期与 K 线间隔

图表工具栏的「间隔」下拉会根据当前周期列出数据源支持的粒度，选择按周期记忆（localStorage）。

| 周期 | 可选间隔 |
| --- | --- |
| 1D | 1分 / 2分 / 5分 / 15分 / 30分 / 1小时 / 90分 |
| 5D | 1分 / 2分 / 5分 / 15分 / 30分 / 1小时 / 90分 |
| 1M | 2分 / 5分 / 15分 / 30分 / 1小时 / 90分 / 日线 / 周线 |
| 3M | 1小时 / 日线 / 5日线 / 周线 |
| 6M | 1小时 / 日线 / 5日线 / 周线 |
| 1Y | 1小时 / 日线 / 5日线 / 周线 / 月线 |
| 5Y | 日线 / 5日线 / 周线 / 月线 / 季线 |
| MAX | 日线 / 5日线 / 周线 / 月线 / 季线 |

限制来自 Yahoo Finance chart API（与 yfinance 的校验一致）：

| 间隔 | 最大回溯 |
| --- | --- |
| `1m` | 8 天 |
| `2m` / `5m` / `15m` / `30m` / `90m` | 60 天 |
| `60m`（`1h` 别名） | 730 天 |
| `1d` / `5d` / `1wk` / `1mo` / `3mo` | 不限 |

补充说明：

- `1h` 与 `60m` 等价，统一显示为「1 小时」；`5d` 表示 5 个交易日一根 K 线，仅 Yahoo 提供
- 下拉中带 **Yahoo** 标记的间隔（全部分时 / 小时线）只能由 Yahoo 提供；Nasdaq 兜底只有日线，周线 / 月线 / 季线由日线本地聚合
- 非法组合会被 API 拒绝（400），并返回该周期允许的间隔列表
- 分时/小时线只能使用 Yahoo；Yahoo 限流时会明确提示「该间隔仅 Yahoo 提供」，日线及以上可自动走 Nasdaq 兜底

### 走势图：折线 / K 线

图表工具栏最左侧是「折线 / K线」二选一：折线模式保留渐变面积图，K 线模式按 OHLC 绘制实体 + 影线（收盘 ≥ 开盘为绿，反之为红）。

- 蜡烛几何由 `lib/chart.ts` 的 `buildCandles()` 计算，实体宽度按点密度自适应（1–14px），十字线与悬浮明细在两种模式下都可用
- 悬浮明细头部按当前数据点显示涨跌幅徽标（红/绿 + 方向箭头），价格旁边显示涨跌额；基准是**上一根收盘价**，分时首根用昨收、其它周期首根用当根开盘价（`lib/chart.ts:barChange()`）
- 缺少 OHLC 的分钟级数据点会用收盘价兜底，不会出现空洞；价格轴自动把当根最高 / 最低价纳入区间
- 选择结果写入 `localStorage`（`data-insider:chart-mode:v1`），刷新后保持

### 图表缩放与平移

任意周期都可以缩放 / 平移：

| 操作 | 效果 |
| --- | --- |
| **滚轮向上 / 向下** | 以鼠标指针为锚点放大 / 缩小（可视 12 根为下限） |
| **按住图表左右拖拽** | 平移视窗（拖动时光标变抓手，拖拽期间不弹悬浮明细） |
| **Shift + 滚轮** | 平移（跨度不变） |
| **移动端双指捏合** | 捏合中心为锚点缩放（`touch-action: none`，避免和页面手势打架） |
| **双击图表** 或右上角「重置」 | 复位到全量 |

- 放大时右上角显示**当前可视区间 + 根数**（如 `08-01 ~ 09-15 · 24/60`）
- 缩放只改变可视下标区间并重新计算几何（不是 viewBox 拉伸），线宽、字号不会变形
- 叠加指标（BOLL）、副图（MACD / RSI）、成交量、提醒线、盘前盘后阴影、悬浮明细的指标数值都按同一窗口切片
- 换周期 / 换间隔 / 换标的会自动复位；数据点少于 24 根时不启用缩放
- 视窗变化会清掉旧的悬浮状态，避免下标越界（早期版本的崩溃点）
- 拖拽加固：鼠标按下会 `preventDefault` + 容器 `select-none`（避免第二次拖拽变成「拖动选中的文字」）；`pointerup / pointercancel` 同时在 `window` 上监听，拖到图表外松手也能正确收尾；鼠标按下时会清掉残留的鼠标指针，捏合只认 **两个 touch/pen 指针**，不会被误判

### 技术指标

图表右上角的「+ 指标」按钮可添加以下指标（同一类型只保留一个实例）：

| 指标 | 位置 | 参数 | 计算方式 |
| --- | --- | --- | --- |
| **MA** | 主图叠加 | 线条数量 1–6 + 各自周期（默认 5/20/60） | 简单移动平均，实线；可任意加线，按周期自动升序、去重 |
| **EMA** | 主图叠加 | 线条数量 1–6 + 各自周期（默认 5/20/60） | 指数移动平均，虚线（对近期更敏感，可与 MA 同时开启对比） |
| **MACD** | 副图 | 快线 12、慢线 26、信号 9 | EMA 差值（DIF）、DEA 信号线、柱状图 = DIF − DEA |
| **RSI** | 副图 | 周期 14、超买 70、超卖 30 | Wilder 平滑，0–100，附超买/超卖参考线 |
| **BOLL** | 主图叠加 | 周期 20、标准差倍数 2 | 中轨 SMA + 上下轨 ±k×标准差，带填充色带 |

- 所有操作都在「指标」菜单内完成：点「添加」立即生效，点「参数」在该指标下方展开输入框，点「移除」删除；不再在图表工具栏显示指标标签
- 参数带范围与交叉校验（MACD 慢线 > 快线、RSI 超买 > 超卖）；**MA / EMA 可自定义 1–6 条线**，改「线条数量」后参数面板会自动增减周期输入框，多余字段不影响校验；支持「重置默认」
- 指标选择与参数写入 `localStorage`，刷新后自动恢复
- 若当前周期数据点不足（例如 1M 只有约 22 个点，而 MACD 需要 34 个），图表上方会提示并给出「切换到更长周期」按钮
- 计算全部在浏览器完成（`lib/indicators.ts`），不新增接口请求，也不依赖第三方指标库

### 技术面摘要

图表下方常驻一张「技术面」卡片，**不需要手动添加指标**，参数固定（MA5/20/60、RSI14、BOLL20、ATR14）：

- 顶部：结论徽标（偏多 / 中性 / 偏空）+ 分值（−100 ~ +100）+ 一条以 0 为中点的条形
- 明细：均线排列、RSI 状态、BOLL 位置（含带宽）、量比（对比 20 日均量）、ATR 波动率、距 52 周高/低、连涨连跌
- 与图表指标的区别：图表指标是逐点数值（要自己判读），摘要给的是**结论**，且包含指标菜单里没有的 ATR、量比、连涨天数、52 周位置
- 数据点不足 20 根时提示「切换更长周期」，切周期会自动重算
- 计算在 `lib/technical.ts`（复用 `lib/indicators.ts` 的 sma / rsi / bollinger），零额外请求

### 盘前 / 盘后 / 夜盘

页面会自动判断交易所当前所处的时段，并用不同颜色的徽标标出来：

| 时段 | 徽标 | 数据来源 | 说明 |
| --- | --- | --- | --- |
| 盘前 04:00–09:30 ET | 琥珀色「盘前」 | Yahoo `v7/finance/quote` 的 `preMarket*`、Nasdaq `marketStatus=Pre-Market` 的 `primaryData` | 价格、涨跌幅、成交量、成交时间齐全 |
| 交易中 09:30–16:00 ET | 绿色「交易中」 | 常规报价 | 与普通行情一致 |
| 盘后 16:00–20:00 ET | 紫色「盘后」 | Yahoo `postMarket*`、Nasdaq `marketStatus=After-Hours` | 同上 |
| 夜盘 20:00–04:00 ET | 天蓝「夜盘」 | 只能识别时段（Yahoo `marketState=POSTPOST`） | 两家免费源都不提供夜盘逐笔价格，此时展示上一个常规收盘价，徽标只表示「现在是夜盘」 |
| 已收盘 | 灰色「已收盘」 | — | 周末 / 节假日 |

细节：

- **数值口径**：盘前 / 盘后时，报价主字段（`price / change / changePercent / marketTime`）直接切换成该时段的最新成交，涨跌基准是**上一个常规收盘价**，因此列表里的「盘前 −1.95%」与主价格、涨跌幅排名始终一致（`lib/quote.ts:reconcileChange()` 保证三者自洽）。
- **怎么拿到**：Yahoo 走 `v7/finance/quote`（需要 crumb，`lib/yahoo-auth.ts` 自动握手并缓存 30 分钟，一次请求覆盖全部自选股）；crumb 不可用时静默降级，不影响主行情。Nasdaq 的 `info` 接口本身就区分 `primaryData`（当前时段）与 `secondaryData`（上一个常规收盘），无需额外请求。
- **分时图**：1D 的分钟线请求带 `includePrePost=true`，盘前 / 盘后区间画淡色阴影 + 虚线分界 + 「盘前」「盘后」标签，K 线模式下扩展时段的蜡烛透明度降到 0.45；悬浮面板的时间前会加上「盘前 / 盘后」小标签。时段范围来自 Yahoo chart 的 `currentTradingPeriod`，随 `/api/chart` 的 `sessions` 字段下发。
- **徽标位置**：页面顶部状态条、行情卡片标题旁（含美东时间与成交量）、自选股每行（仅盘前/盘后/夜盘时显示）。
- 记住：盘前盘后成交量小、价格跳动大，仅供盘感参考。

### 自选股面板

左侧自选股列表在桌面端是 sticky 侧栏，内容超出可视高度时**在列表内部滚动**（表头与页脚固定，滚动条为细样式 `scroll-thin`）。

- **上限 50 只**：达到上限后搜索添加会弹出「自选股已满」提示（不再静默丢弃），标题旁的数量徽标会变成 `50/50` 并高亮；移除一只即可继续添加
- **分段请求**：自选股超过 25 只时，前端把 `/api/quotes` 拆成多段并发请求，某一段失败不影响其它段的数据展示，缺失的代码 1.2 秒后单独补拉
- **拖动排序**：按住任意标的上下拖动即可调整顺序（移动超过 6px 才算拖动，不影响单击切换标的）；拖动时源项半透明、目标位置高亮，松手后立即生效并写入 localStorage
- **行内快速添加**：标题栏「＋」展开输入框，填代码或公司名时**实时显示候选**（代码 / 公司名 / 交易所 · 类型）：
  - 候选里会标出**是否已在自选股**以及**所属分组**（如 `已在 · 科技`），新标的显示「加入」，避免重复添加
  - 点候选或 ↓↑ + 回车即可按当前选中的分组加入；直接输入合法代码回车仍可强制添加
  - 候选 = `/api/search` 结果 + **本地内置清单**（常见美股 / 指数 / 板块，含中文别名）合并去重；即使搜索接口超时或限流，输入 `AAPL`、`苹果`、`恒生` 也能立刻看到结果
  - 搜索请求 8 秒超时会中断并提示「搜索超时」，不会一直卡在「搜索中…」；接口报错时提示「搜索接口暂时不可用」，仍可直接回车添加
- **标签分组**：标题栏「分组」新建分类（最多 12 个、名称 ≤ 12 字），点行内代码旁的标签把标的归类；分组标题可折叠、重命名、删除（删除后标的回到「未分组」不会丢）；**把标的拖到别的分组的行上会同时换组并调整位置**，拖到分组标题则归入该组末尾；「按涨跌幅排序」在每个分组内部生效
- 左栏底部的「分组表现」会按分组统计平均涨跌幅与成员数量（只统计有报价的标的）
- 分组在桌面端展示（移动端列表仍是横向滚动，但标签照常显示）。分组与归属分别存在 `data-insider:watchlist-groups:v1` / `data-insider:watchlist-group-map:v1`
- **按涨跌幅排序**：表头的「涨跌幅 ↕」按钮循环切换 `手动 → 涨跌幅降序 ↓ → 涨跌幅升序 ↑ → 手动`，没有报价的标的始终排在最后；排序状态也持久化
- 在自动排序状态下拖动任意标的，会把当前展示顺序**固化**为新的手动顺序并退出自动排序，避免「刚排好又被刷新打乱」
- 拖动期间冻结列表顺序（轮询刷新不会让列表在指针下跳动）；触摸设备保留原生滚动，不做拖拽
- 相关逻辑在 `lib/watchlist.ts`（`sortWatchlist` / `moveItem` / `dropIndexAt`），纯函数便于测试

### 全球指数概览

页面顶部的宽卡片区域，一次展示 10 个指标（数据来自 `/api/indices`，30 秒刷新，与自选股请求完全独立）：

| 分组 | 指标 | 代码 |
| --- | --- | --- |
| 美股 | 标普 500 / 纳斯达克 100 / 道琼斯 30 / 罗素 2000 | `SPY` / `QQQ` / `DIA` / `IWM` |
| 亚太 | 恒生指数 / 上证指数 / 沪深 300 / 日经 225 / 韩国综合 / 新加坡 STI | `^HSI` / `000001.SS` / `000300.SS` / `^N225` / `^KS11` / `^STI` |

每张卡片包含：中文名 + 代码、现价、涨跌幅、当日迷你走势，底部还有一条随涨跌幅伸缩的彩色条；有数据就会显示，拿不到则显示 `--`（不影响其它卡片）。点击卡片即可把该指标切为当前标的查看走势。

#### 数据源与兜底

```text
/api/indices ──▶ Yahoo spark（一次拿全部 10 个，含迷你走势）
                   │ 429 / 5xx / 漏数据
                   ├─▶ 美股 4 个：Nasdaq info（按 ETF assetclass，瞬时错误自动重试一次）
                   └─▶ 亚太 + 美股兜底：Sina 快照（gb_spy / int_hangseng / sh000001 …）
```

- **DIA 曾长期刷不出来**：旧实现把指数混在自选股的批量请求里，Nasdaq 对部分 ETF 返回 `Error while calling vendor` 时该卡片就一直是空的，只有点击（触发图表请求）才会补上。现在指数走独立接口，并且有 Nasdaq → Sina 两级兜底，DIA 稳定有数据。
- `lib/sina.ts` 把新浪返回的 GBK 文本解析成统一 `Quote`（美股 `gb_*`、全球指数 `int_*`、A 股指数 `sh*` 三种字段格式），时间从北京时间转 ISO。
- Sina 只用于兜底 **恒生 / 上证 / 沪深 300 / 美股 4 个 ETF**（与 Yahoo 点位完全一致）；KOSPI、STI、日经只有 Yahoo 能提供，Yahoo 不可用时这几张卡片显示 `--`。
- 特别说明：Sina 的 `int_nikkei` 长期停在旧值（与 Yahoo `^N225` 相差约 30%），因此日经**不使用** Sina 兜底，宁可留空也不显示错误点位。
- 所有 Yahoo 请求共用一个并发闸门（最多 2 并发 + 150ms 间隔），避免一次页面加载的突发请求触发 429。

### 市场全景（右栏）

右栏由跨资产、板块热力与恐惧贪婪指数三块组成，各自独立请求与缓存，任何一块失败都不影响其它区域：

| 模块 | 内容 | 数据来源 |
| --- | --- | --- |
| **跨资产** | VIX、美债 10 年（按百分比显示）、美元指数、黄金、原油 WTI、比特币，带迷你走势；**点击任意一行即切换为该标的走势**，选中行高亮 | Yahoo spark（一次批量）；Yahoo 不可用时黄金 / 原油退到 Sina，其余留 `--`。走势同样只有 Yahoo 提供，失败时图表下方会说明原因 |
| **板块热力** | 11 个 SPDR 行业 ETF（XLK/XLC/XLY/XLP/XLF/XLV/XLI/XLE/XLB/XLU/XLRE），底色按涨跌幅深浅着色，点击切换为该标的 | Yahoo spark；不可用时退到 Nasdaq |
| **恐惧贪婪指数** | CNN Business 的 0–100 情绪分数 + 五档档位（极度恐惧 / 恐惧 / 中性 / 贪婪 / 极度贪婪）、五段刻度条与指针、近 30 日走势、昨收 / 一周 / 一月 / 一年前对比 | CNN 公开 dataviz 接口（无需 Key），独立 `/api/fear-greed`（缓存 60s，旧值最多留 1 小时），前端 5 分钟轮询并跟随「自动刷新」开关；失败只影响本卡片 |

- 板块 / 跨资产合并成一个 `/api/markets` 请求（17 个代码，30 秒刷新），失败时右栏显示「点击重试」，不影响主行情；恐惧贪婪指数单独请求（5 分钟轮询，共用行情页的「自动刷新」开关），任何一边失败都不会拖垮另一边
- 配色用 `color-mix(in srgb, var(--positive|--negative) N%, transparent)`，深浅随涨跌幅线性变化（±3% 封顶）

> 实现约束（纯函数 / 取数分层、按天去重、5 分钟轮询、异常值处理）见 [代码约定 · 恐惧贪婪指数](#恐惧贪婪指数cnn)。

### 基本面数据

图表下方的「基本面」卡片展示市值、市盈率（TTM）、预期市盈率、EPS（TTM）、股息率、Beta、平均成交量、1 年目标价，以及带现价游标的 52 周区间条。

- 数据来自 `/api/fundamentals`：优先 Yahoo `quoteSummary`（需要 crumb，服务端自动完成 A3 Cookie 握手并缓存 30 分钟）
- Yahoo 不可用时退回 Nasdaq `/quote/{symbol}/summary` + `/dividends`（拿到市值、PE、股息率、52 周区间等）；该接口没有原生 EPS 字段，会用「现价 ÷ 市盈率」等价推算，并在数值后标 `*`
- 结果按代码缓存 10 分钟，切换标的时才重新请求

### 价格提醒

图表工具栏的「提醒」按钮打开当前标的的提醒面板：

- 选择「涨到 / 跌破」+ 目标价即可新增（默认填入现价），提醒以虚线画在主图上
- 轮询拿到新报价时比较「上一次观察状态」和当前状态，**只在不满足 → 满足的瞬间触发一次**，避免打开页面就误报
- 触发后右下角弹出 toast，并在已授权时发送浏览器通知；面板里显示「已触发」的时间和现价，点「重开」可重新生效
- 未登录时提醒保存在 `data-insider:alerts:v1`，由页面轮询判断穿越；**登录后**通过 `GET/PUT /api/me/alerts` 按账号云同步，关页后由定时 Worker 评估并（可选）发邮件
- **登录后**面板底部出现「通知设置」：邮件提醒开关、免打扰时段（`22:00–07:00` 这类跨午夜窗口也支持）。免打扰期间不触发、也不推进「上次观察价」，窗口结束后按最新价补一次判断；设置保存在 `notification_preferences`

## 功能页

### 功能页总览

除首页行情看板外，另有五个独立功能页，顶部导航栏统一入口：

| 页面 | 路由 | 内容 |
| --- | --- | --- |
| 行情 | `/` | 首页看板（自选股 / 图表 / 指数 / 市场全景），支持 `?symbol=AAPL` 直达 |
| 新闻 | `/news` | **美国大公司突发 + 国际要闻 + SEC 8-K 官方备案**：11 个免 Key 源（CNBC / MarketWatch / Nasdaq / BBC / Guardian / Al Jazeera / Google News / SEC EDGAR）并发抓取，跨源标题相似度去重，按「来源权重 + 突发词 + 相关标的 + 时效 − 低价值内容」评分排序；置顶突发卡、按美东日期分组、来源徽标与相对时间、相关标的一键跳行情；右栏 SEC 8-K 快讯（事项中文标签：财报业绩 / 破产接管 / 完成收购 / 高管变动…）、热门标的、新闻源健康度；分类 tab（全部 / 突发 / 公司 / 市场 / 宏观 / 国际 / 官方 8-K）、关键词搜索（Google News 7 天窗口 + SEC 全文检索）、60 秒自动刷新 |
| 财报站 | `/earnings` | 财报日历（按日期、市值/代码/EPS 排序，标盘前盘后）、EPS 实际 vs 预期、未来季度预期、三大报表（利润表 / 资产负债表 / 现金流） |
| 量化研究 | `/research` | **自由标的池（搜索/输入代码随时增删，最多 100 只；localStorage 持久化，登录后按账号云同步到 `/api/me/research-pool`；按 8 只分批拉取；收益优先使用复权收盘价）**：因子表（共振分、动量 1M/3M/6M、年化波动、夏普、索提诺、最大回撤、回撤持续天数、胜率、Beta、年化 Alpha、区间收益，可排序、可逐只移除）、**因子说明**（27 个因子的含义 / 怎么读 / 参考区间 / 计算口径 + 「怎么看这张表」5 步 + 相关性矩阵阅读说明，点表头 i 直接定位高亮）、**相关性矩阵**（按共同交易日对齐、样本 ≥20 个交易日才计入、average-linkage 层次聚类 + 最优叶序排序、平均相关性用 Fisher z、分散度 / 有效配对覆盖度 / 最高最低相关对、悬停看共同交易日数、导出 CSV、逐行移除）、动量热力图、趋势结构（价>MA20 / 价>MA60 / 1M>0 / 6M>0 与共振分）、收益-风险象限、**等权组合 vs SPY**（净值曲线、年化 / 波动 / 夏普 / 回撤与分散化收益）、单只风险统计（含下行波动、卡玛、VaR/CVaR、偏度、峰度、跟踪误差、信息比率、上涨/下跌捕获、最长回撤与修复天数）、月度收益表、回撤水下图、60 日滚动相关性 |
| 回测 | `/backtest` | **21 种策略可多选联动**（均线交叉 / EMA 交叉 / MACD 金叉 / PPO 金叉 / TRIX 金叉 / RSI 反转 / 随机指标 / 威廉 %R / CCI / BOLL 突破 / BOLL 均值回归 / 凯尔特纳 / 唐奇安（海龟）/ 价格站上均线 / 双动量 / 绝对动量 / ROC / ADX 趋势 / 连跌反转 / 量价突破 / 突破回踩），**每个策略悬停即显示「在做什么 / 优点 / 缺点」**（说明卡片固定高度，悬停与切换策略时列表不抖动），联动方式可选「任一信号 / 全部共振」；自定义**初始资金**；**回测区间 3月 / 6月 / 1年 / 5年 / 全部**，**K 线周期可选小时线 / 日线 / 周线 / 月线**（默认日线，按区间自动过滤数据不足的组合，年化与夏普按所选周期换算）；代码输入带搜索建议，**搜索过的代码自动进入「标的库」**（最近在前，最多 40 只；支持多分组归属、分组拖动排序与整组批量回测，**每只标的可设仓位百分比、不足 100% 自动显示现金并给出仓位加权贡献**，详见下文「回测标的库与组合回测」）；净值曲线左轴金额、右轴股价、底部时间轴，含渐变填充、初始资金参考线、买卖点标记与悬浮明细；12 项指标 + 逐笔交易（股数 / 盈亏 / 收益率 / 持有天数 / 出场原因） |
| 机构持仓 | `/institutions` | **默认进入「调仓总览」Dashboard**（全部 30 位名人卡片（29 位 13F + 1 位国会披露）：**默认选中最新报告期，可切换最近 4 个季度**，每个季度选项标注已披露人数；头部显示已加载 / 已披露 / 净买入净卖出人数 / 合计净额；卡片展示所选季度净买入/净卖出、近 3 季迷你趋势、Top 加仓/减仓与数量，未披露该季的名人标注「本期未披露」并展示最新一期，不计入净额 / 人数 / Top 10；支持按净买入/净卖出筛选、按净额/名称排序，点击卡片直接进入详情；顶部另有跨机构 **加仓 / 减仓标的 Top 10**，按所选季度股数变动 × 季末价估算合计金额并显示参与机构数）；切到「名人 13F」标签（内置 30 位，含巴菲特 / 达利欧 / 索罗斯 / 西蒙斯 / 格里芬 / 德鲁肯米勒 / 霍华德·马克斯 / 张磊 / 段永平 / 李录等，支持按中英文名或基金名搜索）：左侧（移动端为横向滑动条）投资人列表，右侧投资人概览（总市值 / 持仓数 / 前十大集中度 / 报告期 / 提交日）、**前十大持仓可视化**（权重条）、**近期调仓**（最近 3 个季度对比上季 13F 的加仓 / 减仓 Top 10，含新建仓 / 清仓标签、加仓/减仓市值与近 3 季净买入/净卖出趋势）、**持仓明细**（按名称或 CUSIP 过滤、市值升/降序、占比条、股数/市值、较上季变动）；切到「按标的」可看机构持股比例、持仓变动统计、内部人买卖，带常用标的快捷切换与 400ms 防抖；**名人相关性**标签用最近 8 季 13F 反推的组合收益计算两两 Pearson 相关系数，提供相关性热力图、正/负相关 Top 5 与指标用法说明 |

接口说明：

- 13F 详情 / 总览：`GET /api/institutions/13f?investor=berkshire`、`?summary=1`（总览用精简摘要，每季保留前 10 条调仓）；带 `&refresh=1` 会绕过服务端 6 小时缓存重新请求 SEC（前端「刷新 / 刷新全部」走这个参数）
- 名人相关性：`GET /api/institutions/correlation?investor=berkshire&quarters=8`，同样支持 `&refresh=1`
- 国会披露：`GET /api/institutions/13f?investor=pelosi`（同一个路由按 `source` 分流），返回 PTR 解析出的逐笔交易、按季度汇总与原始披露文件链接；`?summary=1` 只保留季度汇总与最近 4 份文件
- 财报 / 机构持仓走 Nasdaq 公开接口；名人 13F 走 SEC EDGAR（`data.sec.gov` + Archives XML，服务端解析并缓存 6 小时，需自定义 User-Agent）
- 量化研究 / 回测全部在浏览器本地计算（`lib/quant.ts`、`lib/research-factors.ts` 因子词典、`lib/backtest.ts`、`lib/backtest-frame.ts`）；研究页按 8 只一批走 `/api/batch-chart` 并按「区间 + 代码」缓存，回测行情按所选周期（小时 / 日 / 周 / 月）走同一个 `/api/chart` 缓存
- 研究页收益优先使用**复权收盘价**（Yahoo `adjclose`），拆股 / 分红不会制造假收益；Nasdaq 兜底没有复权数据，退回原始收盘价（页面已注明）。回测仍按原始 OHLC 成交，不受影响
- 移动端底部标签栏同步为六个页面（行情 / 新闻 / 财报站 / 量化研究 / 回测 / 机构持仓），**支持两种风格切换**（顶部导航右侧可切换，localStorage 持久化）：
  - **水晶滑块**：渐隐毛玻璃底栏 + 随页面滑动的水晶指示块
  - **胶囊徽标**：悬浮胶囊容器 + 圆角方形图标徽标 + 渐变高亮（按下有压紧与水波纹反馈）
  - 两种都支持亮 / 暗配色与 iPhone 安全区；导航「行情」下拉仍可跳到首页各区块
- 13F 是季度数据，通常滞后 45 天，页面上会标注报告期
- 总览默认选中最新报告期（SEC 新季度申报到达后自动切到新季度），也可在最近 4 个季度之间切换；所有净额 / 人数 / 跨机构 Top 10 只统计该季度真正提交 13F 的名人，未披露的名人卡片标注「本期未披露」并展示最新一期，不再把不同季度混在「本季」口径里
- 近期调仓按相邻季度 13F 的股数变化判断加仓 / 减仓，加仓 / 减仓市值按季度末市值变动估算；拆股、合股与股价波动会造成口径偏差
- 同一份 13F 的同一 CUSIP 可能因不同申报主体（`otherManager`）拆成多条，服务端会按 CUSIP + 期权方向聚合成一条持仓，避免重复展示
- 名人相关性 = 用相邻季度 13F 的「申报市值 ÷ 股数」反推个券价格变化，按上季市值加权得到组合季度收益，再算两两 Pearson 相关系数（最近 8 个季度）；只含美股多头，现金/债券/做空/非美持仓未体现，样本有限，相关性不代表因果

### 新闻聚合（`/news`）

页面目标：**美国大公司每日突发消息** + **国际突发**，全部来自公开、免 Key 的接口，不依赖任何新闻 API 服务。

| 源 | 地址 | 默认分类 | 说明 |
| --- | --- | --- | --- |
| CNBC Top News | `cnbc.com/id/100003114/device/rss/rss.html` | 公司 | 公司与市场头条，摘要质量高 |
| CNBC World | `cnbc.com/id/100727362/device/rss/rss.html` | 国际 | 国际要闻 |
| MarketWatch | `feeds.content.dowjones.io/public/rss/mw_topstories` | 市场 | 市场头条 |
| MarketWatch Pulse | `feeds.content.dowjones.io/public/rss/mw_marketpulse` | 市场 | 盘中快讯 |
| Nasdaq Markets | `nasdaq.com/feed/rssoutbound?category=Markets` | 市场 | 市场与个股分析 |
| BBC Business | `feeds.bbci.co.uk/news/business/rss.xml` | 公司 | 全球商业 |
| The Guardian | `theguardian.com/world/rss` | 国际 | 国际要闻 |
| Al Jazeera | `aljazeera.com/xml/rss/all.xml` | 国际 | 中东与全球 |
| Google News | `news.google.com/rss/search?q=…`（公司）/ `topic/WORLD`（国际） | 公司 / 国际 | 聚合检索；标题去掉「 - 来源」后缀，徽标展示真实媒体名（WSJ / Reuters…）；公司检索只保留主流媒体白名单 |
| SEC EDGAR | `efts.sec.gov/LATEST/search-index?forms=8-K…` | 官方备案 | 8-K 全文检索，带公司名 / ticker / 事项编号 |

处理管线（`lib/news.ts` + `lib/news-parse.ts`）：

1. **并发抓取**：全部源同时请求，单源 8s 超时，`Promise.all` 内各自 try/catch，**单源失败只影响该源**（右栏「新闻源状态」会显示失败原因与耗时）；全部失败才返回 502。
2. **容错解析**：只用正则处理 RSS 2.0 / Atom，兼容 CDATA、未转义 `&`、相对链接、RFC822 / ISO 时间；非 ISO 时间解析失败时回退到抓取时间，未来时间夹到当前时刻。
3. **来源可信度**：Google News 是聚合器，公司检索只保留主流财经媒体白名单（Reuters / Bloomberg / WSJ / CNBC / NYT / Barron's / MarketWatch…），国际新闻走 `WORLD` 话题频道；卡片徽标展示真实媒体名，而不是笼统的「Google News」。
4. **分类**：源默认分类 + 关键词覆盖（国际 > 宏观 > 公司 > 默认）；「公司」关键词包括 earnings / guidance / acquisition / layoffs / recall / FDA 等。
5. **去重**：按「标题 Jaccard 相似度 ≥ 0.86」与「URL（去掉 query）相同」合并，保留分数高的一条，避免 CNBC / MarketWatch / Google News 重复推送同一事件。
6. **评分**：`来源权重 + 突发词(+4) + 相关标的(+2) + 时效(+2/+1/−2) − 低价值内容(−3)`。低价值内容是「分析师目标价 / 均线穿越 / 52 周新高 / Should You Buy / 个人理财专栏」这类流水线，避免挤占置顶突发位。
7. **缓存**：进程内 90s 新鲜期 + 15 分钟 stale 宽限（前端 60s 轮询，大约每两次请求命中一次缓存，避免每分钟都把 11 个源全抓一遍）；`?refresh=1` 会丢弃缓存并重新抓取（前端「刷新」按钮）。

SEC 8-K 口径：

- **大公司**（`lib/news-sources.ts` 的 `COMPANY_ALIASES`，约 58 家）：所有高信号事项都进右栏（1.01 协议 / 1.03 破产 / 2.01 收购 / 2.02 财报 / 2.05 裁员 / 5.02 高管变动…）
- **小公司**：只保留 `1.03 破产 / 接管`、`2.01 完成收购 / 处置`、`3.01 退市` 三类真正重大的事件，避免每天数百条小公司例行 8-K 淹没新闻流
- 事项编号在服务端转成中文标签，前端统一走 `t()` 支持三语；链接指向 SEC 的 filing index，不是转载页
- 有搜索词时不过滤（`?q=Apple` 直接看 Apple 的全部 8-K）

界面：

- **置顶突发卡**：取分数最高的 `hot` 新闻，红色渐变底 + 呼吸圆点，标题加大、摘要两行截断
- **新闻流**：按美东日期分组（今天 / 昨天 / 具体日期），组内**按发布时间倒序**（置顶卡单独按重要度选），每条带来源色条与徽标、相对时间（`Intl.RelativeTimeFormat`，随语言变化）、摘要、相关标的 chip（点击跳 `/?symbol=`）
- **右栏**：SEC 8-K 快讯（默认 7 条，可展开全部）、热门标的（按新闻提及次数）、新闻源健康度（`<details>` 折叠，显示每源条数与耗时）
- **工具栏**：分类胶囊 tab、关键词搜索、60 秒自动刷新开关、手动刷新；全部文案接 `t()`，桌面 / 移动端自适应（移动端单列，右栏落到主内容下方）

维护提示：新增源只需在 `NEWS_SOURCES` 里加一条（`kind: "rss"` + `url` + `category` + `weight` + `limit`），无需改解析或前端；源站改版导致字段缺失时，该源会显示为失败而不影响其它源。

#### 标题与摘要翻译（跟随界面语言）

新闻正文来自英文源站，标题与摘要会在服务端翻译成当前界面语言（简体 / 繁體），英文界面保持原文。

| 渠道 | 说明 |
| --- | --- |
| `google`（默认） | `translate.googleapis.com/translate_a/t?client=dict-chrome-ex`，免 Key，一次请求可翻 12 条，支持 `zh-CN` / `zh-TW` |
| `mymemory` | MyMemory 公共接口，免 Key，用 `\|\|\|` 分隔批量（每批 6 条），作为兜底 |
| `llm` | 复用现有 LLM Key（DeepSeek / Perplexity / OpenAI 兼容），质量最好，按 JSON 数组批量翻译 |
| `off` | 关闭翻译，始终显示英文原文 |

- 只翻标题与摘要：公司名、股票代码、SEC 8-K 公司与事项保留原文；摘要截断 160 字，且只翻前 40 条摘要以控制耗时
- 条目级缓存 6 小时（key = 语言 + 原文 hash），同一新闻不会重复翻译；简繁缓存互相独立
- 渠道按 `llm → google → mymemory` 降级，单渠道失败自动换下一个；单次请求总预算 8 秒，超出后保留英文原文
- **繁體模式不使用 MyMemory 兜底**（它常把 `zh-TW` 返回成简体），Google 失败时直接保留英文，避免简繁混排
- 语言切换只影响翻译层：11 个新闻源不会重新抓取（原始缓存 90s 复用）
- 前端会显示翻译状态（已翻译 / 部分未翻译 / 翻译服务不可用），标题悬停可看英文原文
- 本地实测：简体 / 繁體冷启动约 2–3 秒（含抓取 1.2s），标题覆盖约 99%；命中缓存后约 0.5 秒；英文界面不触发翻译

### 回测标的库与组合回测

回测页左侧的「标的库」把**最近回测**升级成可管理的列表：

- **自动收集**：在代码框里搜索并选定（或直接回车）任意标的，都会写入标的库；最新在最前，去重，最多 **40 只**
- **自定义分组（多对多）**：最多 12 个分组、名称 ≤ 12 字；点每行的分组摘要展开多选面板，勾选即可把同一标的归入**多个分组**；分组标签显示成员数量
- **拖动排序**：按住分组标签左右拖动即可调整顺序（鼠标 / 触屏都支持，位移 < 6px 视为点击），顺序随分组持久化
- **分组管理**：切到某个分组后可「重命名 / 删除分组」；删除只移除该归属，标的仍留在其它分组（没有归属时回到「未分组」），不会从标的库消失
- **整组回测**：切到分组后点「回测本组」，按 **当前区间 / K 线周期 / 策略参数** 逐只运行回测，结果表展示仓位、策略收益、买入持有、超额收益、最大回撤、夏普、交易次数，点表头排序、点任意一行把该标的切为当前回测对象；表尾给出**组合平均**（收益 / 超额 / 回撤 / 夏普取均值，交易次数求和）与**仓位加权（含现金）**
- **仓位百分比**：每行代码右侧的输入框给该标的设仓位（占本组总资金的比例，支持 1 位小数），标题条下方的进度条实时显示「仓位合计 / 现金」；同一个标的在不同分组 / 「所有标的」/「未分组」里各自独立配置，切换分组互不影响
- **现金表现**：当前口径合计不足 100% 时，列表末尾自动多出一行「现金 x%」（未分配资金按现金处理、收益记 0%）；输入框按剩余额度封顶，**任一标的都不能把合计顶过 100%**，把某只标的的仓位调小会立即释放额度
- **仓位加权**：结果表按 `Σ(仓位 × 单只收益) + 现金 × 0%` 给出相对**总资金**的收益贡献（含现金行），用于模型训练时衡量每只标的对组合的贡献；回撤与夏普无法由单只结果加权，留 `—`。仓位在点「回测本组」时随回测参数一起快照，之后改仓位不会篡改已有结果
- **口径说明**：整组回测是「每只标的独立全仓回测」（各自使用当前初始资金），用于横向对比选股与策略适配度，**不是**按权重合并的组合净值曲线；仓位只用于把单只结果换算成对总资金的贡献
- **数据量与并发**：整组走 `/api/chart`（保留 OHLCV，服务端缓存复用），前端最多 3 只并发；某只失败只影响该行（标「失败」并显示原因），不阻断其它标的
- **持久化**：`data-insider:backtest-library:v2`（`{ symbols, groups, assignment, weights }`，`assignment` 为 `代码 → 分组 id[]`，`weights` 为 `口径 → 代码 → 百分比`）；首次打开会从 v1（单分组字符串）与旧版 `data-insider:backtest-history:v1` 自动迁移，读档时会把超过 100% 的历史仓位按顺序截断
- 纯函数在 `lib/backtest-library.ts`（标的增删 / 分组 / 归属 / 仓位分配 / 过滤）与 `lib/backtest-batch.ts`（结果行 / 排序 / 仓位加权 / 分批 / 并发），均有单元测试
- 左侧栏加宽到 360px（`lg`）/ 400px（`xl`），给仓位输入框留出空间

### 国会披露（佩洛西 / STOCK Act PTR）

国会成员**不提交 13F**，所以佩洛西没有 SEC 持仓申报，只有众议院 Clerk 的**定期交易报告（PTR）**：

- 索引：`https://disclosures-clerk.house.gov/public_disc/financial-pdfs/{2026}FD.xml`（按姓名 + 选区筛出 `FilingType=P` 的申报）
- 正文：`https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/{year}/{DocID}.pdf`（很多是加密 PDF，空口令即可打开）
- 解析：`lib/congress.ts` 用 `unpdf`（pdfjs 的 serverless 封装）抽出带坐标的文本项，`lib/congress-parse.ts` 按行聚类 + 按表头 x 分列，再解析 `P / S / S (partial) / E` 交易、资产名、ticker、金额区间；资产名与金额折行、跨页续行、页间表头都会被拼接/跳过
- 口径：金额是**披露档位**（如 `$50,001 - $100,000`），展示区间并额外用中值做排序与季度汇总；没有股数、没有持仓快照，所以持仓数 / 集中度 / 13F 净额、跨机构 Top 10、名人相关性**都不含国会成员**（`FUND_INVESTORS` 只保留 `source=13f`），避免两种口径混算
- 缓存：索引与整份结果各缓存 6 小时，最多解析最近 6 份 PTR；扫描件（无文本层）会标记「解析失败」但不影响其它文件
- 页面：总览卡片带「国会披露」徽标，详情页把「前十大持仓 / 持仓明细」换成**国会交易明细**（日期 / 类型 / 标的 / 资产 / 持有人 / 金额区间 + 原始 PTR 链接），「近期调仓」按交易日期所在季度汇总

## 界面、主题与多语言

### 界面与主题

顶部导航（桌面端）由「行情」下拉（配 AI Key 时多一个「AI 解读」）与五个功能页入口（新闻 / 财报站 / 量化研究 / 回测 / 机构持仓）组成，按 OpenRouter 风格：14px 中等字重 + 图标，hover 浅底 + 底部强调色下划线。**hover / 点击「行情」展开下拉**，包含：

| 下拉项 | 跳转 | 说明 |
| --- | --- | --- |
| 个股行情 | `#chart` | 走势图与关键指标 |
| 市场全景 | `#panorama` | 跨资产与板块热力 |

> 全球指数与自选股都在首屏附近，滚动即可到达，不再单独占用下拉项（见 `components/SiteHeader.tsx` 的 `MARKET_ITEMS`）。

点击下拉项会平滑滚动并收起菜单（沿用 `scrollToSectionWithRetry`，自动减去吸顶头部高度）。原「自选股 / 全景」两个顶层入口已移除。

界面参考 [OpenRouter](https://openrouter.ai) 的设计语言：

- **字体**：Roboto（UI）+ Roboto Mono（价格、涨跌幅、指标），自托管于 `public/fonts`，不依赖外部字体 CDN
- **色板**：中性灰底 + 1px 细边框 + 靛紫 `#6366f1` 强调色（暗色模式为 `#818cf8`），涨跌沿用美股习惯（绿涨红跌）
- **组件**：12px 圆角卡片、分段式周期切换、分隔线网格指标区、行式自选股列表
- **亮 / 暗双主题**：默认跟随系统，右上角可手动切换，选择写入 `localStorage`；`app/layout.tsx` 中的首帧脚本避免主题闪烁

### 响应式布局与移动端

屏幕宽度自适应，尽量用满可视区（不再固定 1440 居中留白）：

| 宽度 | 布局 |
| --- | --- |
| ≥1536px（`2xl`） | 三栏 `320px 自选股 \| 主内容（自适应） \| 340px 市场全景`，容器上限 **2200px** |
| 1280–1535px（`xl`） | 三栏 `300px \| 主内容 \| 320px`，容器上限 1640px |
| 768–1279px（`md` / `lg`） | 两栏：`250px`（`md`）/ `300px`（`lg`）自选股 + 主内容，右栏整体落到主内容下方 |
| <768px | 单列 + **底部标签栏**（行情 / 新闻 / 财报站 / 量化研究 / 回测 / 机构持仓） |

图表高度也随断点放大：手机 260px → 平板 340px → 桌面 440px → 大屏 480px（加了 MACD / RSI 副图时会自动再加高）。

- **底部标签栏**（<768px）：行情 / 新闻 / 财报站 / 量化研究 / 回测 / 机构持仓六个页面入口，复用全站导航的两种风格（水晶滑块 / 胶囊徽标）；已为 `env(safe-area-inset-bottom)` 留出 iOS 安全区
- **点击即看**：手机端在**自选股 / 指数条 / 板块热力 / 跨资产**里点任一标的，都会自动选中并平滑滚动到图表区；桌面端因为两/三栏同屏，不做跳转
- **滚动定位**：所有锚点跳转都走 `lib/scroll.ts` 的 `scrollToSection()`，会读取吸顶头部的**实际高度**再减去 12px 间距，所以手机上（头部两行）也不会被搜索栏挡住标题；点标的跳图表用的是 `scrollToSectionWithRetry()`：先立即滚（不等行情接口），再在 300ms / 700ms 校正位置，避免骨架屏换成真实图表后位置漂移
- **自选股 横向滑动 ↔ 竖向列表**：手机端标题栏多一个切换按钮，改成竖向列表后会显示分组标题，可在侧栏内滚动；选择持久化（`data-insider:watchlist-layout:v1`）
- **图表专注模式**：图表工具栏的「专注模式」按钮把行情卡铺满整个视口（图表高度按 `100vh` 计算），Esc 或「退出专注」关闭，移动端看图更清楚
- **触摸手势**：
  - **单指左右拖动** = 平移图表（纵向滑动仍然滚页面，靠 `touch-action: pan-y` 区分方向；横向位移为主才接管）
  - **双指捏合** = 缩放（双指按下期间临时 `touch-action: none`，避免捏合时页面跟着滚）
  - 自选股拖拽排序只在鼠标/笔启用，避免和页面滚动打架
  - **双指**：捏合缩放 + 双指左右滑平移，此时**不显示单根 K 线信息**
  - **单指长按（约 260ms）后左右滑动**：进入「看单根」模式，十字线与悬浮明细跟随手指，**图不跟着平移**；快速单指横滑仍是平移
  - **手势锁**：一次手势里出现过双指捏合后，在所有手指抬起前不再接管平移，避免「松开一根手指后瞬间跳动」
  - 缩放按钮 **− / +** 放在图表上方的工具栏里（不再压住右侧价格刻度），图表下方有一行手势提示，文案会随语言切换
- 平板（≥768px）即进入两栏布局，右栏（跨资产 / 板块热力）自动落到主内容下方

### 多语言（简体 / 繁體 / English）

头部右侧的地球按钮可切换语言，三个选项：

| 选项 | `<html lang>` | 说明 |
| --- | --- | --- |
| 简体中文 | `zh-Hans` | 默认 / 源语言 |
| 繁體中文 | `zh-Hant` | 独立词典 |
| English | `en` | 独立词典 |

- 首次访问按浏览器语言自动选择（`zh-*` → 简体，`zh-TW/HK/MO` → 繁体，`en-*` → 英文），之后记住选择（`localStorage: data-insider:locale:v1`）
- 首帧前就用内联脚本设置 `<html lang>` 与 `data-locale`，避免语言闪烁
- 实现：`lib/i18n.ts` 用**中文原文作为 key**（组件里 `t("自选股")`），缺翻译时自动回退中文，不会出现空白或 key 泄漏；`components/LocaleProvider.tsx` 提供上下文，`components/LocaleSwitcher.tsx` 是切换按钮
- 当前已覆盖：导航 / 页面标题、自选股面板（含分组、添加框、搜索建议）、图表工具栏与坐标悬浮、全球指数、板块热力、跨资产、技术面、基本面、价格提醒、搜索框、页脚等主要文案
- 前端界面文案已 100% 接入（`npm run check:i18n` 可验证）；服务端返回的错误文本目前仍是中文，前端按错误码展示时会保留原文

## 部署

### Cloudflare Workers（OpenNext）

本项目使用 **`@opennextjs/cloudflare`（OpenNext 适配器）** 部署为 Worker + Static Assets，不是 Cloudflare Pages / `next-on-pages`，**不需要**把 API 路由改成 Edge Runtime。

仓库中已包含：

- `wrangler.jsonc`：Worker 入口 `.open-next/worker.js`、`nodejs_compat`、静态资源 `ASSETS` 绑定
- `open-next.config.ts`：OpenNext 构建配置（当前无 ISR，默认配置即可）
- `public/_headers`：`/_next/static/*` 与 `/fonts/*` 长缓存
- `package.json` 脚本：`build:cf` / `preview:cf` / `deploy:cf` / `deploy:ci` / `upload:cf`

#### Workers Builds 面板怎么填

| 字段 | 填写 |
| --- | --- |
| Build command | `npm run build:cf`（必须是这个，否则 deploy 阶段必挂） |
| Deploy command | `npx wrangler deploy --keep-vars`（保持默认即可，生产用） |
| Preview command | 留空（Cloudflare 会用默认的 `npx wrangler versions upload`） |
| Root directory | `/` |
| Build watch paths | include `*`，exclude `node_modules/**, .git/` |

> ⚠️ Build command 必须是 `npm run build:cf`（`npm run build` 只产 `.next`）。OpenNext 产物缺失、预览 `_headers` 报错、`previews` 块缺失等排查见 [常见问题（FAQ）](#常见问题faq)。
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

#### Cloudflare 环境变量

在 Worker 的 **Settings → Variables and Secrets** 添加（仅运行时需要，构建阶段不需要）：

| 变量 | 类型 | 说明 |
| --- | --- | --- |
| `LLM_API_KEY` | Secret | 可选，通用大模型 Key（对所有 provider 生效） |
| `LLM_PROVIDER` | Text | 可选，AI 解读 provider：`perplexity`（默认）/ `deepseek` / `custom` |
| `LLM_MODEL` | Text | 可选，AI 解读模型，默认 `sonar` |
| `LLM_BASE_URL` | Text | 可选，OpenAI 兼容地址；`custom` 必填 |
| `PERPLEXITY_API_KEY` | Secret | 可选，Perplexity 专用 Key |
| `DEEPSEEK_API_KEY` | Secret | 可选，DeepSeek 专用 Key |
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

> 这些是**运行时**变量：配好后访问 `/api/config`，`auth` 字段应为 `true`；如果是 `false`，先确认 `AUTH_ENABLED=1` 与三个 `SUPABASE_*` 都加在 Worker 的 **Variables and Secrets**（而不是仅 Build variables），详见 [supabase-field-notes.md](docs/operations/supabase-field-notes.md)。

#### 本地与命令行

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

#### 注意事项

- 建议使用 **Workers Paid** 计划：免费套餐单请求 10ms CPU，`MAX` 周期解析较大的 JSON 时可能超限；付费为 30s。
- `lib/cache.ts` 是 per-isolate 内存缓存，Workers 上实例更多，命中率低于单实例 Node；如需跨实例缓存，可按 OpenNext 文档接 R2 incremental cache。
- 云厂商出口 IP 可能被 Yahoo / Nasdaq 限流。部署后先访问 `/api/quotes?symbols=AAPL` 验证；若两个源都被封，建议在 `lib/market.ts` 再接入一个带 Key 的数据源（Finnhub / Twelve Data / Polygon）作为第三层兜底。
- Workers 免费计划子请求上限 50/请求，本项目正常情况 ≤ 12 个。
- `AUTH_ENABLED=0` 时页面与 API 行为与匿名版完全一致（`/api/me/*` 返回 404 `auth_disabled`）；打开登录后 Worker 会多出 Supabase 的若干子请求（登录态校验 + 自选读写），仍在免费额度内。

### 部署后确认新版本真的生效

- Workers Builds 的 check run 变 `completed / success` 后，边缘还有 30–60 秒传播与缓存，别立刻下结论。
- 用一个**只有新版本才有的探针**判断，并加随机 query 绕缓存：

  ```powershell
  Invoke-WebRequest -UseBasicParsing "https://offlineinvest.com/api/fear-greed?t=$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())"
  ```

  本次探针是响应头 `X-Data-Source: cnn`；首页 SSR HTML 只能证明组件存在，不能证明版本（数据区是客户端加载的）。

- 构建命令必须是 `npm run build:cf`；`npm run build` 只产 `.next`，随后的 `wrangler deploy` 会报 `Could not find compiled Open Next config`。

### 质量闸门（GitHub Actions CI）

`.github/workflows/ci.yml`：PR 与 push `main` 时跑**三道闸门**，不部署、不需要任何密钥（测试用 fetch stub），通常 30 秒内完成。

```yaml
npm ci → npm run typecheck → npm run check:i18n → npm test
```

- 与 Cloudflare Workers Builds **互相独立**：CI 负责"代码对不对"，Workers Builds 负责"打包上线"
- 任何一项红都不要合并；本地也可以用同样三条命令先自测
- 2026-11 加的：之前仓库完全没有 CI，回归只能靠人肉跑

### 依赖与安全

```powershell
npm audit --omit=dev        # 看运行时与构建链的已知漏洞
```

- 2026-11-29 处理完：`@opennextjs/cloudflare` 升到 1.20.19、`wrangler` 升到 4.169，审计项 **10 → 2**
- 剩余 2 个是 `next → postcss`（`GHSA-qx2v-qp2m-jg93`），`fixAvailable` 指向 **Next 16（大版本）**，需要单独排期
- 判断严重性时先看**链路位置**：Worker 运行时是 workerd，`wrangler → miniflare → undici` 这类只影响构建机，不等于线上可被利用

### 收尾检查清单（每次任务必做）

完整命令与解释见 [docs/operations/git-hygiene.md](docs/operations/git-hygiene.md)，一句话版：

```powershell
git status -sb                 # 期望 ## main...origin/main
git branch -a                  # 期望只有 main + origin/main
git stash list                 # 期望空
git for-each-ref --format='%(refname)' | Where-Object { $_ -notmatch '^refs/(heads|remotes|tags)' }   # 期望空（有 refs/agents/*、refs/cline/* 就是检查点残留）
git ls-remote --heads origin   # 期望只有 refs/heads/main
```

不符合就跑：`git fetch --prune origin` → 删本地已合并分支 → `git update-ref -d <检查点引用>` → `git gc --quiet`。

> 这一轮踩过的所有坑（表权限 403、变量被清空导致 503、PR 构建红叉、邮件链路没验证、缓存导致误判等）整理在
> [docs/operations/lessons-learned.md](docs/operations/lessons-learned.md)，新功能上线前建议扫一遍第 5 节「上线前自检」。

### 生产域名

- 主站：`https://offlineinvest.com`（Cloudflare Workers Custom Domain，绑定到 `data-insider`）
- 旧的 `https://data-insider.yuhaitao521ok.workers.dev` 会 **307 临时重定向**到主域（保留路径与查询串），这样老书签、老分享链接、老邀请链接都会自动落到新域名
  - 用 307 而不是 301/308：浏览器不会永久缓存，将来想换回或换别的域名不会有人被卡在旧跳转上
  - 只有 `GET / HEAD` 会跳；`/api/*`、`/_next/*`、PR 预览域名、staging Worker 都不跳
  - 规则在 `lib/legacy-redirect.ts`，可用 `wrangler secret put CANONICAL_HOST` / `LEGACY_HOSTS`（逗号分隔）覆盖默认值，无需改代码
- 分享 / 邀请 / 邮件链接都用**请求 origin** 生成，换域名无需改代码；**注意**：cookie 与 localStorage 按域名隔离，新域名下需要重新登录

### 健康检查与告警

`GET https://offlineinvest.com/api/health`（公开、无密钥、`no-store`）：

| 字段 | 含义 |
| --- | --- |
| `status` | `ok` / `degraded`；**degraded 时 HTTP 返回 503**，任何 uptime 服务都能按状态码告警 |
| `auth.supabaseReachable` | Supabase auth 是否可达（Free 项目被暂停时这里最先变 `false`） |
| `database.reachable` / `latencyMs` | 真实查一次 Postgres（读最新 `job_runs` 行），不是只看 auth 端点 |
| `cron.lastRunAgeMinutes` / `stale` | 提醒 Worker 最近一次心跳距今多久；超过 30 分钟算 `stale` |

**已内置告警（推荐，无需额外账号）**：alerts Worker 每 10 分钟通过 service binding 打一次 `/api/health`，不健康时给 `ADMIN_ALERT_EMAIL` 发邮件（冷却 60 分钟）。它每 5 分钟跑一轮，比任何外部 cron 都及时，也不受 GitHub 定时任务延迟影响。另外，当行情源**连续 6 轮**（约 30 分钟）全部失败时会单独发一封「价格提醒暂停评估」告警（冷却 120 分钟），避免静默漏报。

可选的第二层：`docs/operations/uptime-workflow.yml` 是一个 GitHub Actions 模板（每 15 分钟打一次，失败会让 workflow 失败 → GitHub 邮件）。放在 `docs/` 而不是 `.github/workflows/`，因为推送 workflow 文件需要 token 具备 `workflow` scope；启用方式见文件顶部注释。

> 想要分钟级 / 多渠道告警（短信 / Slack / 微信），把 UptimeRobot / BetterStack / Cronitor 指向同一个 URL 即可：按 HTTP 200/503 判断，或用 keyword 监控 `"status":"ok"`。

> 想要分钟级或多渠道告警（短信 / Slack / 微信），把 UptimeRobot / BetterStack / Cronitor 指向同一个 URL 即可：按 HTTP 200/503 判断，或用 keyword 监控 `"status":"ok"`。GitHub 的 cron 是"尽力而为"，高峰期可能延迟十几分钟，但对"项目被暂停"这类事故足够。

### 运营后台（`/admin`）与平台角色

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
- **后台配色**：头部右侧 6 个色块（跟随站点 / 靛蓝 / 蔚蓝 / 翠绿 / 玫红 / 琥珀 / 石板灰）+ 亮暗切换
  - 强调色通过后台根节点的 `data-admin-accent` 覆盖 CSS 变量（`app/globals.css`），**只作用于 `/admin`，不影响主站**
  - 选择存在 `localStorage` 的 `data-insider:admin-accent`；非法值自动回落到「跟随站点」
  - 亮暗开关复用全站 `data-insider:theme`，与主站共用同一个偏好

鉴权在服务端完成：未登录 → 提示登录；无控制台权限 → 提示无权限（**不加载任何数据**）；`/api/admin/overview` 与 `/api/admin/roles` 各自校验（401 / 403）。页面 `noindex`。

### Staging（常驻预览站）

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

### 定时提醒 Worker（Phase 2）

`workers/alerts/` 是独立于主站的小 Worker：Cloudflare Cron **每 5 分钟**在**美股交易时段**评估云端价格提醒（关页也能触发），批量拉报价 → 写 `alert_events` → 记 `job_runs` 心跳；非交易时段只写一条 `skipped` 心跳，不碰上游。成本与配额说明见 [docs/operations/cost-guardrails.md](docs/operations/cost-guardrails.md)，细节见 [workers/alerts/README.md](workers/alerts/README.md)。

```bash
# 主 Worker 先加 Secret：INTERNAL_API_TOKEN=<随机串>（Settings → Variables and Secrets）
npm run deploy:alerts   # wrangler deploy --config workers/alerts/wrangler.jsonc
npm run dev:alerts      # 本地 Cron 调试（--test-scheduled）
```

- 该 Worker 需要几个 Secret：`SUPABASE_URL`、`SUPABASE_SECRET_KEY`、`INTERNAL_API_TOKEN`、`UNSUBSCRIBE_SECRET`（`npx wrangler secret put <NAME> --config workers/alerts/wrangler.jsonc`），其中 `INTERNAL_API_TOKEN` / `UNSUBSCRIBE_SECRET` 必须与主 Worker 完全一致。
- 邮件（可选）：再加 `RESEND_API_KEY` 与 `ALERT_EMAIL_FROM`（Resend 验证过的域名）；不配则只把触发结果写进 `job_runs`，不发信。
- Web Push 尚未接入；邮件底部带 `/unsubscribe?token=` 退订链接。

### Vercel / 其他平台

1. 将仓库导入 Vercel，框架会自动识别为 Next.js；
2. 在 Project Settings → Environment Variables 添加 `LLM_API_KEY` 或对应 provider 的专用 Key（见上文环境变量表，均可省略）；
3. Deploy。

也可以部署到任何支持 Node.js 20+ 的平台（需 Node Runtime；Cloudflare Workers 请使用上面的 OpenNext 方案）。

## 开发指南

### 本地怎么跑完整校验（提交前）

```bash
npm run typecheck   # tsc --noEmit
npm test            # esbuild 打包 tests/*.test.ts + node --test
npm run check:i18n  # 三语覆盖检查
npm run build       # 或 npm run build:cf（要部署 Cloudflare 时）
```

### 代码约定

以下约定适用于所有新增功能与改动（AI 助手同样遵守）：

#### 多语言文案

**任何新功能、新面板、新提示都必须同时提供 简体 / 繁體 / English 三套文案**：

- 界面文案一律走 `t()`（`const { t } = useI18n()`），不要硬编码中文，包括 `aria-label` / `title` / `placeholder`
- 同一个改动里把中文原文作为 key 补进 `lib/i18n.ts` 的 `ZH_HANT` 与 `EN` 两本词典（缺词条会静默回退中文，视为 bug）
- 来自配置/数据的标签（周期、间隔、指标名、板块与指数名、交易时段）在渲染处包一层 `t()`
- 提交前运行 `npm test`（单元测试：AI 解析 / 回测引擎 / 21 个策略的边界健壮性 / 指标层异常周期 / 13F 解析等）与 `npm run check:i18n`，要求 **0 缺失 + 覆盖率 100%**；CI 可用 `npm run check:i18n -- --strict`（有缺失直接失败）
- 这条约定同时写在 `.github/copilot-instructions.md` 里，后续开发（包括 AI 助手）会默认遵守

#### 恐惧贪婪指数（CNN）

- `lib/fear-greed.ts` 只放纯函数 / 类型（客户端会 import）；**不要**在里面 import fetch / `cached`，取数放 `lib/cnn.ts`，否则服务端代码会被打进客户端 bundle。
- CNN 的 `fear_and_greed_historical.data` 盘中会给多个点：按天去重（保留最后一个），并以最新点回溯 30 天，不能简单 `slice(-30)`（30 个自然日通常只有 21 个交易日）。
- 轮询 5 分钟即可，并且要跟随行情页的「自动刷新」开关；固定 60 秒既浪费又违背「可一键暂停」。
- 展示用 1 位小数，指针位置 `clamp(0,100)`；`NaN` 归档「中性」，不要当作极度恐惧。
- CNN 对缺少 UA / Referer 的请求返回 418；云端出口 IP 可能被地区风控，失败只影响这张卡片（卡片内重试），不要并入 `/api/markets`。

#### 编辑与验证

**分批编辑大文件后立刻 typecheck**：本次用多次 `editor` 替换重写组件时，第二次替换把三元的 `) : (` 一起删掉，直接报 `TS2657 / TS1005`。分批改 JSX / TSX 时：**每次写完先 `npm run typecheck`**，不要攒到最后。

### 协作流程（每次改动必须遵守）

**每一次修改都必须有 issue 与 pull request 记录**，不允许只推送代码没有留痕：

1. **先建 issue**：描述问题 / 需求与验收标准（bug 用 `bug(...)`、功能用 `feat(...)`、文档用 `docs(...)` 前缀）
2. **从 `main` 开分支**：命名 `cline/<简短描述>`（如 `cline/llm-provider`）
3. **本地先过闸门**：`npm run typecheck` + `npm test` + `npm run check:i18n`；涉及界面或构建产物时再加 `npm run build`（Cloudflare / OpenNext 相关用 `npm run build:cf`）
4. **提交 PR**：正文写清变更点与验证证据（上面几条命令的结果），并用 `Closes #N` 关联 issue
5. **自己合并**：PR 开出且本地闸门通过后，直接 `gh pr merge <n> --merge --delete-branch`（仓库用 merge commit），不要把手上的任务挂在 open PR 上
6. **合并后删除分支**（仓库已开启自动删除），Cloudflare / Vercel 会自动构建并部署 `main`
7. **收尾核对**：`git pull` 后确认 `HEAD == origin/main` 且工作区干净

**以下情况才把 merge 交回人工判断：**

- 需求 / 方案有歧义，或涉及需要拍板的取舍
- 破坏性变更（删数据、改公开接口、动 CI/CD 密钥）
- 需要平台后台操作（Cloudflare Dashboard 构建命令、Vercel 设置、DNS、Secrets、账单）
- 本地闸门多次修复仍不通过

### Git 与分支

1. **开工前先同步，别在旧 main 上写代码**

   ```bash
   git fetch origin --prune
   git pull --ff-only
   git log --oneline origin/main -15
   ```

   这次就因为本地 `main` 落后 4 个提交（云端已合并 #114 / #115）还在旧提交上开工，做了一版重复实现，最后只能融合重做。

2. **先查是不是已经有人做了**

   ```bash
   git ls-tree -r origin/main --name-only | Select-String -Pattern '关键词'
   gh pr list --state all --limit 10
   ```

   同名功能 / 页面优先在 `origin/main` 的文件和最近的 PR 里找，别急着新建文件。

3. **本地跑通 ≠ 交付完成**：完成的定义是 issue → 分支 → PR → 合并 → 线上验证。只在本地 commit（甚至没 push）等于没做。`gh pr create` 之后要用 `gh pr list --head <branch>` 确认 PR 真的建出来了（命令失败可能被终端吞掉，这次就漏过一次）。

4. **合并前先切回 main**，避免 `--delete-branch` 删掉当前分支：

   ```bash
   git checkout main
   gh pr merge <n> --merge --delete-branch
   git pull --ff-only
   git rev-parse HEAD; git rev-parse origin/main   # 两者必须一致
   ```

   > 两个常见副作用：`gh pr merge` 内部会 fetch，紧接着执行 `git pull` 可能报 `cannot lock ref 'refs/remotes/origin/main'`（**合并其实已经成功**，重跑 `git fetch origin --prune` + `git merge --ff-only origin/main` 即可）；`--delete-branch` 只保证删除远程分支，本地同名分支可能残留，用 `git branch -D <branch>` 收尾。

5. **删分支前确认已被吸收**：`git branch --merged main`；未推送的实验分支要确认内容已被后续实现覆盖再删。

6. **清理与验证必须串行**：同一个工具调用里的多条命令可能并行执行，验证会读到清理前的快照（这次出现「分支已删但 `git branch` 还显示」的假象）。把清理和最终校验放进同一条命令按顺序跑。

### Git Graph 里多出来的分支名（远端分支已删，本地引用没清）

**症状**：PR 合并后 GitHub 已经自动删掉 head branch，但 VS Code Git Graph / GitLens 里那个分支名（例如 `cline/f49r36sr`）还挂在一个提交旁边，看起来像「本地还有分支 / 还有没提交的东西」；而 `git status` 其实是 `nothing to commit, working tree clean`。

**原因**：`refs/remotes/origin/*` 只是上一次 `git fetch` 留下的本地快照，GitHub 删远端分支不会通知你的仓库。Git Graph 画标签读的是 `git for-each-ref refs/remotes refs/heads`，所以过期的远端跟踪引用（stale remote-tracking ref）会继续标在它指向的那个提交上；图里省掉 `origin/` 前缀，看着就像本地分支。

**代码没有丢**：那个提交是合并提交（merge commit）的第二个父提交，已经进入 `main` 历史，`git log` 照样能看到；需要清掉的只是这条引用。

先确认没有真实的本地分支和未提交改动：

```powershell
git status -sb                                                  # ## main...origin/main = 干净
git for-each-ref --format='%(refname) %(objectname:short)' refs/remotes refs/heads
git branch -a --contains <commit>                               # 只列出 main / origin/main 即可
```

清理引用：

```powershell
git fetch --all --prune
```

输出里会出现一行 `- [deleted] (none) -> origin/cline/xxx`，刷新 Git Graph 后那个标签就消失了。

- **根治**：`git config --global fetch.prune true`，之后每次 fetch（含 VS Code 自动 fetch）都会顺手清理已删除的远端分支引用。
- **别做**：不要为了它 `git branch -D`（本来就没有本地分支），更不要 reset / rebase 去「去掉」那个提交 —— 它已经在 `main` 历史里。
- **顺带**：Git Graph 顶部的 `Working Changes` 只是分组标题，不代表有改动；判断有没有未提交内容只看 `git status`。

### Cline 检查点不是分支（GitLens 里那一堆线）

- `cline checkpoint session=...`、`untracked files on cline checkpoint`、`index on main: ...` 是 Cline 的 `refs/cline/checkpoints/*`，用于「Restore Checkpoint」，**不是分支**。
- 查看：`git for-each-ref --format='%(refname)' | Select-String cline`
- 清理（旧检查点将无法恢复，代码本身不受影响）：

  ```powershell
  git for-each-ref --format='%(refname)' refs/cline/checkpoints | ForEach-Object { git update-ref -d $_ }
  ```

- 不想反复出现：在 Cline 设置里关闭 Checkpoints，或定期清理。

### Windows（PowerShell 5.1）终端

- **中文乱码 / `npm` 显示成 `pm`**：控制台按 GBK 解码 node 的 UTF-8 输出。把下面写进 `$PROFILE.CurrentUserAllHosts`（`C:\Users\<你>\Documents\WindowsPowerShell\profile.ps1`），新开终端生效：

  ```powershell
  $utf8 = New-Object System.Text.UTF8Encoding $false
  [Console]::OutputEncoding = $utf8
  $OutputEncoding = $utf8
  $env:NO_COLOR = '1'
  $env:npm_config_progress = 'false'
  ```

- `npm test` 的横幅带 `\r`，在捕获的日志里会显示成 `pm test`；用 `npm test --loglevel=error` 或直接 `node scripts/test.mjs`。
- `git` / `gh` 的 stderr 在 PowerShell 会显示成红色 `NativeCommandError`（例如 `Switched to a new branch`），不代表失败；用 `2>&1 | Out-String` 合并输出，以实际结果为准。
- `gh api --jq '.a[] | "\(.x) | \(.y)"'` 的格式串会被 PowerShell 拆成多个参数 → 用 `gh api ... | ConvertFrom-Json` 再格式化。
- 多行 PR / issue 正文用 `--body-file` + 无 BOM UTF-8，避免引号与 here-string 被吞：

  ```powershell
  [System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding($false)))
  gh pr create ... --body-file $path
  ```

## 常见问题（FAQ）

> 部署与使用中最常遇到的问题；实现约定见 [开发指南](#开发指南)。

### 🔴 Build 一开始就失败：`The build token selected for this build has been deleted or rolled`

**现象**：构建日志只有三行，连 `npm ci` 都没开始：

```text
Initializing build environment...
Success: Finished initializing build environment
Failed: The build token selected for this build has been deleted or rolled and cannot be used for this build. Please update your build token in the Worker Builds settings and retry the build.
```

Worker → Settings → Build → **API token** 下拉里仍然显示着 `data-insider build token`，看起来「明明有一个」，但重新选中、点保存、再 Retry 都继续报同一句。

**原因**：Workers Builds 部署时用的不是你的 `CLOUDFLARE_API_TOKEN`，也不是 R2 的 Access Key，而是首次连接 Git 仓库时自动创建的 **build token**。它被删除或 Roll 之后，构建设置里只剩一个悬空的 UUID，前端会继续把缓存的名字显示在下拉里，但后端已经拿不到可用密钥 —— 所以「有一个、但不生效」。

三个最容易混的凭据：

| 凭据 | 用途 | 在哪管理 | 删除 / Roll 的后果 |
| --- | --- | --- | --- |
| **build token**（`data-insider build token` / `Workers Builds - <日期>`） | Workers Builds 的 Deploy 步骤代替你执行 `wrangler deploy` | Worker → Settings → Build → **API token** | 所有构建在初始化后立刻失败（就是本节这个问题） |
| **User API token**（例：`Cloudflare Agent Token …`） | 你或工具调用 Cloudflare REST API（含 Builds API） | My Profile → **API tokens** | 对应脚本 / 工具认证失败；和构建无关 |
| **R2 token**（`tidewhale-backup`，含 Access Key ID / Secret） | GitHub Actions 备份用 S3 兼容接口上传到 R2 | R2 → **Manage R2 API Tokens** | Supabase 备份 workflow 立刻失败；和构建无关 |

**解决**（约 30 秒，只需要重试最新那一次构建）：

1. Worker → **Settings → Build → API token**：先刷新页面（清掉下拉里缓存的名字），再点开下拉 → **Create new token**（或右侧 ✏️ 图标），命名如 `data-insider build token v2`，选中。
2. 核对同页：Build command `npm run build:cf`、Deploy command `npx wrangler deploy --keep-vars`、Preview command `npx wrangler preview`。
3. 点页面下方的 **Save**（保存后的设置在下一次构建生效；Retry 时读取的是点 Retry 那一刻的配置）。
4. 回到 Deployments，对**最新**那次失败点 **Retry** —— 不需要逐条重试历史失败构建，最新这次包含全部提交。

成功时日志尾部：`OpenNext build complete` → `Worker saved in .open-next/worker.js` → `Building list of assets...` → `Deployed data-insider`。

**不要做**：

- 不要拿 R2 的 Access Key / Secret 当 build token：R2 token 没有 `Workers Scripts: Edit`，会变成 `Authentication error [code: 10000]`。
- 不要用 My Profile 的 `+ Create token` 手拼 build token：那是通用 token，权限要自己配，很容易漏 `Workers Scripts: Edit`。在 Worker 的 Build 设置里创建会自动套用正确权限。
- 不要把 `CLOUDFLARE_API_TOKEN` 写进 Build variables：它会盖掉 Workers Builds 自己的认证链路。

**兜底**（下拉里没有新建入口时，任选其一）：

- **断开重连**：Settings → Build → **Disconnect** → 再 **Connect** GitHub，重填上面三条命令（会重建 build token，但构建设置需要重填）。
- **走 Builds API**（需要 user-scoped token：`Workers Builds Configuration: Edit` + `Workers Scripts: Read`，账号级 token 会报 Invalid token）：

```bash
# 1) 新建 build token
curl -s "https://api.cloudflare.com/client/v4/accounts/{account_id}/builds/tokens" \
  --header "Authorization: Bearer $CF_API_TOKEN" \
  --request POST --header "Content-Type: application/json" \
  --data '{"build_token_name":"data-insider build token v2"}'

# 2) 绑到生产构建与 PR 预览（script_tag 来自 GET /accounts/{account_id}/workers/scripts 里 id=data-insider 的 tag）
curl -s "https://api.cloudflare.com/client/v4/accounts/{account_id}/builds/workers/{script_tag}" \
  --header "Authorization: Bearer $CF_API_TOKEN" --request PATCH \
  --header "Content-Type: application/json" \
  --data '{"production_settings":{"build_token_uuid":"<新 token uuid>"},"previews_base_config":{"build_token_uuid":"<新 token uuid>"}}'
```

### 🔴 Cloudflare 部署报 `Could not find compiled Open Next config, did you run the build command?`

**现象**：Workers Builds 日志里 Build 步骤是 `Success`，但 Deploy 阶段（`npx wrangler deploy`）出现 `OpenNext project detected` 后立刻失败。

**原因**：`wrangler deploy` 检测到 OpenNext 项目会自动转调 `opennextjs-cloudflare deploy`，这条命令**只上传、不构建**，必须依赖 `.open-next/worker.js`、`.open-next/.build/open-next.config.edge.mjs` 这些产物。如果 Build command 设成了 `npm run build`（只跑 `next build`，只产 `.next`），产物不存在，就会报这个错。

**解决**（Workers & Pages → `data-insider` → Settings → Build）：

| 字段 | 必须填 |
| --- | --- |
| Build command | `npm run build:cf` |
| Deploy command | `npx wrangler deploy --keep-vars` |
| Preview command | `npx wrangler preview`（不想让 PR 部署预览就留空） |

保存后点 **Retry deployment**。成功的日志会长这样：`OpenNext build complete` → `Worker saved in .open-next/worker.js` → `Building list of assets...`。

> 不想依赖 Build / Deploy 两步共享产物，也可以把 Deploy command 设成 `npm run deploy:cf`（内部自带一次 `opennextjs-cloudflare build`，代价是多构建约 1 分钟）。
>
> 本地自查：`mv .open-next/.build /tmp/x && npx wrangler deploy` 能 100% 复现；把目录挪回来就恢复（会继续走到提示需要 `CLOUDFLARE_API_TOKEN` 的那一步）。

### 🟥 PR / 非生产分支的 preview build 每次都在 deploy 阶段失败（`module with name '_headers' ...` / `[code: 10021]`）

**现象**：`main` 的生产构建是绿的，但每个 PR（非生产分支）的 `Workers Builds: data-insider` 预览构建都在 Build 成功后几秒内变成 failure，PR 上还会看到一个一直停在 `in_progress` 的同名 check（Cloudflare 的重复 check，不影响结论）—— 也就是「preview build 永远跑不完 / 每次都失败」。

**原因**：Workers Builds 的预览构建走 `npx wrangler preview`（Worker Previews，open beta）。这条命令会把静态资源目录里的 `_headers` / `_redirects` 当成 **Worker 模块**上传，Previews API 直接拒绝：

```text
✘ A request to the Cloudflare API (.../previews/<preview-name>/deployments) failed.
  module with name '_headers' must have content type 'text/plain' [code: 10021]
```

生产部署走的是 `wrangler deploy`，这两个文件会放进 assets 配置，所以 `main` 从来不受影响 —— 这就是「只有 preview build 永远失败」的原因。本项目 `public/_headers`（`/_next/static/*`、`/fonts/*` 长缓存）正好会触发它；上游 issue：[workers-sdk#15791](https://github.com/cloudflare/workers-sdk/issues/15791)（修复 PR #16086 未合并，wrangler 4.152 / 4.162 都还是老行为）。

**仓库已做的处理**：`npm run build:cf` 末尾会执行 `scripts/cf-preview-assets.mjs`。当它在 Workers Builds 里检测到 `WORKERS_CI_BRANCH` 不是生产分支（默认 `main`，可用 `PRODUCTION_BRANCH` 覆盖）时，从 `.open-next/assets` 移除 `_headers` / `_redirects`，预览请求里只剩 `worker.js`；生产分支与本地构建完全照旧，`public/_headers` 的长缓存头在生产仍然生效。

**如果仍然失败**（顺序执行，都不需要改代码）：

1. 把 Workers Builds 的 **Preview command** 改成 `npx wrangler versions upload`：稳定命令，同样走 assets 配置，产出 Version URL（`<version>-data-insider.<subdomain>.workers.dev`）而不是 Preview URL。
2. 在控制台完成 Worker Previews 的一次性开启：Workers & Pages → `data-insider` → Settings → Builds → 「Set up Worker Previews」，确认 Preview command 是 `npx wrangler preview`（老 Worker 没做过这一步时预览部署会被拒）。
3. 不想要 PR 预览部署：清空 Preview command，PR 只构建、不部署，生产不受影响。

### Cloudflare 在 PR / 非生产分支报 `Your Wrangler configuration is missing a previews block`

Worker 开了 Observability + Preview URL 时，非生产分支走 Preview 部署（`npx wrangler preview`），要求 `wrangler.jsonc` 显式声明 `previews.observability`。仓库已内置该块；如果仍失败，可在 Workers Builds 里**清空 Preview command**（PR 只构建、不部署预览，生产不受影响），或把 Preview command 改成 `npx wrangler versions upload`。

### `npm run build` 和 `npm run build:cf` 有什么区别？

- `npm run build`：只跑 `next build`，产出 `.next`，**只适合本机 `npm start` / Vercel**
- `npm run build:cf`：先 `next build`，再用 OpenNext 转成 Worker 结构（`.open-next/worker.js` + 静态资源），最后跑 `scripts/cf-preview-assets.mjs` 清理预览构建不需要的路由文件，**部署 Cloudflare 必须用这个**

### 行情 / 指数空白或总是显示 Nasdaq 来源？

Yahoo 可能限流或临时不可用，项目会自动降级到 Nasdaq（见「数据源与降级策略」）。部署到云上后先用 `/api/quotes?symbols=AAPL` 验证；两个源都被封时，建议在 `lib/market.ts` 再接一个带 Key 的数据源（Finnhub / Twelve Data / Polygon）作为第三层兜底。

### 改了界面文案，繁体 / 英文没生效？

所有界面文案都要走 `t("中文原文")` 并补到 `lib/i18n.ts` 的 `ZH_HANT` / `EN` 词典，漏词条会静默回退中文。提交前跑 `npm run check:i18n`（要求 0 缺失、覆盖率 100%）。完整约定见 [多语言](#多语言简体--繁體--english) 与 [代码约定](#代码约定)。

## 免责声明

本项目仅用于学习与研究，行情数据来自第三方公开接口，可能存在延迟或错误，不构成任何投资建议。
