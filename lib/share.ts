/**
 * Read-only share links (Phase 3).
 *
 * The raw token only ever exists in the URL handed to the user; the database
 * stores `sha256(token)`. Public pages look the row up by hash through the
 * Worker (service role) and render the frozen `snapshot`, never live tables.
 *
 * Pure parts live here so they can be unit tested without a browser.
 */

import { generateToken, hashToken } from "@/lib/token";

export const SHARE_RESOURCE_TYPES = ["watchlist", "research_pool", "backtest", "report"] as const;
export type ShareResourceType = (typeof SHARE_RESOURCE_TYPES)[number];

export interface ShareSnapshotGroup {
  name: string;
  symbols: string[];
}

/** Frozen backtest summary shown on `/s/<token>` (type === "backtest"). */
export interface ShareBacktestMetrics {
  symbol: string;
  range: string;
  interval: string;
  strategy: string;
  initialCapital: number;
  totalReturn: number | null;
  benchmarkReturn: number | null;
  cagr: number | null;
  maxDrawdown: number | null;
  maxDrawdownDays: number | null;
  sharpe: number | null;
  tradeCount: number;
}

/** Downsampled equity points; enough for a sparkline, small enough for JSONB. */
export interface ShareBacktestPoint {
  t: number;
  v: number;
}

/** One index row in a market digest (type === "report"). */
export interface ShareReportIndex {
  symbol: string;
  name: string;
  price: number | null;
  changePercent: number | null;
}

/** One watchlist mover in a market digest. */
export interface ShareReportMover {
  symbol: string;
  price: number | null;
  changePercent: number | null;
}

export interface ShareReport {
  generatedAt: string;
  /** Free-text note written by the author (trimmed, ≤ 280 chars). */
  note: string;
  breadth: {
    count: number;
    advancers: number;
    decliners: number;
    averageChangePercent: number | null;
  } | null;
  indices: ShareReportIndex[];
  /** Top movers around the note (usually 3 up + 3 down), ranked by |change|. */
  movers: ShareReportMover[];
}

export interface ShareSnapshot {
  type: ShareResourceType;
  title: string;
  symbols: string[];
  groups: ShareSnapshotGroup[];
  createdAt: string;
  backtest?: ShareBacktestMetrics;
  equity?: ShareBacktestPoint[];
  report?: ShareReport;
}

/** Keep the JSONB small; the API rejects anything bigger. */
export const MAX_SHARE_SYMBOLS = 100;
export const MAX_SHARE_GROUPS = 12;
export const MAX_SHARE_SNAPSHOT_BYTES = 64 * 1024;
/** Equity sparkline resolution for backtest shares. */
export const MAX_SHARE_EQUITY_POINTS = 120;
/** Market digest caps (type === "report"). */
export const MAX_REPORT_INDICES = 12;
export const MAX_REPORT_MOVERS = 20;
export const MAX_REPORT_NOTE = 280;
/** Default / max lifetime in days. */
export const DEFAULT_SHARE_DAYS = 30;
export const MAX_SHARE_DAYS = 365;

const SYMBOL_RE = /^[A-Z0-9.^=-]{1,12}$/;

/** 32 random bytes → 43-char URL-safe token. */
export function generateShareToken(): string {
  return generateToken();
}

/** sha256(token) as lowercase hex; this is what the database stores. */
export async function hashShareToken(token: string): Promise<string> {
  return hashToken(token);
}

/** Clamps to 1..365; invalid / missing input falls back to 30 days. */
export function normalizeShareDays(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SHARE_DAYS;
  return Math.min(MAX_SHARE_DAYS, Math.max(1, Math.trunc(parsed)));
}

export interface ShareLinkMeta {
  id: string;
  resourceType: ShareResourceType;
  resourceId: string;
  expiresAt: string | null;
  revokedAt: string | null;
  viewCount: number;
  createdAt: string | null;
  title: string;
}

export type ShareLinkStatus = "active" | "revoked" | "expired";

/** Revoked beats expired; invalid dates count as expired (fail closed). */
export function shareLinkStatus(
  link: Pick<ShareLinkMeta, "revokedAt" | "expiresAt">,
  now: Date = new Date(),
): ShareLinkStatus {
  if (link.revokedAt) return "revoked";
  if (isShareExpired(link.expiresAt, now)) return "expired";
  return "active";
}

/** Invalid timestamps are treated as expired (fail closed). */
export function isShareExpired(expiresAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!expiresAt) return false;
  const time = Date.parse(expiresAt);
  if (!Number.isFinite(time)) return true;
  return time <= now.getTime();
}

export function isShareResourceType(value: unknown): value is ShareResourceType {
  return typeof value === "string" && (SHARE_RESOURCE_TYPES as readonly string[]).includes(value);
}

