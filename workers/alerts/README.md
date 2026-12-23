# TideWhale 定时提醒 Worker（Phase 2）

独立于主站（OpenNext）的小 Worker：Cloudflare Cron **每 5 分钟**跑一次，
关掉页面也能评估价格提醒。**只在美股交易时段拉报价**（`ALERT_MARKET_HOURS`），
非交易时段只写一条 `skipped` 心跳——成本与配额的实测数据见
[docs/operations/cost-guardrails.md](../../docs/operations/cost-guardrails.md)。

## 一次执行做什么

交易时段内：

1. `POST /rest/v1/rpc/active_alert_symbols`（service role）取所有 `active` 提醒的去重代码；
2. 按批（默认 50，可用 `ALERT_BATCH_SIZE` 调小）请求主 Worker
   `GET /api/internal/quotes?symbols=...`（带 `X-Internal-Token`）；
   部分代码失败时接口返回 200 + `errors`；若整批仍 5xx，Worker 会拆成单代码重试，
   健康代码继续评估，失败代码写入 `job_runs.detail.failedSymbols`；
3. `POST /rest/v1/rpc/evaluate_price_alerts` 原子地记录 `last_checked_price`、
   写 `alert_events`、把穿越的提醒置为 `triggered`；
4. 用 `job_runs` 记录开始 / 结束（`ok` / `partial` / `error`）与统计（`evaluated` / `quietDeferred` / `triggered` / `emails` / `pruned`），方便监控；
5. 对 `channels` 含 `email` 的触发提醒：查 `profiles` 邮箱 → 渲染中 / 英邮件 →
   Resend 发送（带 `List-Unsubscribe` 指向 `/unsubscribe?token=`）；
6. 连续 6 轮 `partial` / `error` 时给 `ADMIN_ALERT_EMAIL` 发一封「行情源连续失败」告警（冷却 120 分钟）。

非交易时段（收盘 / 周末）：

1. `job_runs` 写一行 `status = skipped`、`detail.skipped = market_regular_closed`；
2. **不请求任何上游**，所以刷新令牌、报价、邮件都不产生调用；
3. 03:xx UTC 的 `prune_job_runs` 清理照旧执行（不依赖开市）。

> 心跳必须保留：`/api/health` 的 `cron.lastRunAgeMinutes` 只看「最近一条 `job_runs`」，
> 停写心跳会让健康巡检每晚误报「cron 停了」。

邮件未配置时只记日志（`{"type":"alert_triggered", ...}`），不会报错；
发送结果写进 `job_runs.detail.emails = { sent, skipped, failed }`，被上限拦下时额外带
`capped`。失败不重试、不阻塞下一轮。

## 邮件与配额护栏

- **每轮最多 20 封**（`MAX_EMAILS_PER_CYCLE`），防止单轮爆发；
- **每天最多 80 封**（`ALERT_EMAIL_DAILY_LIMIT`，UTC 自然日），留在 Resend 免费 100 封/天以内；
  统计口径是当天 `alert_events` 中 `channels` 含 `email` 的行数；
- Resend 超额会返回 **429 拒发**（不产生费用），但被拦下的提醒不会重发，所以上限放在发送前。

免打扰（`notification_preferences.quiet_hours_*`）在 `evaluate_price_alerts` 里生效：
窗口内该提醒既不触发、也不更新 `last_checked_price`，只计入 `job_runs.detail.quietDeferred`；
窗口结束后第一次评估再按最新价判断一次（跨午夜窗口同样支持）。
Web Push 仍未接入（iOS 需 PWA）。

