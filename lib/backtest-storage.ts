/**
 * 回测页（`/backtest`）的本地缓存：库与对比快照按用户隔离。
 *
 * 从 `components/backtest/BacktestDashboard.tsx` 抽出（2026-11-29）：
 * 原先直接摸 `window.localStorage`，抽出来后可注入 storage 做单测。
 */

import { sanitizeLibrary, type BacktestLibrary } from "@/lib/backtest-library";
import { serializeSnapshotsCache } from "@/lib/backtest-cloud";
import type { BacktestSnapshot } from "@/lib/backtest-snapshot";

type WritableStorage = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): WritableStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Per-user caches for the Phase 1c backtest sync. */
export function libraryCacheKey(userId: string): string {
  return `data-insider:user:${userId}:backtest-library:v2`;
}

export function snapshotsCacheKey(userId: string): string {
  return `data-insider:user:${userId}:backtest-snapshots:v1`;
}

export function readLibraryCache(
  userId: string,
  storage: WritableStorage | null = defaultStorage(),
): BacktestLibrary | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(libraryCacheKey(userId));
    if (!raw) return null;
    return sanitizeLibrary(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeLibraryCache(
  userId: string,
  library: BacktestLibrary,
  storage: WritableStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(libraryCacheKey(userId), JSON.stringify(library));
  } catch {
    // 忽略写入失败
  }
}

export function writeSnapshotsCache(
  userId: string,
  snapshots: BacktestSnapshot[],
  storage: WritableStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(snapshotsCacheKey(userId), serializeSnapshotsCache(snapshots));
  } catch {
    // 忽略写入失败
  }
}
