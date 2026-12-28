# 成本与配额护栏（Cloudflare / Supabase / Resend）

> 目的：让「每分钟跑一个 cron」这类设计**永远不会**变成意外账单。
> 本文的数字分两类：**实测**（2026-11-28 查线上库与 `job_runs`）和**官方额度**（2026-11 文档）。

## 一句话结论

在 2 个用户 / 2 条提醒的规模下，三家的实际增量成本都是 **$0**；即使流量涨 20 倍，Cloudflare 也仍在含额度内。真正需要防的不是钱，而是**免费额度被意外撞到**和**上游限流导致提醒静默漏报**。

## 实测用量

| 指标 | 实测值（2026-11-28） |
| --- | --- |
| `price_alerts` 24h 运行轮次 | 1,441（每分钟一轮，平均 1.10 秒/轮） |
| 状态分布 | ok 928 / **partial 513（35.6%）** |
| `job_runs` 行数 / 体积 | 2,787 行 / 2.9 MB |
| 数据库总大小 | 16 MB |
| `alert_events` | 0 行（至今没有触发过提醒邮件） |
| 提醒 / 用户 | 2 条 / 2 人 |

> 注：上表是 2026-11-28 切换 `*/5` + 交易时段门控之前的实测快照，仅用于说明“每分钟 cron”的历史成本。当前配置见 `workers/alerts/wrangler.jsonc`：`*/5` cron + `ALERT_MARKET_HOURS=regular`，轮次约 288/天、上游报价请求约 78/天。

## 官方额度（节选）

| 服务 | 免费 | 付费 |
| --- | --- | --- |
| Cloudflare Workers | 100,000 请求/天，10 ms CPU/次 | $5/月起：1,000 万请求 + 3,000 万 CPU-ms/月；超出 $0.30/百万请求、$0.02/百万 CPU-ms；**支持 spending limit** |
| Supabase | **API 请求不限量**；500 MB 库、5 GB 出网、**1 周无活动会暂停** | $25/月：8 GB 库、250 GB 出网，**spend cap 默认开启** |
| Resend | 100 封/天、3,000 封/月；超额直接 **429 拒发**（不扣费） | Pro 起按套餐给月额度 |

## 每轮 cron 的真实外部调用

```
交易时段内（每 5 分钟一轮）：
  Supabase  ×4   job_runs 写入 / active_alert_symbols / evaluate_price_alerts / job_runs 收尾
  主 Worker ×1   GET /api/internal/quotes（失败重试 1 次）
  上游行情  ×1   Yahoo v7 批量接口（失败时回退 Nasdaq，按代码逐个请求）
非交易时段：
  Supabase  ×2   job_runs 写入 / 收尾（status = skipped）
  其余 0
```

## 已落地的护栏（代码里）

| 机制 | 位置 | 作用 |
| --- | --- | --- |
| `*/5` cron | `workers/alerts/wrangler.jsonc` | 轮次从 1,440/天降到 288/天 |
| `ALERT_MARKET_HOURS=regular` | `workers/alerts/src/market-hours.ts` | 只在 09:30–16:00 ET 拉报价，非时段只写心跳；上游请求 ≈ 78/天（−95%） |
| 非交易时段仍写 `skipped` 心跳 | `workers/alerts/src/index.ts` | 否则健康巡检会误判「cron 停了」并每晚发告警 |
| 每轮邮件上限 20 封 | `MAX_EMAILS_PER_CYCLE` | 单轮爆发不会打爆 Resend |
| 每日邮件上限 80 封 | `ALERT_EMAIL_DAILY_LIMIT` | 留在免费 100 封/天以内，`detail.emails.capped` 记录被限流数量 |
| `JOB_RETENTION_DAYS=7` + `prune_job_runs` | `wrangler.jsonc` / 迁移 | `job_runs` 稳定在 ~3 MB；设成 365 会逼近 500 MB 免费上限 |
| 行情源连续失败告警 | `runQuoteFailureCheck` | 连续 6 轮 `partial`/`error` 就发信，冷却 120 分钟 |
| 健康检查连续失败才告警 | `runHealthCheck` | 单轮 `/api/health` 503 只记 `health_check`；连续 2 轮才发信，冷却 60 分钟 |

## 需要你在控制台点一次（代码管不了）

