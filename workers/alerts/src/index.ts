/**
 * TideWhale scheduled alerts Worker (Phase 2).
 *
 * Cloudflare calls `scheduled()` on every cron tick (every 5 minutes). Inside the US
 * trading window it:
 *   1. read active alert symbols from Supabase (service role RPC);
 *   2. ask the main Worker for quotes (`/api/internal/quotes`);
 *   3. call `evaluate_price_alerts` so crossings are recorded atomically;
 *   4. write a `job_runs` heartbeat (start / finish) for monitoring.
 * Outside the window it only writes a `skipped` heartbeat, so the cost of the
 * schedule stays proportional to actual trading hours.
 *
 * Deploy with `npm run deploy:alerts`; secrets are set through
 * `wrangler secret put --config workers/alerts/wrangler.jsonc <NAME>`.
 *
 * Cost guardrails (see docs/operations/cost-guardrails.md):
 *   - `ALERT_MARKET_HOURS` (`regular` | `extended` | `off`) gates quote pulls;
 *   - alert emails are capped per cycle and per UTC day (`ALERT_EMAIL_DAILY_LIMIT`);
 *   - `JOB_RETENTION_DAYS` + `prune_job_runs` keep `job_runs` tiny.
 */

import { isInternalAuthorized } from "../../../lib/internal";
import { signUnsubscribeToken } from "../../../lib/unsubscribe";
import { alertEmailContent, sendAlertEmail, sendSystemEmail } from "./email";
import {
  HEALTH_ALERT_COOLDOWN_MINUTES,
  HEALTH_FAILURE_THRESHOLD,
  QUOTE_FAILURE_ALERT_COOLDOWN_MINUTES,
  QUOTE_FAILURE_THRESHOLD,
  healthAlertContent,
  healthFailureVerdict,
  healthVerdict,
  quoteFailureAlertContent,
  quoteFailureVerdict,
  shouldCheckHealth,
} from "./health";
import {
  DEFAULT_MARKET_MODE,
  normalizeMarketMode,
  shouldEvaluate,
  skipReason,
  type MarketMode,
} from "./market-hours";
import {
  chunk,
  parseEvaluateResult,
  quotesToPayload,
  type QuoteInput,
  type TriggeredAlert,
} from "./payload";

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SECRET_KEY: string;
  MAIN_WORKER_URL: string;
  INTERNAL_API_TOKEN: string;
  /** Service binding to the main OpenNext Worker (public workers.dev fetches 404). */
  MAIN_WORKER?: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
  /** Optional override, clamped to 1..50. */
  ALERT_BATCH_SIZE?: string;
  /** How many days of `job_runs` to keep (default 7, clamped 1..365). */
  JOB_RETENTION_DAYS?: string;
  /**
   * When to actually pull quotes / evaluate alerts:
   * `regular` (default, 09:30–16:00 ET) · `extended` (04:00–20:00 ET) · `off`.
   * Outside the window the cycle only writes a `skipped` heartbeat.
   */
  ALERT_MARKET_HOURS?: string;
  /** Hard cap of alert emails per UTC day (default 80) to stay inside Resend limits. */
  ALERT_EMAIL_DAILY_LIMIT?: string;
  /** Email delivery (Phase 2c); missing values simply skip sending. */
  RESEND_API_KEY?: string;
  ALERT_EMAIL_FROM?: string;
  PUBLIC_APP_URL?: string;
  UNSUBSCRIBE_SECRET?: string;
  /** Health-watchdog recipient; when unset the check still runs but never emails. */
  ADMIN_ALERT_EMAIL?: string;
}

