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

type WritableStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): WritableStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    // Safari 隐私模式访问 localStorage 会抛异常
    return null;
  }
}

/**
 * 把全局 key 转成"按用户隔离"的 key。
 *
 * `data-insider:alerts:v1` → `data-insider:user:<uid>:alerts:v1`；
 * `userId` 为空（未登录 / 游客）时原样返回。
 *
 * 为什么需要：同一个浏览器可以换账号，而 `data-insider:alerts:v1` 这类 key 是共享的。
 * 曾出现过把 A 账号同步下来的提醒（带服务端 uuid）写进共享 key，B 账号上行时撞到
 * A 的行，被 RLS 拒绝（42501），界面永久显示「提醒保存失败」。
 */
export function scopedStorageKey(base: string, userId: string | null | undefined): string {
  if (!userId) return base;
  return base.replace("data-insider:", `data-insider:user:${userId}:`);
}

/**
 * 读一个"按用户隔离"的 key：
 *   1. 优先读该用户自己的 scoped key；
 *   2. 没有时回退到共享 key（老数据 / 游客时期的设置），并**复制**到 scoped key，
 *      这样以后该用户就用自己的副本，不会再与其它账号互相覆盖。
 */
export function readScopedRaw(
  base: string,
  userId: string | null | undefined,
  storage: WritableStorage | null = defaultStorage(),
): string | null {
  if (!storage) return null;
  const scoped = scopedStorageKey(base, userId);
  try {
    const own = storage.getItem(scoped);
    if (own !== null) return own;
    if (!userId) return null;
    const legacy = storage.getItem(base);
    if (legacy === null) return null;
    storage.setItem(scoped, legacy);
    return legacy;
  } catch {
    return null;
  }
}

/** 写"按用户隔离"的 key；未登录时写共享 key（游客模式）。 */
export function writeScopedRaw(
  base: string,
  value: string,
  userId: string | null | undefined,
  storage: WritableStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(scopedStorageKey(base, userId), value);
  } catch {
    // 配额 / 隐私模式：忽略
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
