/**
 * Canonical-domain redirect (307 Temporary Redirect) for legacy `*.workers.dev`
 * hosts. 307 (not 301/308) on purpose: browsers do not cache it permanently, so
 * switching the canonical domain back never leaves visitors stuck on a stale
 * redirect.
 *
 * The production site lives on `offlineinvest.com`; the workers.dev hostname is
 * kept as a pure entry point so old bookmarks / share links / invites land on
 * the canonical domain. Rules live here (not inline in middleware) so they can
 * be unit tested:
 *
 *   - only GET / HEAD (never redirect API POSTs)
 *   - only exact legacy hosts (never PR previews or the staging worker)
 *   - never redirect `/api/*` or `/_next/*`
 */

export interface LegacyRedirectInput {
  host: string | null;
  pathname: string;
  search?: string;
  method: string;
  canonicalHost: string;
  legacyHosts: readonly string[];
}

/** "a.com, b.com " → ["a.com", "b.com"]; empty input falls back. */
export function parseHostList(raw: string | undefined, fallback: readonly string[]): string[] {
  const parsed = (raw ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : fallback.map((host) => host.toLowerCase());
}

/** Returns the absolute canonical URL, or null when the request must pass through. */
export function legacyRedirectUrl(input: LegacyRedirectInput): string | null {
  const method = input.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;

  const canonical = input.canonicalHost.trim().toLowerCase();
  if (!canonical) return null;

  const host = (input.host ?? "").trim().toLowerCase().split(":")[0];
  if (!host || host === canonical) return null;
  if (!input.legacyHosts.some((legacy) => legacy.trim().toLowerCase() === host)) return null;

  const pathname = input.pathname || "/";
  if (pathname.startsWith("/api/") || pathname.startsWith("/_next/")) return null;
  if (pathname === "/api") return null;

  const search = input.search && input.search.startsWith("?") ? input.search : "";
  return `https://${canonical}${pathname}${search}`;
}
