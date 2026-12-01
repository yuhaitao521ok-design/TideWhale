import { sanitizeAdminPaletteSet, type AdminPaletteSet } from "@/lib/admin-appearance";
import { sanitizeIndicatorConfigs, type IndicatorConfig } from "@/lib/indicators";
import {
  RANGE_KEYS,
  isIntervalAllowed,
  isIntervalKey,
  isRangeKey,
  type ChartMode,
  type IntervalKey,
  type RangeKey,
} from "@/lib/types";

/**
 * Chart preferences that follow the account across devices (Phase 1c).
 *
 * Kept as pure data + sanitizers so the Dashboard can call them from the
 * browser and the API route can reuse the exact same validation.
 */
export interface ChartSettings {
  range: RangeKey;
  mode: ChartMode;
  intervals: Partial<Record<RangeKey, IntervalKey>>;
  indicators: IndicatorConfig[];
}

/** Every synced section carries the epoch ms of its last change. */
export interface SettingsSection<T> {
  updatedAt: number;
  value: T;
}

/** Sections currently synced. Add new keys here as later phases land. */
export interface SettingsData {
  chart?: SettingsSection<ChartSettings>;
  /** 后台（/admin）外观：亮/暗两套配色跟着账号走。 */
  appearance?: SettingsSection<AdminPaletteSet>;
}

/** Shape returned by GET/PATCH `/api/me/settings`. */
export interface CloudSettingsPayload {
  version: number;
  data: SettingsData;
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  range: "1M",
  mode: "line",
  intervals: {},
  indicators: [],
};

/** Must match the `octet_length(...) > 16384` guard in the SQL RPC. */
export const MAX_SETTINGS_BYTES = 16 * 1024;

function sanitizeIntervals(raw: unknown): Partial<Record<RangeKey, IntervalKey>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const next: Partial<Record<RangeKey, IntervalKey>> = {};

  for (const range of RANGE_KEYS) {
    const candidate = source[range];
    if (typeof candidate !== "string" || !isIntervalKey(candidate)) continue;
    // Drop combinations the chart API rejects, so a stale client can never
    // write an invalid range/interval pair into the account.
    if (!isIntervalAllowed(range, candidate)) continue;
    next[range] = candidate;
  }

  return next;
}

/** Returns null when the payload is not a usable chart setting. */
export function sanitizeChartSettings(raw: unknown): ChartSettings | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;

  const range = typeof source.range === "string" && isRangeKey(source.range) ? source.range : null;
  const mode = source.mode === "line" || source.mode === "candle" ? source.mode : null;
  if (!range || !mode) return null;

  return {
    range,
    mode,
    intervals: sanitizeIntervals(source.intervals),
    indicators: sanitizeIndicatorConfigs(source.indicators),
  };
}

/**
 * 返回 null 表示这份数据根本不是配色设置（调用方应拒绝写入）；
 * 三个作用域各自非法时只丢那一格，见 `sanitizeAdminPaletteSet`。
 */
export function sanitizeAppearanceSettings(raw: unknown): AdminPaletteSet | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return sanitizeAdminPaletteSet(raw);
}

export function appearanceSection(
  set: AdminPaletteSet,
  updatedAt: number,
): SettingsSection<AdminPaletteSet> {
  return {
    updatedAt: Number.isFinite(updatedAt) ? Math.max(0, Math.floor(updatedAt)) : 0,
    value: sanitizeAdminPaletteSet(set),
  };
}

function readSection<T>(
  raw: unknown,
  sanitize: (value: unknown) => T | null,
): SettingsSection<T> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const section = raw as Record<string, unknown>;

  const value = sanitize(section.value);
  if (!value) return null;

  const updatedAt =
    typeof section.updatedAt === "number" && Number.isFinite(section.updatedAt)
      ? Math.max(0, Math.floor(section.updatedAt))
      : 0;

  return { updatedAt, value };
}

/** Drops unknown sections and normalizes every value it keeps. */
export function sanitizeSettingsData(raw: unknown): SettingsData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const next: SettingsData = {};

  const chart = readSection(source.chart, sanitizeChartSettings);
  if (chart) next.chart = chart;

  const appearance = readSection(source.appearance, sanitizeAppearanceSettings);
  if (appearance) next.appearance = appearance;

  return next;
}

export function chartSection(settings: ChartSettings, updatedAt: number): SettingsSection<ChartSettings> {
  return {
    updatedAt: Number.isFinite(updatedAt) ? Math.max(0, Math.floor(updatedAt)) : 0,
    value: settings,
  };
}

export type SectionWinner = "local" | "remote" | "none";

/**
 * Decide which side wins for one section.
 *
 * - a missing side loses;
 * - identical timestamps return "none", so two devices that already agree never
 *   ping-pong writes forever.
 */
export function pickNewerSection<T>(
  local: SettingsSection<T> | undefined,
  remote: SettingsSection<T> | undefined,
): SectionWinner {
  if (!local && !remote) return "none";
  if (!remote) return "local";
  if (!local) return "remote";
  if (remote.updatedAt > local.updatedAt) return "remote";
  if (local.updatedAt > remote.updatedAt) return "local";
  return "none";
}

/** True when the serialized sections would exceed the server-side guard. */
export function exceedsSettingsLimit(sections: SettingsData): boolean {
  return JSON.stringify(sections).length > MAX_SETTINGS_BYTES;
}

/** Parse the per-user local cache (`data-insider:user:<id>:settings:v1`). */
export function parseSettingsCache(raw: string | null): SettingsData {
  if (!raw) return {};
  try {
    return sanitizeSettingsData(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function serializeSettingsCache(sections: SettingsData): string {
  return JSON.stringify(sections);
}
