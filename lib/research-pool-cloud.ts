/**
 * Phase 1c: research pool cloud sync helpers.
 *
 * The research page keeps only an ordered symbol list in localStorage
 * (`data-insider:research:universe:v1`). Signed-in users additionally store that
 * list in the default `research_pools` row, so the browser and the API route
 * share the exact same sanitizer here.
 */

/** Must match the `jsonb_array_length(...) > 100` guard in the SQL RPC. */
export const MAX_RESEARCH_SYMBOLS = 100;

/** Must match the `octet_length(...) > 8192` guard in the SQL RPC. */
export const MAX_RESEARCH_POOL_BYTES = 8 * 1024;

/** Same symbol format as `watchlist_items` / `research_pool_items`. */
const SYMBOL_RE = /^[A-Z0-9.^=-]{1,12}$/;

/** Cloud shape returned by `get_my_research_pool()` / `replace_my_research_pool()`. */
export interface CloudResearchPool {
  id: string;
  name: string;
  version: number;
  symbols: string[];
}

/** Uppercases, drops invalid/duplicate symbols and caps the list length. */
export function sanitizeResearchSymbols(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];

  const next: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const symbol = item.trim().toUpperCase();
    if (!SYMBOL_RE.test(symbol) || next.includes(symbol)) continue;
    next.push(symbol);
    if (next.length >= MAX_RESEARCH_SYMBOLS) break;
  }

  return next;
}

/** RPC payload -> typed pool; null means the response is unusable. */
export function parseResearchPool(raw: unknown): CloudResearchPool | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;

  const version =
    typeof source.version === "number" && Number.isFinite(source.version)
      ? Math.max(0, Math.trunc(source.version))
      : 0;
  const name =
    typeof source.name === "string" && source.name.trim()
      ? source.name.trim().slice(0, 40)
      : "My Research";

  return {
    id: typeof source.id === "string" ? source.id : "",
    name,
    version,
    symbols: sanitizeResearchSymbols(source.symbols),
  };
}

/** Order matters (it is the display order), so this is a strict comparison. */
export function sameResearchSymbols(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((symbol, index) => symbol === b[index]);
}

/**
 * First-login choice: the cloud pool wins when it already has symbols, so a
 * deletion on another device is respected. When the cloud is still empty, an
 * existing per-account cache (even an empty one) is authoritative; only a device
 * that never saw this account imports the anonymous local list.
 */
export function pickResearchSymbols(
  cloud: readonly string[],
  cached: readonly string[] | null,
  local: readonly string[],
): string[] {
  if (cloud.length > 0) return [...cloud];
  if (cached) return [...cached];
  return [...local];
}

/** Per-account cache key: `data-insider:user:<id>:research-pool:v1`. */
export function researchPoolCacheKey(userId: string): string {
  return `data-insider:user:${userId}:research-pool:v1`;
}

/** Returns null when this browser never cached a pool for the account. */
export function parseResearchPoolCache(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return sanitizeResearchSymbols(parsed);
  } catch {
    return null;
  }
}

export function serializeResearchPoolCache(symbols: readonly string[]): string {
  return JSON.stringify(sanitizeResearchSymbols([...symbols]));
}