## 需要配置的变量

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `MAIN_WORKER_URL` | var（已写进 wrangler.jsonc） | 主站地址，例如 `https://offlineinvest.com` |
| `PUBLIC_APP_URL` | var（已写进 wrangler.jsonc） | 邮件里「查看行情 / 退订」链接的前缀 |
| `MAIN_WORKER` | **service binding** | 必填（已在 wrangler.jsonc 声明 `data-insider`）；Worker 之间不能用同一个 `*.workers.dev` 公共域名互调，会 404 |
| `SUPABASE_URL` | secret | `https://<ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | secret | `sb_secret_...`，只在 Worker 里用 |
| `INTERNAL_API_TOKEN` | secret | 必须与主 Worker 的 `INTERNAL_API_TOKEN` 完全一致 |
| `UNSUBSCRIBE_SECRET` | secret | 必须与主 Worker 的 `UNSUBSCRIBE_SECRET` 完全一致（Worker 签发、主站验签） |
| `RESEND_API_KEY` | secret（可选） | 不配则不发邮件，只记日志 |
| `ALERT_EMAIL_FROM` | secret（可选） | 例如 `TideWhale <alerts@yourdomain.com>`，需在 Resend 验证过域名 |
| `ADMIN_ALERT_EMAIL` | secret（可选） | 健康巡检告警收件人；不配则只写日志不发信 |
| `ALERT_BATCH_SIZE` | var（可选） | 每批代码数，1–50，默认 50 |
| `JOB_RETENTION_DAYS` | var（可选） | `job_runs` 保留天数，默认 7（1–365）；已在 wrangler.jsonc 显式写 7 |
| `ALERT_MARKET_HOURS` | var（可选） | `regular`（默认，09:30–16:00 ET）/ `extended`（04:00–20:00 ET）/ `off`（不门控，旧行为） |
| `ALERT_EMAIL_DAILY_LIMIT` | var（可选） | 每天提醒邮件上限，默认 80（1–1000）；免费 Resend 是 100 封/天 |

## 健康巡检（内置 uptime）

除了跑提醒，这个 Worker 每 **10 分钟**还会通过 `MAIN_WORKER` service binding 打一次主站的 `/api/health`：

- `200` 且 `status: "ok"` → 视为健康，只打一行结构化日志
- 否则（`5xx` / `degraded` / 连不上）→ 先记一轮 `health_check`；**连续 2 轮**仍失败才给 `ADMIN_ALERT_EMAIL` 发一封纯文本告警，内容含 `database.reachable`、`cron.lastRunAgeMinutes` 等线索
- **冷却 60 分钟**：靠 `job_runs` 里的 `health_alert` 标记行，避免刷屏
- 与提醒流程**互相独立**（`Promise.allSettled`）：Supabase 挂了导致提醒失败时，健康巡检仍会报警

手动验证（不会发信，除非真的不健康）：

```bash
curl -H "X-Internal-Token: $INTERNAL_API_TOKEN" \
  "https://tidewhale-alerts.yuhaitao521ok.workers.dev/run?health=1"
# → { "symbols": 2, "evaluated": 2, "triggered": [], "health": { "checked": true, "ok": true, "reason": "ok" } }
# 单轮失败时 `health.alert` 为 `pending`（尚未发信）；连续第二轮失败才会 `sent`
```

想确认告警邮件能收到（会真的发一封，主题带 `[测试]`）：

```bash
curl -H "X-Internal-Token: $INTERNAL_API_TOKEN" \
  "https://tidewhale-alerts.yuhaitao521ok.workers.dev/run?alert=1"
# → { "alert": { "sent": true } }
```

只想验证「行情源连续失败」判定（跳过交易时段门控，不写心跳）：

```bash
curl -H "X-Internal-Token: $INTERNAL_API_TOKEN" \
  "https://tidewhale-alerts.yuhaitao521ok.workers.dev/run?failures=1"
# → { ..., "failures": { "checked": true, "failures": 0, "sample": 6, "reason": "quotes_ok_0/6" } }
```

```powershell
npx wrangler secret put SUPABASE_URL --config workers/alerts/wrangler.jsonc
npx wrangler secret put SUPABASE_SECRET_KEY --config workers/alerts/wrangler.jsonc
npx wrangler secret put INTERNAL_API_TOKEN --config workers/alerts/wrangler.jsonc
npx wrangler secret put UNSUBSCRIBE_SECRET --config workers/alerts/wrangler.jsonc
npx wrangler secret put RESEND_API_KEY --config workers/alerts/wrangler.jsonc
npx wrangler secret put ALERT_EMAIL_FROM --config workers/alerts/wrangler.jsonc
```

> 主 Worker 也要配 `INTERNAL_API_TOKEN`、`UNSUBSCRIBE_SECRET`、`SUPABASE_SECRET_KEY`
> （Settings → Variables and Secrets），并用 `--keep-vars` 部署；否则内部报价 404、退订 501。

## 端到端验证（发信 + 退订）

> 2026-11-29 之前这条链路**从没真正跑过**（`alert_events` 一直是 0），
> 也就是说 Resend 发信、退订 token、`List-Unsubscribe` 都是"写完没验证"。
> 上线后或改动邮件模板后，请按下面跑一遍（用临时提醒，不碰真实提醒）。

```sql
-- ① 造一条必然穿越的临时提醒（AAPL 目标 0.01，当前价必然高于它）
insert into public.price_alerts (user_id, symbol, direction, target_price, last_checked_price, status, note)
values ('<你的 user_id>', 'AAPL', 'above', 0.01, 0.0001, 'active', 'email pipeline test')
returning id;

