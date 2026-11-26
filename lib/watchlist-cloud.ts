import { sanitizeGroups, type WatchlistGroup } from "@/lib/watchlist";

export interface CloudWatchlistItem {
  symbol: string;
  groupId: string | null;
  sortOrder: number;
}

export interface CloudWatchlistGroup {
  id: string;
  name: string;
  sortOrder: number;
}

export interface CloudWatchlistPayload {
  workspaceId: string;
  watchlist: {
    id: string;
    name: string;
    version: number;
    items: CloudWatchlistItem[];
    groups: CloudWatchlistGroup[];
  };
}

export interface LocalWatchlistState {
  watchlist: string[];
  groups: WatchlistGroup[];
  groupMap: Record<string, string>;
}

/** List-level metadata returned by `get_my_watchlists()`. */
export interface CloudWatchlistSummary {
  id: string;
  name: string;
  isDefault: boolean;
  version: number;
  itemCount: number;
  groupCount: number;
}

/** Shape returned by `GET /api/me/watchlists`. */
export interface CloudWatchlistsPayload {
  workspaceId: string;
  lists: CloudWatchlistSummary[];
}

/** Must match the `>= 6` guard in `create_my_watchlist`. */
export const MAX_WATCHLISTS = 6;

/** Must match the `char_length(...) between 1 and 20` guard in SQL. */
export const MAX_WATCHLIST_NAME = 20;

/** Trims + collapses inner whitespace; null means the name is unusable. */
export function sanitizeWatchlistName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name || name.length > MAX_WATCHLIST_NAME) return null;
  return name;
}

/** Drops rows that are not usable lists instead of crashing the picker. */
export function parseWatchlistSummaries(raw: unknown): CloudWatchlistSummary[] {
  if (!Array.isArray(raw)) return [];

  const next: CloudWatchlistSummary[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;

    if (typeof row.id !== "string" || !isUuid(row.id)) continue;
    const name = typeof row.name === "string" ? row.name.trim().slice(0, MAX_WATCHLIST_NAME) : "";
    if (!name) continue;

    const version = Number(row.version);
    const itemCount = Number(row.itemCount);
    const groupCount = Number(row.groupCount);

    next.push({
      id: row.id,
      name,
      isDefault: row.isDefault === true,
      version: Number.isFinite(version) ? Math.max(0, Math.trunc(version)) : 0,
      itemCount: Number.isFinite(itemCount) ? Math.max(0, Math.trunc(itemCount)) : 0,
      groupCount: Number.isFinite(groupCount) ? Math.max(0, Math.trunc(groupCount)) : 0,
    });
    if (next.length >= MAX_WATCHLISTS) break;
  }

  return next;
}

export function parseWatchlistsPayload(raw: unknown): CloudWatchlistsPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  return {
    workspaceId: typeof source.workspaceId === "string" ? source.workspaceId : "",
    lists: parseWatchlistSummaries(source.lists),
  };
}

/**
 * Stored active list wins only while it still exists (another device may have
 * deleted it); otherwise fall back to the default list, then the first one.
 */
export function pickActiveListId(
  lists: CloudWatchlistSummary[],
  stored: string | null,
): string | null {
  if (lists.length === 0) return null;
  if (stored && lists.some((list) => list.id === stored)) return stored;
  return (lists.find((list) => list.isDefault) ?? lists[0]).id;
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
  // Extremely old browsers only; group ids are internal and scoped to a list.
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * The first upload may contain legacy `g...` group ids created before Phase 1b.
 * The database column is uuid, so map those to real UUIDs before saving.
 */
export function normalizeGroupIds(
  groups: WatchlistGroup[],
  groupMap: Record<string, string>,
): { groups: WatchlistGroup[]; groupMap: Record<string, string> } {
  const remap = new Map<string, string>();
  const nextGroups = groups.map((group) => {
    const id = isUuid(group.id) ? group.id : randomUuid();
    remap.set(group.id, id);
    return { ...group, id };
  });

  const nextMap: Record<string, string> = {};
  for (const [symbol, groupId] of Object.entries(groupMap)) {
    const mapped = remap.get(groupId);
    if (mapped) nextMap[symbol] = mapped;
  }

  return { groups: nextGroups, groupMap: nextMap };
}

export function cloudToLocalState(payload: CloudWatchlistPayload): LocalWatchlistState {
  const groups = sanitizeGroups(
    payload.watchlist.groups
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((group) => ({ id: group.id, name: group.name })),
  );
  const validGroupIds = new Set(groups.map((group) => group.id));

  const items = payload.watchlist.items.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const watchlist: string[] = [];
  const groupMap: Record<string, string> = {};

  for (const item of items) {
    if (!/^[A-Z0-9.^=-]{1,12}$/.test(item.symbol) || watchlist.includes(item.symbol)) continue;
    watchlist.push(item.symbol);
    if (item.groupId && validGroupIds.has(item.groupId)) {
      groupMap[item.symbol] = item.groupId;
    }
  }

  return { watchlist, groups, groupMap };
}

export function localStateToPayload(
  local: LocalWatchlistState,
): { groups: CloudWatchlistGroup[]; items: CloudWatchlistItem[] } {
  const groups = local.groups.map((group, index) => ({
    id: group.id,
    name: group.name,
    sortOrder: index,
  }));
  const validGroupIds = new Set(groups.map((group) => group.id));

  const items = local.watchlist.map((symbol, index) => {
    const groupId = local.groupMap[symbol];
    return {
      symbol,
      groupId: groupId && validGroupIds.has(groupId) ? groupId : null,
      sortOrder: index,
    };
  });

  return { groups, items };
}
