/**
 * Read-only share links (Phase 3).
 *
 * The raw token only ever exists in the URL handed to the user; the database
 * stores `sha256(token)`. Public pages look the row up by hash through the
 * Worker (service role) and render the frozen `snapshot`, never live tables.
 *
 * Pure parts live here so they can be unit tested without a browser.
 */

export const SHARE_RESOURCE_TYPES = ["watchlist", "research_pool"] as const;
export type ShareResourceType = (typeof SHARE_RESOURCE_TYPES)[number];

export interface ShareSnapshotGroup {
  name: string;
  symbols: string[];
}

export interface ShareSnapshot {
  type: ShareResourceType;
  title: string;
  symbols: string[];
  groups: ShareSnapshotGroup[];
  createdAt: string;
}

/** Keep the JSONB small; the API rejects anything bigger. */
export const MAX_SHARE_SYMBOLS = 100;
export const MAX_SHARE_GROUPS = 12;
export const MAX_SHARE_SNAPSHOT_BYTES = 64 * 1024;
/** Default / max lifetime in days. */
export const DEFAULT_SHARE_DAYS = 30;
export const MAX_SHARE_DAYS = 365;

const SYMBOL_RE = /^[A-Z0-9.^=-]{1,12}$/;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 32 random bytes → 43-char URL-safe token. */
export function generateShareToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/** sha256(token) as lowercase hex; this is what the database stores. */
export async function hashShareToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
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