/** Normalizes a snapshot read from JSONB; null when it cannot be rendered. */
export function parseShareSnapshot(raw: unknown): ShareSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;

  if (!isShareResourceType(source.type)) return null;

  const symbols = sanitizeSymbols(source.symbols);
  const groupsRaw = Array.isArray(source.groups) ? source.groups : [];
  const groups: ShareSnapshotGroup[] = [];
  for (const item of groupsRaw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const group = item as Record<string, unknown>;
    const name = typeof group.name === "string" ? group.name.trim().slice(0, 40) : "";
    const groupSymbols = sanitizeSymbols(group.symbols);
    if (!name || groupSymbols.length === 0) continue;
    groups.push({ name, symbols: groupSymbols });
    if (groups.length >= MAX_SHARE_GROUPS) break;
  }

  if (source.type === "backtest") {
    const backtest = parseBacktest(source.backtest);
    if (!backtest) return null;
    const equity = parseEquity(source.equity);
    const title =
      typeof source.title === "string" && source.title.trim()
        ? source.title.trim().slice(0, 80)
        : `${backtest.symbol} · ${backtest.strategy || "Backtest"}`;
    const createdAt = sanitizeTimestamp(source.createdAt);

    return {
      type: "backtest",
      title,
      symbols: symbols.length > 0 ? symbols : [backtest.symbol],
      groups,
      createdAt,
      backtest,
      equity,
    };
  }

  if (source.type === "report") {
    const report = parseReport(source.report);
    if (!report) return null;
    const title =
      typeof source.title === "string" && source.title.trim()
        ? source.title.trim().slice(0, 80)
        : `市场简报 · ${report.generatedAt.slice(0, 10)}`;

    return {
      type: "report",
      title,
      symbols,
      groups,
      createdAt: sanitizeTimestamp(source.createdAt),
      report,
    };
  }

  if (symbols.length === 0 && groups.length === 0) return null;

  const title =
    typeof source.title === "string" && source.title.trim()
      ? source.title.trim().slice(0, 80)
      : "Shared list";
  const createdAt =
    typeof source.createdAt === "string" && Number.isFinite(Date.parse(source.createdAt))
      ? new Date(source.createdAt).toISOString()
      : new Date().toISOString();

  return { type: source.type, title, symbols, groups, createdAt };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function finiteOrNull(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function clampText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function sanitizeTimestamp(value: unknown): string {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : new Date().toISOString();
}

function parseBacktest(raw: unknown): ShareBacktestMetrics | null {
  const row = asRecord(raw);
  if (!row) return null;

  const symbol = typeof row.symbol === "string" ? row.symbol.trim().toUpperCase() : "";
  if (!SYMBOL_RE.test(symbol)) return null;

  return {
    symbol,
    range: clampText(row.range, 12) || "1y",
    interval: clampText(row.interval, 12) || "1d",
    strategy: clampText(row.strategy, 60),
    initialCapital: Math.max(0, finiteOrNull(row.initialCapital) ?? 0),
    totalReturn: finiteOrNull(row.totalReturn),
    benchmarkReturn: finiteOrNull(row.benchmarkReturn),
    cagr: finiteOrNull(row.cagr),
    maxDrawdown: finiteOrNull(row.maxDrawdown),
    maxDrawdownDays: finiteOrNull(row.maxDrawdownDays),
    sharpe: finiteOrNull(row.sharpe),
    tradeCount: Math.max(0, Math.trunc(finiteOrNull(row.tradeCount) ?? 0)),
  };
}

function parseEquity(raw: unknown): ShareBacktestPoint[] {
  if (!Array.isArray(raw)) return [];
  const points: ShareBacktestPoint[] = [];
  for (const item of raw) {
    const row = asRecord(item);
    if (!row) continue;
    const t = finiteOrNull(row.t);
    const v = finiteOrNull(row.v);
    if (t === null || v === null) continue;
    points.push({ t, v });
  }
  return downsamplePoints(points, MAX_SHARE_EQUITY_POINTS);
}

function parseReportIndex(raw: unknown): ShareReportIndex | null {
  const row = asRecord(raw);
  if (!row) return null;

  const symbol = typeof row.symbol === "string" ? row.symbol.trim().toUpperCase() : "";
  if (!SYMBOL_RE.test(symbol)) return null;

  return {
    symbol,
    name: clampText(row.name, 40) || symbol,
    price: finiteOrNull(row.price),
    changePercent: finiteOrNull(row.changePercent),
  };
}

function parseReportMover(raw: unknown): ShareReportMover | null {
  const row = asRecord(raw);
  if (!row) return null;

  const symbol = typeof row.symbol === "string" ? row.symbol.trim().toUpperCase() : "";
  if (!SYMBOL_RE.test(symbol)) return null;

  return {
    symbol,
    price: finiteOrNull(row.price),
    changePercent: finiteOrNull(row.changePercent),
  };
}

function parseReport(raw: unknown): ShareReport | null {
  const row = asRecord(raw);
  if (!row) return null;

  const indices: ShareReportIndex[] = [];
  for (const item of Array.isArray(row.indices) ? row.indices : []) {
    const parsed = parseReportIndex(item);
    if (parsed) indices.push(parsed);
    if (indices.length >= MAX_REPORT_INDICES) break;
  }

  const movers: ShareReportMover[] = [];
  for (const item of Array.isArray(row.movers) ? row.movers : []) {
    const parsed = parseReportMover(item);
    if (parsed) movers.push(parsed);
    if (movers.length >= MAX_REPORT_MOVERS) break;
  }

  // 什么都不带的"简报"没有意义
  if (indices.length === 0 && movers.length === 0) return null;

  const breadthRaw = asRecord(row.breadth);
  const breadth = breadthRaw
    ? {
        count: Math.max(0, Math.trunc(finiteOrNull(breadthRaw.count) ?? 0)),
        advancers: Math.max(0, Math.trunc(finiteOrNull(breadthRaw.advancers) ?? 0)),
        decliners: Math.max(0, Math.trunc(finiteOrNull(breadthRaw.decliners) ?? 0)),
        averageChangePercent: finiteOrNull(breadthRaw.averageChangePercent),
      }
    : null;

  return {
    generatedAt: sanitizeTimestamp(row.generatedAt),
    note: clampText(row.note, MAX_REPORT_NOTE),
    breadth,
    indices,
    movers,
  };
}

/** Freezes a market digest for a share link; null when there is nothing to show. */
export function buildReportShareSnapshot(input: {
  title?: string;
  note?: string;
  generatedAt?: string;
  breadth?: {
    count: number;
    advancers: number;
    decliners: number;
    averageChangePercent: number | null;
  } | null;
  indices: { symbol: string; name?: string; price: number | null; changePercent: number | null }[];
  movers: { symbol: string; price: number | null; changePercent: number | null }[];
}): ShareSnapshot | null {
  const generatedAt = input.generatedAt ?? new Date().toISOString();

  return parseShareSnapshot({
    type: "report",
    title: input.title ?? `市场简报 · ${generatedAt.slice(0, 10)}`,
    createdAt: generatedAt,
    report: {
      generatedAt,
      note: input.note ?? "",
      breadth: input.breadth ?? null,
      indices: input.indices,
      movers: input.movers,
    },
  });
}

/** Evenly spaced subset that always keeps the first and last point. */
export function downsamplePoints(
  points: ShareBacktestPoint[],
  max: number = MAX_SHARE_EQUITY_POINTS,
): ShareBacktestPoint[] {
  if (points.length <= max || max < 2) return points.slice();
  const step = (points.length - 1) / (max - 1);
  const output: ShareBacktestPoint[] = [];
  for (let index = 0; index < max; index += 1) {
    output.push(points[Math.round(index * step)]);
  }
  return output;
}

/** Freezes a backtest summary for a share link; null when the input is unusable. */
export function buildBacktestShareSnapshot(input: {
  title: string;
  symbol: string;
  range: string;
  interval: string;
  strategy: string;
  initialCapital: number;
  totalReturn: number | null;
  benchmarkReturn: number | null;
  cagr: number | null;
  maxDrawdown: number | null;
  maxDrawdownDays: number | null;
  sharpe: number | null;
  tradeCount: number;
  equity: { t: number; v: number }[];
  createdAt?: string;
}): ShareSnapshot | null {
  return parseShareSnapshot({
    type: "backtest",
    title: input.title,
    symbols: [input.symbol],
    createdAt: input.createdAt ?? new Date().toISOString(),
    backtest: {
      symbol: input.symbol,
      range: input.range,
      interval: input.interval,
      strategy: input.strategy,
      initialCapital: input.initialCapital,
      totalReturn: input.totalReturn,
      benchmarkReturn: input.benchmarkReturn,
      cagr: input.cagr,
      maxDrawdown: input.maxDrawdown,
      maxDrawdownDays: input.maxDrawdownDays,
      sharpe: input.sharpe,
      tradeCount: input.tradeCount,
    },
    equity: input.equity,
  });
}

function sanitizeSymbols(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const next: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const symbol = item.trim().toUpperCase();
    if (!SYMBOL_RE.test(symbol) || next.includes(symbol)) continue;
    next.push(symbol);
    if (next.length >= MAX_SHARE_SYMBOLS) break;
  }
  return next;
}

/** Validates and freezes a snapshot before it is stored. */
export function buildShareSnapshot(input: {
  type: ShareResourceType;
  title: string;
  symbols: string[];
  groups?: { name: string; symbols: string[] }[];
  createdAt?: string;
}): ShareSnapshot {
  return (
    parseShareSnapshot({
      ...input,
      createdAt: input.createdAt ?? new Date().toISOString(),
    }) ?? {
      type: input.type,
      title: input.title.slice(0, 80),
      symbols: [],
      groups: [],
      createdAt: new Date().toISOString(),
    }
  );
}