-- ② 手动跑一轮（绕过交易时段门控）
--    curl -H "X-Internal-Token: $INTERNAL_API_TOKEN" https://tidewhale-alerts.<...>.workers.dev/run
--    期望：{"symbols":N,"evaluated":N,"triggered":[{"symbol":"AAPL","channels":["email"],...}]}

-- ③ 确认发信成功（sent=1 表示 Resend 返回 2xx）
select status, detail->'emails' from public.job_runs where job = 'price_alerts' order by started_at desc limit 1;
--    {"sent":1,"failed":0,"skipped":0}

-- ④ 确认收件箱真的收到（这一步只能人看，注意垃圾箱），主题形如：
--    [TideWhale] AAPL 涨到 358.54，价格提醒已触发

-- ⑤ 清理：删事件 + 删临时提醒（正常提醒的 status 不要动）
delete from public.alert_events where alert_id = '<临时提醒 id>';
delete from public.price_alerts where id = '<临时提醒 id>';
```

退订链路（`/api/unsubscribe`，只需要 token，不需要登录）：

```powershell
# 伪造签名 → 400 invalid_token
# 真 token → 200 {"ok":true}，并且 notification_preferences.email_enabled 变 false
#            （验证完记得改回 true）
```

token 生成规则见 `lib/unsubscribe.ts`：`base64url("v1.<userId>") + "." + base64url(HMAC-SHA256(payload, UNSUBSCRIBE_SECRET))`。

## 部署 / 本地调试

```powershell
npm run deploy:alerts        # wrangler deploy --config workers/alerts/wrangler.jsonc
npm run dev:alerts           # 本地 + --test-scheduled
# 手动触发一次（令牌与 Worker 上的一致）
curl -H "X-Internal-Token: <token>" http://127.0.0.1:8787/run
# 或走本地 cron 入口
curl "http://127.0.0.1:8787/__scheduled?cron=*+*+*+*+*"
```

> 本地调试带 service binding：需要主站 Worker 也在本地跑（另一个 `wrangler dev`），
> 或者用 `npm run dev:alerts -- --remote` 连接已部署的 `data-insider`。
> 未配置 binding 时 `fetchQuotes` 会自动回退到 `MAIN_WORKER_URL` 公共地址（本机可用，
> 但线上会 404）。

> Cron 变更（新增 / 修改 / 删除）在全球网络生效**最长约 15 分钟**，期间可能漏跑；
> 首次部署后别急着判定失败，可先用 `/run` 手动验证，再等 `job_runs` 出现 `scheduled` 心跳。

## 验证

```sql
-- 最近 10 次心跳
select job, started_at, finished_at, status, detail
from public.job_runs
order by started_at desc
limit 10;

-- 触发记录（dedupe_key = alert_id + 分钟）
select alert_id, price, channels, dedupe_key, triggered_at
from public.alert_events
order by triggered_at desc
limit 20;
```

## 注意

- 这个 Worker 不参与 `npm run build:cf`，主站部署不受影响；它需要单独 `deploy:alerts`。
- Cron 频率在 `workers/alerts/wrangler.jsonc` 的 `triggers.crons` 改（当前 `*/5 * * * *`）；交易时段门控在 `src/market-hours.ts`，默认 `regular`（09:30–16:00 ET）。
- 提醒延迟 = cron 间隔（5 分钟）+ 此轮执行时间（约 1 秒）；非交易时段不会评估，收盘后设置的新提醒会在下一次开盘后第一次评估。
