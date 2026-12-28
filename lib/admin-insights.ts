/**
 * Admin console analytics (service role, read only).
 *
 * Read from the product tables plus the `llm_usage_daily` counters. Only aggregates leave the server: how many people use a feature or
 * follow a symbol, never who follows what.
 *
 * A failed read becomes `null` (「读取失败」), never 0, so a broken grant cannot
 * look like "nobody uses this".
 */

import { adminRest, hasAdminConfig } from "@/lib/db/admin";
import { resolveConfig } from "@/lib/llm";
import { fetchFreeQuota, type FreeQuota, type LlmFeature, type LlmOutcome } from "@/lib/llm-usage";
import { DEFAULT_WATCHLIST } from "@/lib/types";

export const INSIGHT_RANGES = [7, 30, 90] as const;
export type InsightRange = (typeof INSIGHT_RANGES)[number];

/** `prune_job_runs` only keeps a week, so longer windows would show fake zeros. */
export const JOB_HISTORY_DAYS = 7;
/** Days are cut at midnight UTC+8. */
const DAY_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_ROWS = 1000;
const MAX_PAGES = 5;
const TOP_SYMBOLS = 10;

export interface DayPoint {
  /** YYYY-MM-DD */
  date: string;
  count: number;
}

export interface SymbolCount {
  symbol: string;
  users: number;
}

export type FeatureKey = "watchlist" | "alerts" | "research" | "backtest" | "share";

export interface AiUsage {
  /** Live OpenRouter counter for the current UTC day; null = read failed. */
  quota: FreeQuota | null | "unsupported";
  daily: DayPoint[] | null;
  failures: DayPoint[] | null;
  models: Array<{ model: string; calls: number; ok: number }> | null;
  features: Array<{ key: LlmFeature; calls: number }> | null;
  outcomes: Array<{ key: LlmOutcome; calls: number }> | null;
}

export interface AdminInsights {
  days: InsightRange;
  totalUsers: number | null;
  signups: DayPoint[] | null;
  alertEvents: DayPoint[] | null;
  jobFailures: DayPoint[] | null;
  /** Distinct users per feature. */
  features: Array<{ key: FeatureKey; users: number | null }>;
  topWatched: SymbolCount[] | null;
  topAlerted: SymbolCount[] | null;
  ai: AiUsage;
  /** True when a table was larger than the read cap, so numbers are partial. */
  truncated: boolean;
}

type Row = Record<string, unknown>;

export function parseInsightRange(raw: string | null): InsightRange {
  const value = Number(raw);
  return INSIGHT_RANGES.find((days) => days === value) ?? 30;
}

function dayKey(ms: number): string {
  return new Date(ms + DAY_OFFSET_MS).toISOString().slice(0, 10);
}

/** Start of the first day in a window of `days` that ends today. */
export function windowStart(now: Date, days: number): Date {
  const local = now.getTime() + DAY_OFFSET_MS;
  const today = local - (local % DAY_MS) - DAY_OFFSET_MS;
  return new Date(today - (days - 1) * DAY_MS);
}

function emptyDays(now: Date, days: number): DayPoint[] {
  const start = windowStart(now, days).getTime();
  return Array.from({ length: days }, (_, index) => ({
    date: dayKey(start + index * DAY_MS),
    count: 0,
  }));
}

/** One point per day, zero-filled, oldest first. */
export function bucketByDay(times: unknown[], now: Date, days: number): DayPoint[] {
  const points = emptyDays(now, days);
  const byDate = new Map(points.map((point) => [point.date, point]));
  for (const value of times) {
    const ms = typeof value === "string" ? Date.parse(value) : NaN;
    if (Number.isNaN(ms)) continue;
    const point = byDate.get(dayKey(ms));
    if (point) point.count += 1;
  }
  return points;
}

/** Symbols ranked by distinct users (ties: alphabetical). */
export function rankSymbols(rows: Row[], userField: string, limit = TOP_SYMBOLS): SymbolCount[] {
  const users = new Map<string, Set<string>>();
  for (const row of rows) {
    const symbol = row.symbol;
    const user = row[userField];
    if (typeof symbol !== "string" || typeof user !== "string") continue;
    const set = users.get(symbol) ?? new Set<string>();
    set.add(user);
    users.set(symbol, set);
  }
  return Array.from(users, ([symbol, set]) => ({ symbol, users: set.size }))
    .sort((a, b) => b.users - a.users || (a.symbol < b.symbol ? -1 : 1))
    .slice(0, limit);
}

function distinct(rows: Row[] | null, field: string): number | null {
  if (!rows) return null;
  return new Set(rows.map((row) => row[field]).filter((id) => typeof id === "string")).size;
}

const DEFAULTS = new Set<string>(DEFAULT_WATCHLIST);

/** New accounts sync the default list; only an added symbol counts as "used". */
function customised(rows: Row[] | null): Row[] | null {
  return rows && rows.filter((row) => typeof row.symbol === "string" && !DEFAULTS.has(row.symbol));
}

const AI_OUTCOMES: LlmOutcome[] = ["ok", "busy", "quota", "timeout", "failed"];

