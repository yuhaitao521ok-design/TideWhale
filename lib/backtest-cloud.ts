import {
  MAX_SNAPSHOTS,
  type BacktestSnapshot,
} from "@/lib/backtest-snapshot";
import { INTERVAL_KEYS, RANGE_KEYS, type IntervalKey, type RangeKey } from "@/lib/types";

/** Row shape returned by `get_my_backtest_snapshots()`. */
export interface CloudSnapshot {
  id: string;
  label: string;
  result: unknown;
  createdAt: string;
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
 * Local snapshot ids look like `<epoch>-AAPL`. The database column is uuid, so
 * remap every legacy id before the first upload.
 */
export function normalizeSnapshotIds(snapshots: BacktestSnapshot[]): BacktestSnapshot[] {
  return snapshots.map((snapshot) =>
    isUuid(snapshot.id) ? snapshot : { ...snapshot, id: randomUuid() },
  );
}

/** Local model -> SQL payload; the whole snapshot (except id/label) lives in `result`. */
export function snapshotsToPayload(snapshots: BacktestSnapshot[]): CloudSnapshot[] {
  return snapshots.slice(0, MAX_SNAPSHOTS).map((snapshot) => ({
    id: snapshot.id,
    label: snapshot.label,
    result: {
      symbol: snapshot.symbol,
      range: snapshot.range,
      interval: snapshot.interval,
      params: snapshot.params,
      equity: snapshot.equity,
      stats: snapshot.stats,
      createdAt: snapshot.createdAt,
    },
    createdAt: new Date(snapshot.createdAt).toISOString(),
  }));
}

function isRange(value: unknown): value is RangeKey {
  return typeof value === "string" && (RANGE_KEYS as readonly string[]).includes(value);
}

function isInterval(value: unknown): value is IntervalKey {
  return typeof value === "string" && (INTERVAL_KEYS as readonly string[]).includes(value);
}

/** SQL payload -> local model; malformed rows are dropped instead of crashing the page. */
export function payloadToSnapshots(raw: unknown): BacktestSnapshot[] {
  if (!Array.isArray(raw)) return [];

  const next: BacktestSnapshot[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const result = row.result;
    if (!result || typeof result !== "object" || Array.isArray(result)) continue;
    const value = result as Record<string, unknown>;

    if (typeof value.symbol !== "string" || !/^[A-Z0-9.^=-]{1,12}$/.test(value.symbol)) continue;
    if (!isRange(value.range) || !isInterval(value.interval)) continue;
    if (!value.params || typeof value.params !== "object") continue;
    if (!value.stats || typeof value.stats !== "object") continue;
    if (!Array.isArray(value.equity) || value.equity.length < 2) continue;

    const createdAtRaw = Number(value.createdAt);
    const createdAt = Number.isFinite(createdAtRaw) ? createdAtRaw : Date.parse(String(row.createdAt ?? ""));

    next.push({
      id: typeof row.id === "string" && isUuid(row.id) ? row.id : randomUuid(),
      label:
        typeof row.label === "string" && row.label.trim()
          ? row.label.trim().slice(0, 60)
          : `${value.symbol} · snapshot`,
      symbol: value.symbol,
      range: value.range,
      interval: value.interval,
      params: value.params as BacktestSnapshot["params"],
      equity: value.equity as BacktestSnapshot["equity"],
      stats: value.stats as BacktestSnapshot["stats"],
      createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
    });
    if (next.length >= MAX_SNAPSHOTS) break;
  }

  return next;
}

function snapshotKey(snapshot: BacktestSnapshot): string {
  return `${snapshot.symbol}|${snapshot.label}|${snapshot.createdAt}`;
}

/** Union of local and cloud snapshots (cloud wins on the same key), newest first. */
export function mergeSnapshots(
  local: BacktestSnapshot[],
  cloud: BacktestSnapshot[],
): BacktestSnapshot[] {
  const seen = new Set<string>();
  const merged: BacktestSnapshot[] = [];

  for (const snapshot of [...cloud, ...local]) {
    const key = snapshotKey(snapshot);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(snapshot);
  }

  return merged
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_SNAPSHOTS);
}

/** Compare payloads ignoring order (used to skip redundant PUTs). */
export function sameSnapshotPayload(a: CloudSnapshot[], b: CloudSnapshot[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort((x, y) => x.id.localeCompare(y.id));
  const sortedB = [...b].sort((x, y) => x.id.localeCompare(y.id));
  return JSON.stringify(sortedA) === JSON.stringify(sortedB);
}

export function parseSnapshotsCache(raw: string | null): BacktestSnapshot[] {
  if (!raw) return [];
  try {
    return payloadToSnapshots(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function serializeSnapshotsCache(snapshots: BacktestSnapshot[]): string {
  return JSON.stringify(snapshotsToPayload(snapshots));
}
