/**
 * Pure helpers for the scheduled alerts Worker.
 *
 * Kept free of Cloudflare / Supabase specifics so they can be unit tested with
 * plain Node (`tests/alerts-worker.test.ts`).
 */

export interface QuoteInput {
  symbol: string;
  price: number;
}

export interface TriggeredAlert {
  eventId: string;
  alertId: string;
  userId: string;
  symbol: string;
  direction: "above" | "below";
  targetPrice: number;
  price: number;
  note: string | null;
  channels: string[];
}

export interface EvaluateResult {
  evaluated: number;
  /** Active alerts skipped because the owner is inside quiet hours. */
  quietDeferred: number;
  triggered: TriggeredAlert[];
  minute: number | null;
}

/** Splits a list into fixed-size batches (never returns empty batches). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const step = Math.max(1, Math.trunc(size));
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += step) {
    batches.push(items.slice(index, index + step) as T[]);
  }
  return batches;
}

/** Keeps only usable symbol/price pairs; the SQL RPC validates them again. */
export function quotesToPayload(raw: unknown): QuoteInput[] {
  if (!Array.isArray(raw)) return [];

  const next: QuoteInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;

    const symbol = typeof row.symbol === "string" ? row.symbol.trim().toUpperCase() : "";
    if (!/^[A-Z0-9.^=-]{1,12}$/.test(symbol)) continue;

    const price = Number(row.price);
    if (!Number.isFinite(price) || price <= 0) continue;

    next.push({ symbol, price });
  }

  return next;
}

function isTriggeredAlert(raw: unknown): raw is TriggeredAlert {
  if (!raw || typeof raw !== "object") return false;
  const row = raw as Record<string, unknown>;

  if (typeof row.eventId !== "string" || !row.eventId) return false;
  if (typeof row.alertId !== "string" || !row.alertId) return false;
  if (typeof row.userId !== "string" || !row.userId) return false;
  if (typeof row.symbol !== "string" || !/^[A-Z0-9.^=-]{1,12}$/.test(row.symbol)) return false;
  if (row.direction !== "above" && row.direction !== "below") return false;
  if (!Number.isFinite(Number(row.targetPrice)) || !Number.isFinite(Number(row.price))) return false;

  return true;
}

/** Normalizes `evaluate_price_alerts` output; unknown rows are dropped. */
export function parseEvaluateResult(raw: unknown): EvaluateResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { evaluated: 0, quietDeferred: 0, triggered: [], minute: null };
  }
  const source = raw as Record<string, unknown>;

  const evaluatedRaw = Number(source.evaluated);
  const quietRaw = Number(source.quietDeferred);
  const minuteRaw = Number(source.minute);
  const triggeredRaw = Array.isArray(source.triggered) ? source.triggered : [];

  return {
    evaluated: Number.isFinite(evaluatedRaw) ? Math.max(0, Math.trunc(evaluatedRaw)) : 0,
    quietDeferred: Number.isFinite(quietRaw) ? Math.max(0, Math.trunc(quietRaw)) : 0,
    minute: Number.isFinite(minuteRaw) ? Math.trunc(minuteRaw) : null,
    triggered: triggeredRaw.filter(isTriggeredAlert).map((alert) => ({
      ...alert,
      targetPrice: Number(alert.targetPrice),
      price: Number(alert.price),
      note: typeof alert.note === "string" ? alert.note : null,
      channels: Array.isArray(alert.channels)
        ? alert.channels.filter((channel): channel is string => typeof channel === "string")
        : [],
    })),
  };
}
