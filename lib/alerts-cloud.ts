import {
  MAX_ALERTS,
  isAlertDirection,
  sanitizeAlerts,
  type PriceAlert,
} from "@/lib/alerts";

/**
 * Cloud shape returned by `get_my_alerts()` / `replace_my_alerts()`.
 * Field names follow the SQL payload (camelCase) so the API can pass it through.
 */
export interface CloudAlert {
  id: string;
  symbol: string;
  direction: "above" | "below";
  targetPrice: number;
  status: "active" | "triggered" | "paused";
  triggeredAt: string | null;
  triggeredPrice: number | null;
  createdAt: string;
}

export interface CloudAlertPayload {
  alerts: CloudAlert[];
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function randomUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (char) =>
    (Number(char) ^ (Math.floor(Math.random() * 16) & (Number(char) >> 2))).toString(16).slice(0, 1),
  );
}

/**
 * Local alerts created before Phase 1c use ids like `lz3k9-a1b2c`. The database
 * column is uuid, so map every legacy id to a real uuid before the first upload.
 * Returns the same map for alerts that already have uuid ids so repeated calls
 * stay stable within one session.
 */
export function normalizeAlertIds(alerts: PriceAlert[]): {
  alerts: PriceAlert[];
  idMap: Record<string, string>;
} {
  const idMap: Record<string, string> = {};

  const next = alerts.map((alert) => {
    if (isUuid(alert.id)) {
      idMap[alert.id] = alert.id;
      return alert;
    }
    const uuid = randomUuid();
    idMap[alert.id] = uuid;
    return { ...alert, id: uuid };
  });

  return { alerts: next, idMap };
}

/** Client -> SQL payload. `paused` never comes from the local model. */
export function localAlertsToPayload(alerts: PriceAlert[]): CloudAlert[] {
  return alerts.slice(0, MAX_ALERTS).map((alert) => ({
    id: alert.id,
    symbol: alert.symbol,
    direction: alert.direction,
    targetPrice: alert.price,
    status: alert.triggeredAt ? "triggered" : "active",
    triggeredAt: alert.triggeredAt,
    triggeredPrice: alert.triggeredPrice,
    createdAt: alert.createdAt,
  }));
}

function toIso(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** SQL payload -> local model; rows that fail validation are dropped. */
export function cloudToLocalAlerts(raw: unknown): PriceAlert[] {
  if (!Array.isArray(raw)) return [];

  const next: PriceAlert[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;

    const symbol = typeof row.symbol === "string" ? row.symbol : "";
    if (!/^[A-Z0-9.^=-]{1,12}$/.test(symbol)) continue;
    if (!isAlertDirection(row.direction)) continue;

    const price = Number(row.targetPrice);
    if (!Number.isFinite(price) || price <= 0) continue;

    const triggeredAt = toIso(row.triggeredAt);
    const triggeredPriceRaw = Number(row.triggeredPrice);
    const createdAt = toIso(row.createdAt) ?? new Date().toISOString();

    next.push({
      id: typeof row.id === "string" && isUuid(row.id) ? row.id : randomUuid(),
      symbol,
      direction: row.direction,
      price,
      createdAt,
      // `paused` has no local representation yet: treat it as already triggered
      // so the browser never fires it by accident (Phase 2 adds the UI).
      triggeredAt: row.status === "paused" ? (triggeredAt ?? createdAt) : triggeredAt,
      triggeredPrice:
        Number.isFinite(triggeredPriceRaw) && row.triggeredPrice !== null
          ? triggeredPriceRaw
          : null,
    });
    if (next.length >= MAX_ALERTS) break;
  }

  return next;
}

/** Same symbol + direction + price means "the same alert" across devices. */
export function alertKey(alert: Pick<PriceAlert, "symbol" | "direction" | "price">): string {
  return `${alert.symbol.toUpperCase()}|${alert.direction}|${alert.price}`;
}

/**
 * Union of local and cloud alerts: cloud wins for the same key (it carries the
 * triggered state), local-only alerts are appended afterwards (first-login import).
 */
export function mergeAlerts(local: PriceAlert[], cloud: PriceAlert[]): PriceAlert[] {
  const seen = new Set<string>();
  const merged: PriceAlert[] = [];

  for (const alert of cloud) {
    const key = alertKey(alert);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(alert);
    if (merged.length >= MAX_ALERTS) return merged;
  }

  for (const alert of local) {
    const key = alertKey(alert);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(alert);
    if (merged.length >= MAX_ALERTS) return merged;
  }

  return merged;
}

/** Compare two payloads exactly (used to skip redundant PUTs). */
export function sameAlertPayload(a: CloudAlert[], b: CloudAlert[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort((x, y) => x.id.localeCompare(y.id));
  const sortedB = [...b].sort((x, y) => x.id.localeCompare(y.id));
  return JSON.stringify(sortedA) === JSON.stringify(sortedB);
}

/** Parse the per-user local cache (`data-insider:user:<id>:alerts:v1`). */
export function parseAlertsCache(raw: string | null): PriceAlert[] {
  if (!raw) return [];
  try {
    return sanitizeAlerts(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function serializeAlertsCache(alerts: PriceAlert[]): string {
  return JSON.stringify(alerts);
}
