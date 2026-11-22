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
