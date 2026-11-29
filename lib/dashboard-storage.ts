/**
 * Dashboard 用到的本地缓存键与写入助手（从 components/Dashboard.tsx 抽出）。
 *
 * 这些函数都是"按用户隔离的 localStorage 缓存"：云同步失败时先落本地，
 * 换设备/隐私模式下写入失败要静默忽略，不能影响主流程。
 *
 * `storage` 参数默认取 `window.localStorage`，测试里可注入假实现。
 */

import { serializeAlertsCache } from "@/lib/alerts-cloud";
import type { PriceAlert } from "@/lib/alerts";
import {
  parseSettingsCache,
  serializeSettingsCache,
  type SettingsData,
} from "@/lib/user-settings";

type WritableStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): WritableStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    // Safari 隐私模式访问 localStorage 会抛异常
    return null;
  }
}

/** 上次选中的自选列表（按账号 + 工作区隔离），换设备时回落到默认列表 */
export function watchlistActiveKey(userId: string, workspaceId = ""): string {
  return workspaceId
    ? `data-insider:user:${userId}:watchlist:active:${workspaceId}`
    : `data-insider:user:${userId}:watchlist:active`;
}

/** Per-user local cache of the synced settings (Phase 1c). */
export function settingsCacheKey(userId: string): string {
  return `data-insider:user:${userId}:settings:v1`;
}

/** 只覆盖 chart 分区，其他分区保持缓存里的旧值（云同步按 section 合并的镜像） */
export function cacheChartSettings(
  userId: string,
  sections: SettingsData,
  storage: WritableStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const key = settingsCacheKey(userId);
    const existing = parseSettingsCache(storage.getItem(key));
    if (sections.chart) existing.chart = sections.chart;
    storage.setItem(key, serializeSettingsCache(existing));
  } catch {
    // 隐私模式等写入失败场景：忽略，下一次同步仍会重试
  }
}

/** Per-user local cache of synced price alerts (Phase 1c). */
export function alertsCacheKey(userId: string): string {
  return `data-insider:user:${userId}:alerts:v1`;
}

export function cacheAlerts(
  userId: string,
  alerts: PriceAlert[],
  storage: WritableStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(alertsCacheKey(userId), serializeAlertsCache(alerts));
  } catch {
    // 忽略写入失败
  }
}