interface ScheduledController {
  scheduledTime: number;
  cron: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

const MAX_BATCH = 50;
const TIMEOUT_MS = 15_000;
/** Auth probe may take 8s × 2 attempts; leave headroom above `/api/health`. */
const HEALTH_FETCH_TIMEOUT_MS = 25_000;
/** One retry with a short backoff smooths over provider blips (502s). */
const QUOTE_ATTEMPTS = 2;
const QUOTE_RETRY_MS = 700;
/** Safety valve: never send more than this many alert emails in a single cycle. */
const MAX_EMAILS_PER_CYCLE = 20;
/** Resend free tier allows 100/day; keep a margin for watchdog mail. */
const DEFAULT_EMAIL_DAILY_LIMIT = 80;

function trimUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

async function supabase(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${trimUrl(env.SUPABASE_URL)}${path}`, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SECRET_KEY,
      Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers as Record<string, string> | undefined),
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function startRun(env: Env, job: string): Promise<string | null> {
  const response = await supabase(env, "/rest/v1/job_runs", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ job }),
  });
  if (!response.ok) {
    console.warn(`job_runs insert failed: ${response.status}`);
    return null;
  }
  const rows = (await response.json().catch(() => [])) as { id?: string }[];
  return rows[0]?.id ?? null;
}

async function finishRun(
  env: Env,
  id: string | null,
  status: string,
  detail: Record<string, unknown>,
): Promise<void> {
  if (!id) return;
  try {
    await supabase(env, `/rest/v1/job_runs?id=eq.${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ finished_at: new Date().toISOString(), status, detail }),
    });
  } catch (error) {
    console.warn(`job_runs update failed: ${error instanceof Error ? error.message : error}`);
  }
}

async function activeSymbols(env: Env): Promise<string[]> {
  const response = await supabase(env, "/rest/v1/rpc/active_alert_symbols", {
    method: "POST",
    body: "{}",
  });
  if (!response.ok) throw new Error(`active_alert_symbols ${response.status}`);

  const data = (await response.json().catch(() => [])) as unknown;
  if (!Array.isArray(data)) return [];
  return data.filter((symbol): symbol is string => typeof symbol === "string");
}

async function requestQuoteBatch(
  env: Env,
  url: string,
  headers: Record<string, string>,
): Promise<Response> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  // Public workers.dev fetches between Workers on the same zone hit the edge
  // instead of the target Worker (404), so production goes through the binding.
  return env.MAIN_WORKER
    ? env.MAIN_WORKER.fetch(new Request(url, { headers, signal }))
    : fetch(url, { headers, signal });
}

async function fetchQuotes(env: Env, symbols: string[]): Promise<unknown[]> {
  const url = `${trimUrl(env.MAIN_WORKER_URL)}/api/internal/quotes?symbols=${encodeURIComponent(
    symbols.join(","),
  )}`;
  const headers = { "X-Internal-Token": env.INTERNAL_API_TOKEN };
  let lastError = new Error(`internal quotes unavailable ${url}`);

  for (let attempt = 1; attempt <= QUOTE_ATTEMPTS; attempt += 1) {
    let retryable = true;
    try {
      const response = await requestQuoteBatch(env, url, headers);
      if (response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { quotes?: unknown };
        return Array.isArray(payload.quotes) ? payload.quotes : [];
      }

      // 4xx (token / input) will never succeed on retry.
      retryable = response.status >= 500;
      throw new Error(`internal quotes ${response.status} ${url}`);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (!retryable || attempt === QUOTE_ATTEMPTS) throw lastError;
    }

    await new Promise((resolve) => setTimeout(resolve, QUOTE_RETRY_MS));
  }

  throw lastError;
}

/**
 * Batch quotes, then isolate a 5xx by retrying each symbol. A single failing
 * ticker must not skip evaluation for the rest of the batch.
 */
async function fetchQuotesAllowPartial(
  env: Env,
  symbols: string[],
): Promise<{ quotes: unknown[]; failed: string[] }> {
  try {
    const quotes = await fetchQuotes(env, symbols);
    const got = new Set(
      quotesToPayload(quotes).map((quote) => quote.symbol),
    );
    const failed = symbols.filter((symbol) => !got.has(symbol.toUpperCase()));
    if (failed.length > 0) {
      console.warn(`internal quotes missing symbols: ${failed.join(",")}`);
    }
    return { quotes, failed };
  } catch (error) {
    if (symbols.length <= 1) throw error;
    const message = error instanceof Error ? error.message : String(error);
    // Auth / bad request will not recover by splitting the batch.
    if (/internal quotes 4\d\d /.test(message)) throw error;

    console.warn(`internal quotes batch failed, retrying per symbol: ${message}`);
    const quotes: unknown[] = [];
    const failed: string[] = [];
    for (const symbol of symbols) {
      try {
        const part = await fetchQuotes(env, [symbol]);
        if (quotesToPayload(part).length === 0) failed.push(symbol);
        else quotes.push(...part);
      } catch (symbolError) {
        failed.push(symbol);
        console.warn(
          `internal quotes ${symbol} failed: ${
            symbolError instanceof Error ? symbolError.message : symbolError
          }`,
        );
      }
    }
    if (quotes.length === 0) throw error;
    return { quotes, failed };
  }
}

