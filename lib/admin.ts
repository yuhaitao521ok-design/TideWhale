/**
 * Admin allowlist.
 *
 * Deliberately a plain email list (not a DB role): the owner account is enough
 * for an ops dashboard, and keeping it in code/env avoids a migration + RLS
 * surface. Override with `ADMIN_EMAILS="a@x.com,b@y.com"` (Worker secret/var).
 */

export const DEFAULT_ADMIN_EMAILS = ["yuhaitao521ok@gmail.com"] as const;

/** Comma separated, trimmed, lowercased; falls back when empty/invalid. */
export function parseAdminEmails(
  raw: string | undefined,
  fallback: readonly string[] = DEFAULT_ADMIN_EMAILS,
): string[] {
  const parsed = (raw ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.includes("@"));

  return parsed.length > 0 ? parsed : fallback.map((email) => email.toLowerCase());
}

export function isAdminEmail(
  email: string | null | undefined,
  allowlist: readonly string[],
): boolean {
  if (!email) return false;
  const target = email.trim().toLowerCase();
  return allowlist.some((allowed) => allowed.trim().toLowerCase() === target);
}