/** Turns the per-day counters into the console's breakdowns. */
export function summariseAiUsage(
  rows: Row[] | null,
  now: Date,
  days: number,
): Omit<AiUsage, "quota"> {
  if (!rows) return { daily: null, failures: null, models: null, features: null, outcomes: null };

  const daily = emptyDays(now, days);
  const failures = emptyDays(now, days);
  const index = new Map(daily.map((point, position) => [point.date, position]));
  const models = new Map<string, { model: string; calls: number; ok: number }>();
  const features = new Map<LlmFeature, number>();
  const outcomes = new Map<LlmOutcome, number>(AI_OUTCOMES.map((key) => [key, 0]));

  for (const row of rows) {
    const position = index.get(String(row.day));
    const calls = Number(row.calls);
    if (position === undefined || !(calls > 0)) continue;
    const outcome = row.outcome as LlmOutcome;
    const feature = row.feature as LlmFeature;
    const model = String(row.model);
    const entry = models.get(model) ?? { model, calls: 0, ok: 0 };
    entry.calls += calls;
    if (outcome === "ok") entry.ok += calls;
    else failures[position].count += calls;
    daily[position].count += calls;
    models.set(model, entry);
    features.set(feature, (features.get(feature) ?? 0) + calls);
    outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + calls);
  }

  const used = models.size > 0;
  return {
    daily,
    failures,
    models: [...models.values()].sort((a, b) => b.calls - a.calls),
    features: Array.from(features, ([key, calls]) => ({ key, calls })).sort(
      (a, b) => b.calls - a.calls,
    ),
    outcomes: used ? Array.from(outcomes, ([key, calls]) => ({ key, calls })) : [],
  };
}

async function readQuota(): Promise<AiUsage["quota"]> {
  const config = resolveConfig("insight");
  if (config.provider !== "openrouter" || !config.apiKey) return "unsupported";
  return fetchFreeQuota(config.apiKey);
}

async function readAll(path: string): Promise<{ rows: Row[] | null; truncated: boolean }> {
  const rows: Row[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    try {
      const response = await adminRest(`${path}&limit=${PAGE_ROWS}&offset=${page * PAGE_ROWS}`);
      if (!response.ok) {
        console.warn(`admin insights read failed: ${response.status} ${path.split("?")[0]}`);
        return { rows: null, truncated: false };
      }
      const data = (await response.json()) as unknown;
      if (!Array.isArray(data)) return { rows: null, truncated: false };
      rows.push(...(data as Row[]));
      if (data.length < PAGE_ROWS) return { rows, truncated: false };
    } catch (error) {
      console.warn(`admin insights read error: ${error instanceof Error ? error.message : error}`);
      return { rows: null, truncated: false };
    }
  }
  return { rows, truncated: true };
}

export async function countRows(path: string): Promise<number | null> {
  try {
    const response = await adminRest(`${path}&limit=1`, { headers: { Prefer: "count=exact" } });
    if (!response.ok) return null;
    const total = Number((response.headers.get("content-range") ?? "").split("/")[1] || NaN);
    return Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

export async function collectAdminInsights(
  days: InsightRange,
  now: Date = new Date(),
): Promise<AdminInsights | null> {
  if (!hasAdminConfig()) return null;

  const since = encodeURIComponent(windowStart(now, days).toISOString());
  const firstDay = dayKey(windowStart(now, days).getTime());
  const jobSince = encodeURIComponent(windowStart(now, JOB_HISTORY_DAYS).toISOString());

  const [totalUsers, signups, events, failures, watched, alerts, pool, library, snapshots, shares, aiRows, quota] =
    await Promise.all([
      countRows("/rest/v1/profiles?select=id"),
      readAll(`/rest/v1/profiles?select=created_at&created_at=gte.${since}&order=id`),
      readAll(`/rest/v1/alert_events?select=triggered_at&triggered_at=gte.${since}&order=id`),
      readAll(
        `/rest/v1/job_runs?select=started_at&status=in.(error,partial)&started_at=gte.${jobSince}&order=id`,
      ),
      readAll("/rest/v1/watchlist_items?select=symbol,added_by&order=id"),
      readAll("/rest/v1/price_alerts?select=symbol,user_id&order=id"),
      readAll("/rest/v1/research_pool_items?select=symbol,added_by&order=id"),
      readAll(
        "/rest/v1/backtest_library?select=symbols:data->symbols,workspaces(owner_id)&order=workspace_id",
      ),
      readAll("/rest/v1/backtest_snapshots?select=user_id&order=id"),
      readAll("/rest/v1/share_links?select=created_by&order=id"),
      readAll(
        `/rest/v1/llm_usage_daily?select=day,feature,model,outcome,calls&day=gte.${firstDay}&order=day,feature,model,outcome`,
      ),
      readQuota(),
    ]);

  // 回测：标的库里有代码，或保存过结果快照
  const backtestRows =
    library.rows && snapshots.rows
      ? [
          ...library.rows
            .filter((row) => Array.isArray(row.symbols) && row.symbols.length > 0)
            .map((row) => ({ user_id: (row.workspaces as Row | null)?.owner_id })),
          ...snapshots.rows,
        ]
      : null;

  const times = (rows: Row[] | null, field: string, span: number) =>
    rows && bucketByDay(rows.map((row) => row[field]), now, span);

  return {
    days,
    totalUsers,
    signups: times(signups.rows, "created_at", days),
    alertEvents: times(events.rows, "triggered_at", days),
    jobFailures: times(failures.rows, "started_at", JOB_HISTORY_DAYS),
    features: [
      { key: "watchlist", users: distinct(customised(watched.rows), "added_by") },
      { key: "alerts", users: distinct(alerts.rows, "user_id") },
      { key: "research", users: distinct(customised(pool.rows), "added_by") },
      { key: "backtest", users: distinct(backtestRows, "user_id") },
      { key: "share", users: distinct(shares.rows, "created_by") },
    ],
    topWatched: watched.rows && rankSymbols(watched.rows, "added_by"),
    topAlerted: alerts.rows && rankSymbols(alerts.rows, "user_id"),
    ai: { quota, ...summariseAiUsage(aiRows.rows, now, days) },
    truncated: [
      signups, events, failures, watched, alerts, pool, library, snapshots, shares, aiRows,
    ].some((result) => result.truncated),
  };
}