async function evaluate(env: Env, quotes: QuoteInput[]) {
  const response = await supabase(env, "/rest/v1/rpc/evaluate_price_alerts", {
    method: "POST",
    body: JSON.stringify({ p_quotes: quotes }),
  });
  if (!response.ok) throw new Error(`evaluate_price_alerts ${response.status}`);
  return parseEvaluateResult(await response.json().catch(() => null));
}

interface Recipient {
  email: string;
  locale: string;
}

async function recipientProfiles(env: Env, userIds: string[]): Promise<Map<string, Recipient>> {
  const map = new Map<string, Recipient>();
  const unique = Array.from(new Set(userIds)).filter((id) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
  );
  if (unique.length === 0) return map;

  const response = await supabase(
    env,
    `/rest/v1/profiles?select=id,email,locale&id=in.(${unique.map(encodeURIComponent).join(",")})`,
  );
  if (!response.ok) throw new Error(`profiles ${response.status}`);

  const rows = (await response.json().catch(() => [])) as {
    id?: string;
    email?: string;
    locale?: string;
  }[];
  for (const row of rows) {
    if (typeof row.id !== "string" || typeof row.email !== "string") continue;
    if (!row.email.includes("@")) continue;
    map.set(row.id, {
      email: row.email,
      locale: typeof row.locale === "string" ? row.locale : "en",
    });
  }
  return map;
}

/** Resend 免费版 100 封/天（UTC 自然日），默认留 20 封给运维告警邮件。 */
export function emailDailyLimit(env: Env): number {
  const configured = Number(env.ALERT_EMAIL_DAILY_LIMIT);
  if (!Number.isFinite(configured)) return DEFAULT_EMAIL_DAILY_LIMIT;
  return Math.min(1_000, Math.max(1, Math.trunc(configured)));
}

/**
 * 今天（UTC）已经发过多少封提醒邮件 —— 用 `alert_events` 里 `channels` 含
 * `email` 的行数近似（每封提醒邮件对应一条事件）。
 * 查询失败返回 null，调用方按「只受单轮上限约束」处理，绝不因此不发信。
 */
