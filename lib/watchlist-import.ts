/**
 * 「导入行情里的自选股」——研究页（标的池 / 相关性矩阵）用。
 *
 * 数据来源按可靠性排序：
 *   1. **本地 scoped key** `data-insider:user:<uid>:watchlist:v1`（登录时写这里）
 *   2. **本地共享 key** `data-insider:watchlist:v1`（游客模式 / 老数据）
 *   3. 本地都没有时，再问一次云端 `GET /api/me/watchlist`（换了新设备也能导入）
 *
 * 为什么本地优先：行情页每次改动都会立刻落本地，且本地存的就是「当前正在看的那个自选列表」；
 * 云端接口不带 `listId` 时返回的是默认列表，未必是用户眼前这一份。本地为空才走云端兜底。
 */

import { scopedStorageKey } from "@/lib/dashboard-storage";

/** 与 `components/Dashboard.tsx` 的 WATCHLIST_KEY 保持一致。 */
export const WATCHLIST_STORAGE_KEY = "data-insider:watchlist:v1";

/**
 * 代码格式与研究页 `normalizeSymbol` 一致：
 * 大写字母开头，后面允许字母 / 数字 / `.` / `-`，总长 ≤ 12。
 * 用同一套规则解析，避免导入进来看不见（被加载环节丢掉）。
 */
const SYMBOL_RE = /^[A-Z][A-Z0-9.-]{0,11}$/;

export function normalizeWatchlistSymbol(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = value.trim().toUpperCase();
  return SYMBOL_RE.test(cleaned) ? cleaned : "";
}

/** 去重 + 归一化 + 保序（最多 `limit` 个）。`normalize` 可按调用方规则替换。 */
export function sanitizeSymbols(
  values: unknown,
  limit = Number.POSITIVE_INFINITY,
  normalize: (value: unknown) => string = normalizeWatchlistSymbol,
): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const next: string[] = [];
  for (const value of values) {
    const symbol = normalize(value);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    next.push(symbol);
    if (next.length >= limit) break;
  }
  return next;
}

/** 解析 localStorage 里的自选股数组（损坏 / 非数组 → 空）。 */
export function parseWatchlistSymbols(
  raw: string | null,
  limit = Number.POSITIVE_INFINITY,
  normalize: (value: unknown) => string = normalizeWatchlistSymbol,
): string[] {
  if (!raw) return [];
  try {
    return sanitizeSymbols(JSON.parse(raw), limit, normalize);
  } catch {
    return [];
  }
}

type Readable = { getItem: (key: string) => string | null };

/**
 * 本地自选股：先看该账号自己的副本，再回退到共享 key（游客 / 老数据）。
 *
 * 只读不写：导入是「翻一下行情页存了什么」，不该顺手改别人的存储
 * （`readScopedRaw` 会把共享 key 复制成 scoped，那属于行情页自己的迁移逻辑）。
 */
export function readLocalWatchlistSymbols(
  userId: string | null | undefined,
  storage: Readable | null | undefined,
  limit = Number.POSITIVE_INFINITY,
  normalize: (value: unknown) => string = normalizeWatchlistSymbol,
): string[] {
  if (!storage) return [];
  try {
    const scoped = scopedStorageKey(WATCHLIST_STORAGE_KEY, userId);
    const own = storage.getItem(scoped);
    if (own) {
      const parsed = parseWatchlistSymbols(own, limit, normalize);
      if (parsed.length > 0) return parsed;
    }
    if (!userId) return [];
    return parseWatchlistSymbols(storage.getItem(WATCHLIST_STORAGE_KEY), limit, normalize);
  } catch {
    // 隐私模式读 localStorage 会抛异常
    return [];
  }
}

type WatchlistFetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * 云端自选股（默认列表）：`GET /api/me/watchlist` →
 * `{ watchlist: { workspaceId, watchlist: { items: [{ symbol, sortOrder }] } } }`。
 *
 * 401 / 404（未登录 / 认证未启用）/ 网络异常都返回空数组，调用方据此显示「还没有自选股」。
 */
export async function fetchCloudWatchlistSymbols(
  fetchImpl: WatchlistFetch = fetch,
  limit = Number.POSITIVE_INFINITY,
  normalize: (value: unknown) => string = normalizeWatchlistSymbol,
): Promise<string[]> {
  try {
    const response = await fetchImpl("/api/me/watchlist", {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return [];
    const payload: unknown = await response.json();
    return sanitizeSymbols(extractCloudItems(payload), limit, normalize);
  } catch {
    return [];
  }
}

/** 从云端返回里挖出 `items[].symbol`，按 `sortOrder` 还原顺序。 */
function extractCloudItems(payload: unknown): unknown[] {
  if (!payload || typeof payload !== "object") return [];
  const outer = (payload as Record<string, unknown>).watchlist;
  if (!outer || typeof outer !== "object") return [];
  const list = (outer as Record<string, unknown>).watchlist;
  if (!list || typeof list !== "object") return [];
  const items = (list as Record<string, unknown>).items;
  if (!Array.isArray(items)) return [];

  return items
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
    .map((item) => item.symbol);
}

export type WatchlistImportSource = "local" | "cloud" | "none";

export interface WatchlistImportResult {
  symbols: string[];
  source: WatchlistImportSource;
}

/**
 * 取「行情里的自选股」：本地优先，本地为空再问云端。
 * 无 `userId` 时（游客）只读本地共享 key，不发起网络请求。
 */
export async function loadWatchlistSymbols(
  userId: string | null | undefined,
  options: {
    storage?: Readable | null;
    fetchImpl?: WatchlistFetch;
    limit?: number;
    /** 调用方自己的代码规则（回测库允许 `^GSPC` / `=F`，研究页不允许） */
    normalize?: (value: unknown) => string;
  } = {},
): Promise<WatchlistImportResult> {
  const limit = options.limit ?? Number.POSITIVE_INFINITY;
  const normalize = options.normalize ?? normalizeWatchlistSymbol;
  const storage =
    options.storage === undefined && typeof window !== "undefined"
      ? (window.localStorage as Readable)
      : (options.storage ?? null);

  const local = readLocalWatchlistSymbols(userId, storage, limit, normalize);
  if (local.length > 0) return { symbols: local, source: "local" };

  // 游客没必要为一次导入打接口；登录态才尝试云端兜底（换设备场景）
  if (!userId) return { symbols: [], source: "none" };

  const cloud = await fetchCloudWatchlistSymbols(options.fetchImpl ?? fetch, limit, normalize);
  return cloud.length > 0 ? { symbols: cloud, source: "cloud" } : { symbols: [], source: "none" };
}

/**
 * 合并进现有标的池：**已在池中的跳过**，新标的追加在后面，并遵守上限。
 * 返回实际新增数量，方便提示「导入 N 只 / 都已经在池里」。
 */
export function mergeSymbols(
  current: string[],
  incoming: string[],
  limit = Number.POSITIVE_INFINITY,
  normalize: (value: unknown) => string = normalizeWatchlistSymbol,
): { next: string[]; added: number } {
  const next = [...current];
  const seen = new Set(current);
  let added = 0;

  for (const value of incoming) {
    const symbol = normalize(value);
    if (!symbol || seen.has(symbol)) continue;
    if (next.length >= limit) break;
    seen.add(symbol);
    next.push(symbol);
    added += 1;
  }

  return { next, added };
}
