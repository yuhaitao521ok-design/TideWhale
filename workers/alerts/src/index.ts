/**
 * TideWhale scheduled alerts Worker (Phase 2).
 *
 * Every minute Cloudflare calls `scheduled()`:
 *   1. read active alert symbols from Supabase (service role RPC);
 *   2. ask the main Worker for quotes (`/api/internal/quotes`);
 *   3. call `evaluate_price_alerts` so crossings are recorded atomically;
 *   4. write a `job_runs` heartbeat (start / finish) for monitoring.
 *
 * Email / push delivery is Phase 2c: triggered alerts are logged as structured
 * JSON until a queue + Resend binding is wired.
 *
 * Deploy with `npm run deploy:alerts`; secrets are set through
 * `wrangler secret put --config workers/alerts/wrangler.jsonc <NAME>`.
 */

import { isInternalAuthorized } from "../../../lib/internal";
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
  /** Optional override, clamped to 1..50. */
  ALERT_BATCH_SIZE?: string;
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

async function fetchQuotes(env: Env, symbols: string[]): Promise<unknown[]> {
  const url = `${trimUrl(env.MAIN_WORKER_URL)}/api/internal/quotes?symbols=${encodeURIComponent(
    symbols.join(","),
  )}`;
  const response = await fetch(url, {
    headers: { "X-Internal-Token": env.INTERNAL_API_TOKEN },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`internal quotes ${response.status}`);

  const payload = (await response.json().catch(() => ({}))) as { quotes?: unknown };
  return Array.isArray(payload.quotes) ? payload.quotes : [];
}

async function evaluate(env: Env, quotes: QuoteInput[]) {
  const response = await supabase(env, "/rest/v1/rpc/evaluate_price_alerts", {
    method: "POST",
    body: JSON.stringify({ p_quotes: quotes }),
  });
  if (!response.ok) throw new Error(`evaluate_price_alerts ${response.status}`);
  return parseEvaluateResult(await response.json().catch(() => null));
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
    let evaluated = 0;

    for (const batch of chunk(symbols, batchSize)) {
      try {
        const quotes = quotesToPayload(await fetchQuotes(env, batch));
        if (quotes.length === 0) continue;
        const result = await evaluate(env, quotes);
        evaluated += result.evaluated;
        triggered.push(...result.triggered);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
    }

    detail.evaluated = evaluated;
    detail.triggered = triggered.length;
    if (failures.length > 0) detail.failures = failures;
    await finishRun(env, jobId, failures.length > 0 ? "partial" : "ok", detail);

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

export default {
  async scheduled(
    controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(runAlertCycle(env, new Date(controller.scheduledTime)));
  },

  /** Manual run for smoke tests: `GET /run` with `X-Internal-Token`. */
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/run") {
      if (!isInternalAuthorized(request.headers.get("x-internal-token"), env.INTERNAL_API_TOKEN)) {
        return new Response("unauthorized", { status: 401 });
      }
      const result = await runAlertCycle(env);
      return Response.json(result);
    }
    return new Response("tidewhale alerts worker", { status: 200 });
  },
};