async function emailsSentToday(env: Env): Promise<number | null> {
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  try {
    const response = await supabase(
      env,
      `/rest/v1/alert_events?select=id&created_at=gte.${encodeURIComponent(
        start.toISOString(),
      )}&channels=cs.%7Bemail%7D&limit=1`,
      {
        headers: { Prefer: "count=exact", Range: "0-0", "Range-Unit": "items" },
      },
    );
    if (!response.ok) return null;
    const total = Number((response.headers.get("content-range") ?? "").split("/")[1]);
    return Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

/** Sends at most one email per triggered alert; failures never abort the cycle. */
async function deliverEmails(
  env: Env,
  triggered: TriggeredAlert[],
): Promise<{ sent: number; skipped: number; failed: number; capped?: number }> {
  const summary: { sent: number; skipped: number; failed: number; capped?: number } = {
    sent: 0,
    skipped: 0,
    failed: 0,
  };
  const emailAlerts = triggered.filter((alert) => alert.channels.includes("email"));
  if (emailAlerts.length === 0) return summary;

  if (
    !env.RESEND_API_KEY ||
    !env.ALERT_EMAIL_FROM ||
    !env.PUBLIC_APP_URL ||
    !env.UNSUBSCRIBE_SECRET
  ) {
    summary.skipped = emailAlerts.length;
    return summary;
  }

  let profiles: Map<string, Recipient>;
  try {
    profiles = await recipientProfiles(env, emailAlerts.map((alert) => alert.userId));
  } catch (error) {
    console.warn(`recipient lookup failed: ${error instanceof Error ? error.message : error}`);
    summary.failed = emailAlerts.length;
    return summary;
  }

  // Daily budget: a hard stop before Resend returns 429, so a bug (or a burst of
  // alerts) can never turn into a mysterious delivery outage.
  const limit = emailDailyLimit(env);
  const sentToday = await emailsSentToday(env);
  const remaining = sentToday === null ? MAX_EMAILS_PER_CYCLE : Math.max(0, limit - sentToday);
  const allowance = Math.min(MAX_EMAILS_PER_CYCLE, remaining);
  if (allowance <= 0) {
    summary.capped = emailAlerts.length;
    console.warn(`alert emails capped (limit ${limit}, sent today ${sentToday ?? "?"})`);
    return summary;
  }

  const batch = emailAlerts.slice(0, allowance);
  if (batch.length < emailAlerts.length) {
    summary.capped = emailAlerts.length - batch.length;
    console.warn(`alert emails capped for this cycle: ${summary.capped} deferred`);
  }

  const appUrl = trimUrl(env.PUBLIC_APP_URL);

  for (const alert of batch) {
    const recipient = profiles.get(alert.userId);
    if (!recipient) {
      summary.skipped += 1;
      continue;
    }

    const token = await signUnsubscribeToken(alert.userId, env.UNSUBSCRIBE_SECRET);
    if (!token) {
      summary.skipped += 1;
      continue;
    }

    const unsubscribeUrl = `${appUrl}/unsubscribe?token=${encodeURIComponent(token)}`;
    const content = alertEmailContent(alert, { appUrl, unsubscribeUrl, locale: recipient.locale });
    const result = await sendAlertEmail(env, recipient.email, content, unsubscribeUrl);

    if (result.sent) summary.sent += 1;
    else if (result.skipped) summary.skipped += 1;
    else {
      summary.failed += 1;
      console.warn(`alert email failed: ${result.error ?? "unknown"}`);
    }
  }

  return summary;
}

/**
 * Deletes old `job_runs` at most once per 12h.
 *
 * Only checked during the 03:xx UTC cycle, so the other 59 minutes of the hour
 * cost nothing. A `prune_job_runs` marker row (kept by the 7-day window) keeps
 * overlapping runs idempotent.
 */
async function pruneIfDue(env: Env, now: Date): Promise<number | null> {
  if (now.getUTCHours() !== 3) return null;

  const configured = Number(env.JOB_RETENTION_DAYS);
  const keepDays = Number.isFinite(configured)
    ? Math.min(365, Math.max(1, Math.trunc(configured)))
    : 7;

  const since = new Date(now.getTime() - 12 * 60 * 60 * 1000).toISOString();
  try {
    const marker = await supabase(
      env,
      `/rest/v1/job_runs?select=id&job=eq.prune_job_runs&started_at=gte.${encodeURIComponent(
        since,
      )}&limit=1`,
    );
    if (marker.ok) {
      const rows = (await marker.json().catch(() => [])) as unknown[];
      if (Array.isArray(rows) && rows.length > 0) return null;
    }
  } catch {
    // Marker lookup failed: fall through and try pruning anyway.
  }

  const markerId = await startRun(env, "prune_job_runs").catch(() => null);
  let deleted = 0;
  try {
    const response = await supabase(env, "/rest/v1/rpc/prune_job_runs", {
      method: "POST",
      body: JSON.stringify({ p_keep_days: keepDays }),
    });
    if (response.ok) {
      const parsed = Number(await response.json().catch(() => 0));
      deleted = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
    }
  } catch {
    // Never fail the alert cycle because cleanup failed.
  }
  await finishRun(env, markerId, "ok", { deleted, keepDays });
  return deleted;
}

/**
 * Non-trading-hours heartbeat.
 *
 * Outside the evaluation window we skip quotes entirely, but still write a
 * `skipped` row so `/api/health` keeps seeing a fresh cron tick (otherwise the
 * watchdog would email "cron stale" every night). `pruneIfDue` runs here too, so
 * the 03:xx UTC cleanup does not depend on the market being open.
 */
async function recordSkippedCycle(env: Env, now: Date, reason: string): Promise<void> {
  const jobId = await startRun(env, "price_alerts").catch(() => null);
  const pruned = await pruneIfDue(env, now);
  const detail: Record<string, unknown> = {
    startedAt: now.toISOString(),
    skipped: reason,
    evaluated: 0,
    triggered: 0,
  };
  if (pruned !== null) detail.pruned = pruned;
  await finishRun(env, jobId, "skipped", detail);
}

/** 当前部署的评估窗口（`off` = 不门控）。 */
export function marketMode(env: Env): MarketMode {
  return normalizeMarketMode(env.ALERT_MARKET_HOURS ?? DEFAULT_MARKET_MODE);
}

interface QuoteFailureResult {
  checked: boolean;
  alert?: "sent" | "skipped" | "cooldown" | "failed";
  failures?: number;
  sample?: number;
  reason?: string;
}

/**
 * "The quote providers have been down for N cycles" alert.
 *
 * Prices are the one input alerts cannot work without: if every cycle is
 * `partial`, crossings are silently missed. This watches the most recent
 * `job_runs` rows and emails `ADMIN_ALERT_EMAIL` once per cooldown window.
 */
export async function runQuoteFailureCheck(
  env: Env,
  now: Date,
  force = false,
): Promise<QuoteFailureResult> {
  const mode = marketMode(env);
  if (!force && !shouldEvaluate(now, mode)) return { checked: false };

  const since = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  let statuses: string[];
  try {
    const response = await supabase(
      env,
      `/rest/v1/job_runs?select=status&job=eq.price_alerts&started_at=gte.${encodeURIComponent(
        since,
      )}&order=started_at.desc&limit=${QUOTE_FAILURE_THRESHOLD}`,
    );
    if (!response.ok) return { checked: false };
    const rows = (await response.json().catch(() => [])) as { status?: unknown }[];
    statuses = Array.isArray(rows) ? rows.map((row) => String(row.status ?? "")) : [];
  } catch (error) {
    console.warn(`quote failure lookup failed: ${error instanceof Error ? error.message : error}`);
    return { checked: false };
  }

  const verdict = quoteFailureVerdict(statuses);
  if (!verdict.alert) {
    return { checked: true, failures: verdict.failures, sample: verdict.sample, reason: verdict.reason };
  }

  const cooldownSince = new Date(
    now.getTime() - QUOTE_FAILURE_ALERT_COOLDOWN_MINUTES * 60_000,
  ).toISOString();
  try {
    const marker = await supabase(
      env,
      `/rest/v1/job_runs?select=id&job=eq.quotes_alert&started_at=gte.${encodeURIComponent(
        cooldownSince,
      )}&limit=1`,
    );
    if (marker.ok) {
      const rows = (await marker.json().catch(() => [])) as unknown[];
      if (Array.isArray(rows) && rows.length > 0) {
        return {
          checked: true,
          alert: "cooldown",
          failures: verdict.failures,
          sample: verdict.sample,
          reason: verdict.reason,
        };
      }
    }
  } catch {
    // A failed cooldown lookup must not mute the alert.
  }

  if (!env.ADMIN_ALERT_EMAIL || !env.RESEND_API_KEY || !env.ALERT_EMAIL_FROM) {
    return {
      checked: true,
      alert: "skipped",
      failures: verdict.failures,
      sample: verdict.sample,
      reason: verdict.reason,
    };
  }

  const content = quoteFailureAlertContent({
    statuses,
    checkedAt: now,
    appUrl: env.PUBLIC_APP_URL ? trimUrl(env.PUBLIC_APP_URL) : trimUrl(env.MAIN_WORKER_URL),
  });
  const sent = await sendSystemEmail(env, env.ADMIN_ALERT_EMAIL, content.subject, content.text);

  const markerId = await startRun(env, "quotes_alert").catch(() => null);
  await finishRun(env, markerId, sent.sent ? "ok" : "error", {
    reason: verdict.reason,
    statuses,
    email: sent,
  });

  return {
    checked: true,
    alert: sent.sent ? "sent" : "failed",
    failures: verdict.failures,
    sample: verdict.sample,
    reason: verdict.reason,
  };
}

/** One full evaluation pass; exported so the smoke test can call it directly. */
export async function runAlertCycle(
  env: Env,
  now: Date = new Date(),
): Promise<{ symbols: number; evaluated: number; triggered: TriggeredAlert[] }> {
  const jobId = await startRun(env, "price_alerts").catch(() => null);
  const detail: Record<string, unknown> = { startedAt: now.toISOString() };

  try {
    const symbols = await activeSymbols(env);
    detail.symbols = symbols.length;

    if (symbols.length === 0) {
      await finishRun(env, jobId, "ok", { ...detail, evaluated: 0, triggered: 0 });
      return { symbols: 0, evaluated: 0, triggered: [] };
    }

    const configured = Number(env.ALERT_BATCH_SIZE);
    const batchSize = Number.isFinite(configured)
      ? Math.min(MAX_BATCH, Math.max(1, Math.trunc(configured)))
      : MAX_BATCH;

    const triggered: TriggeredAlert[] = [];
    const failures: string[] = [];
    const failedSymbols: string[] = [];
    let evaluated = 0;
    let quietDeferred = 0;

    for (const batch of chunk(symbols, batchSize)) {
      try {
        const fetched = await fetchQuotesAllowPartial(env, batch);
        failedSymbols.push(...fetched.failed);
        const quotes = quotesToPayload(fetched.quotes);
        if (quotes.length === 0) {
          failures.push(`internal quotes empty ${batch.join(",")}`);
          continue;
        }
        const result = await evaluate(env, quotes);
        evaluated += result.evaluated;
        quietDeferred += result.quietDeferred;
        triggered.push(...result.triggered);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }

    const emails = await deliverEmails(env, triggered);
    const pruned = await pruneIfDue(env, now);

    detail.evaluated = evaluated;
    detail.quietDeferred = quietDeferred;
    detail.triggered = triggered.length;
    detail.emails = emails;
    if (pruned !== null) detail.pruned = pruned;
    if (failures.length > 0) detail.failures = failures;
    if (failedSymbols.length > 0) detail.failedSymbols = Array.from(new Set(failedSymbols));
    await finishRun(
      env,
      jobId,
      failures.length > 0 || failedSymbols.length > 0 || emails.failed > 0 ? "partial" : "ok",
      detail,
    );

    // Phase 2c: enqueue these for email / push instead of only logging.
    for (const alert of triggered) {
      console.log(JSON.stringify({ type: "alert_triggered", ...alert }));
    }

    return { symbols: symbols.length, evaluated, triggered };
  } catch (error) {
    detail.error = error instanceof Error ? error.message : String(error);
    await finishRun(env, jobId, "error", detail);
    throw error;
  }
}

interface HealthCheckResult {
  checked: boolean;
  ok?: boolean;
  reason?: string;
  alert?: "sent" | "skipped" | "cooldown" | "failed" | "pending";
}

async function recordHealthCheck(
  env: Env,
  ok: boolean,
  detail: Record<string, unknown>,
): Promise<void> {
  const markerId = await startRun(env, "health_check").catch(() => null);
  await finishRun(env, markerId, ok ? "ok" : "error", detail);
}

/**
 * Recent `health_check` statuses, newest first. A lookup failure returns null
 * so the caller can fail open and still email a real outage.
 */
async function recentHealthCheckStatuses(env: Env): Promise<string[] | null> {
  try {
    const response = await supabase(
      env,
      `/rest/v1/job_runs?select=status&job=eq.health_check&order=started_at.desc&limit=${HEALTH_FAILURE_THRESHOLD}`,
    );
    if (!response.ok) return null;
    const rows = (await response.json().catch(() => [])) as { status?: unknown }[];
    if (!Array.isArray(rows)) return [];
    return rows.map((row) => String(row.status ?? ""));
  } catch (error) {
    console.warn(
      `health check history lookup failed: ${error instanceof Error ? error.message : error}`,
    );
    return null;
  }
}

/**
 * Pings the main Worker's `/api/health` through the service binding every 10
 * minutes and emails `ADMIN_ALERT_EMAIL` when it stays unhealthy. A single
 * failed probe is recorded as `health_check` and does not email; two consecutive
 * failures do. A `health_alert` marker row keeps the same failure from emailing
 * more than once an hour.
 *
 * Runs independently of `runAlertCycle` on purpose: if Supabase is down the
 * alert cycle throws, but the health watchdog must still be able to report it.
 */
export async function runHealthCheck(
  env: Env,
  now: Date,
  force = false,
): Promise<HealthCheckResult> {
  if (!force && !shouldCheckHealth(now)) return { checked: false };

  const url = `${trimUrl(env.MAIN_WORKER_URL)}/api/health`;
  let httpStatus = 0;
  let report: unknown = null;

  try {
    const init = { signal: AbortSignal.timeout(HEALTH_FETCH_TIMEOUT_MS) };
    // Same-zone workers.dev fetches bypass the target Worker, so prefer the binding.
    const response = env.MAIN_WORKER
      ? await env.MAIN_WORKER.fetch(new Request(url, init))
      : await fetch(url, init);
    httpStatus = response.status;
    report = await response.json().catch(() => null);
  } catch (error) {
    console.warn(`health check unreachable: ${error instanceof Error ? error.message : error}`);
  }

  const verdict = healthVerdict(httpStatus, report);
  // Read history before writing this round so a failed insert cannot hide the
  // previous result. A lookup failure fails open and still allows the email.
  const previous = verdict.ok ? null : await recentHealthCheckStatuses(env);
  await recordHealthCheck(env, verdict.ok, {
    reason: verdict.reason,
    httpStatus,
    checkedAt: now.toISOString(),
  });
  if (verdict.ok) return { checked: true, ok: true, reason: verdict.reason };

  if (previous) {
    const consecutive = healthFailureVerdict(["error", ...previous]);
    if (!consecutive.alert) {
      return { checked: true, ok: false, reason: verdict.reason, alert: "pending" };
    }
  }

  const since = new Date(now.getTime() - HEALTH_ALERT_COOLDOWN_MINUTES * 60_000).toISOString();
  try {
    const marker = await supabase(
      env,
      `/rest/v1/job_runs?select=id&job=eq.health_alert&started_at=gte.${encodeURIComponent(
        since,
      )}&limit=1`,
    );
    if (marker.ok) {
      const rows = (await marker.json().catch(() => [])) as unknown[];
      if (Array.isArray(rows) && rows.length > 0) {
        return { checked: true, ok: false, reason: verdict.reason, alert: "cooldown" };
      }
    }
  } catch {
    // A failed cooldown lookup must not mute the alert.
  }

  if (!env.ADMIN_ALERT_EMAIL || !env.RESEND_API_KEY || !env.ALERT_EMAIL_FROM) {
    return { checked: true, ok: false, reason: verdict.reason, alert: "skipped" };
  }

  const content = healthAlertContent({
    report,
    httpStatus,
    reason: verdict.reason,
    appUrl: env.PUBLIC_APP_URL ? trimUrl(env.PUBLIC_APP_URL) : trimUrl(env.MAIN_WORKER_URL),
    checkedAt: now,
  });
  const sent = await sendSystemEmail(env, env.ADMIN_ALERT_EMAIL, content.subject, content.text);

  const markerId = await startRun(env, "health_alert").catch(() => null);
  await finishRun(env, markerId, sent.sent ? "ok" : "error", {
    reason: verdict.reason,
    httpStatus,
    email: sent,
  });

  return {
    checked: true,
    ok: false,
    reason: verdict.reason,
    alert: sent.sent ? "sent" : "failed",
  };
}

export default {
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    const now = new Date(controller.scheduledTime);
    const mode = marketMode(env);

    // Quotes are only worth pulling while the exchange is trading; outside the
    // window we just keep the heartbeat fresh (see recordSkippedCycle).
    const cycle = shouldEvaluate(now, mode)
      ? runAlertCycle(env, now).then(() => runQuoteFailureCheck(env, now))
      : recordSkippedCycle(env, now, skipReason(mode));

    ctx.waitUntil(
      cycle.catch((error) => {
        console.warn(`alert cycle failed: ${error instanceof Error ? error.message : error}`);
      }),
    );
    ctx.waitUntil(
      runHealthCheck(env, now).then((result) => {
        if (result.checked) {
          console.log(JSON.stringify({ type: "health_check", ...result }));
        }
      }),
    );
  },

  /** Manual run for smoke tests: `GET /run` (add `?health=1` to also probe health). */
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/run") {
      if (!isInternalAuthorized(request.headers.get("x-internal-token"), env.INTERNAL_API_TOKEN)) {
        return new Response("unauthorized", { status: 401 });
      }

      // `?alert=1` sends a sample alert (token-protected) so delivery can be checked
      // without breaking the real health endpoint.
      if (url.searchParams.get("alert") === "1") {
        if (!env.ADMIN_ALERT_EMAIL || !env.RESEND_API_KEY || !env.ALERT_EMAIL_FROM) {
          return Response.json({ sent: false, skipped: true });
        }
        const content = healthAlertContent({
          report: { status: "degraded", database: { reachable: false }, cron: { stale: true } },
          httpStatus: 503,
          reason: "manual_test",
          appUrl: env.PUBLIC_APP_URL ?? env.MAIN_WORKER_URL,
          checkedAt: new Date(),
        });
        const sent = await sendSystemEmail(
          env,
          env.ADMIN_ALERT_EMAIL,
          `[测试] ${content.subject}`,
          content.text,
        );
        return Response.json({ alert: sent });
      }

      const result = await runAlertCycle(env);
      if (url.searchParams.get("failures") === "1") {
        const failures = await runQuoteFailureCheck(env, new Date(), true);
        return Response.json({ ...result, failures });
      }
      if (url.searchParams.get("health") !== "1") return Response.json(result);

      const health = await runHealthCheck(env, new Date(), true);
      return Response.json({ ...result, health });
    }
    return new Response("tidewhale alerts worker", { status: 200 });
  },
};