1. **Cloudflare → Workers & Pages → 用量**：开启邮件用量提醒；Workers Paid 账户再设 **spending limit**（官方支持按阈值直接阻断新调用）。
2. **Supabase → Organization → Billing**：确认 **Spend cap** 处于开启状态（Pro 默认开启，别关）；免费项目注意「1 周无活动暂停」——本 cron 正好能保活。
3. **Resend → Usage**：把用量提醒设到 50% / 80%；确认发信域名仍验证通过。

## 小程序自检

```bash
# 手动跑一轮（会真的拉报价；不影响 cron 状态）
curl -H "X-Internal-Token: $INTERNAL_API_TOKEN" \
  "https://tidewhale-alerts.yuhaitao521ok.workers.dev/run"

# 只看「行情源连续失败」判定（force，忽略交易时段门控）
curl -H "X-Internal-Token: $INTERNAL_API_TOKEN" \
  "https://tidewhale-alerts.yuhaitao521ok.workers.dev/run?failures=1"
```

```sql
-- 当前用量一眼看清
select count(*) filter (where status = 'ok')      as ok,
       count(*) filter (where status = 'partial')  as partial,
       count(*) filter (where status = 'error')    as error,
       count(*) filter (where status = 'skipped')  as skipped
from public.job_runs
where started_at > now() - interval '24 hours';

select pg_size_pretty(pg_total_relation_size('public.job_runs')) as job_runs_size,
       pg_size_pretty(pg_database_size(current_database()))     as db_size;
```

## 大模型额度（OpenRouter 免费模型）

- 免费模型限额：每分钟 20 次；每天 50 次，累计购买满 10 credits 后为 1000 次（2026-12-28 查自 [官方文档](https://openrouter.ai/docs/api-reference/limits)），全站共用。
- `/api/insight` 与 `/api/ai/picks` 都要求登录，并按用户限流（10 分钟 6 次）；限流与缓存都是单实例的，不是精确配额。
- `NEWS_TRANSLATE_PROVIDER` 保持默认 `google`；改成 `llm` 会与 AI 解读抢同一份额度。
- 当天用了多少、哪些模型在失败：看后台「数据分析 → AI 用量」。

## 调整建议

- 想更省：`ALERT_MARKET_HOURS` 保持 `regular`，cron 可再放宽到 `*/10`（提醒延迟 10 分钟）。
- 想看盘前盘后：把 `ALERT_MARKET_HOURS` 改成 `extended`（上游请求 ≈ 200/天）。
- 想恢复旧行为（每分钟、无门控）：`ALERT_MARKET_HOURS=off` + cron 改回 `* * * * *`——但请先确认上游没有被限流。

## 待验证（**必须做**）

门控上线后 24 小时内所有记录都是 `skipped`（正好赶上周末闭市），所以**没有证明开市时段 partial 率真的降了**。

一条命令看结果（脚本已固化，带百分比与失败原因 Top3）：

```powershell
npm run stats:jobs                 # 最近 24 小时
npm run stats:jobs -- --hours 8    # 只看今天这一段
```

判定标准：

- `partial` 占比应显著低于门控前的 **35.6%**（当时 1,441 轮里 513 轮失败）
- 若仍偏高 → 看脚本输出的「失败原因 Top3」：如果是 `internal quotes 502`，继续往下看

### 2026-11-29 已定位的一个真实原因

`npm run stats:jobs` 跑出来 100% 的失败都是：

```
internal quotes 502 ...?symbols=BTC-USD%2CSKHY
```

根因不是限流，而是**整批被一个代码拖死**：`BTC-USD` 是加密对，Nasdaq 覆盖不到；一旦 Yahoo
进入冷却，`loadQuotes` 的整批请求就全灭 → 那几分钟所有提醒都没被评估（用户的提醒恰好只盯这两只）。

已修（`lib/quotes-rescue.ts` + `lib/market.ts`）：

1. 交给 Nasdaq 之前先用 `nasdaqCovers()` 过滤，不让加密 / 指数 / 期货污染整批
2. 批量仍然全灭、或部分成功但仍缺代码时，按**单个代码**走图表接口（不同 API 路径、不同限流桶）抢救，能捞回多少算多少

2026-12 生产仍有整批 `internal quotes 502 … BTC-USD,SKHY` 导致 `evaluated: 0`。补上的隔离：

3. `/api/internal/quotes` 部分失败返回 200 + `errors`，不再让一个坏代码把整批打成 502
4. alerts Worker 遇到整批 5xx 时拆成单代码重试，健康代码继续 `evaluate_price_alerts`

再跑一次 `npm run stats:jobs`，`partial` 应该明显下降；若某个代码始终取不到价，脚本的失败原因里会点名。


