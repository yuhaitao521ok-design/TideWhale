/**
 * Admin console user directory + moderation (service role).
 *
 * - fuzzy search over email / display name (PostgREST `ilike`)
 * - platform role changes with protection rules
 * - ban/unban through the Supabase Auth admin API, so *refresh tokens stop
 *   working*; `account_bans` keeps the reason for the UI and audit trail.
 */

import { adminRest, hasAdminConfig } from "@/lib/db/admin";
import {
  effectiveRole,
  isPlatformRole,
  isSuperAdminEmail,
  parseSuperAdminEmails,
  type EffectiveRole,
  type PlatformRole,
} from "@/lib/platform-roles";
import { platformRoleOf, removePlatformRole, upsertPlatformRole } from "@/lib/platform-auth";

export const USERS_PAGE_SIZE = 20;
export const USERS_MAX_PAGE_SIZE = 50;
const AUTH_ADMIN_TIMEOUT_MS = 8_000;
/** ~100 years: Supabase treats this as "banned". */
const BAN_DURATION = "876000h";

export interface AdminUser {
  userId: string;
  email: string;
  displayName: string;
  createdAt: string | null;
  role: EffectiveRole;
  banned: boolean;
  banReason: string;
  bannedAt: string | null;
}

export interface AdminUsersPage {
  users: AdminUser[];
  total: number | null;
  page: number;
  pageSize: number;
}

/** Keeps the query safe for PostgREST's `or=(...)` grammar (no separators). */
export function sanitizeUserQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .slice(0, 60)
    .replace(/[(),*"\\%]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Filter fragment for email / display-name fuzzy match (empty when no query). */
export function buildUsersFilter(query: string): string {
  const clean = sanitizeUserQuery(query);
  if (!clean) return "";
  const pattern = encodeURIComponent(`*${clean}*`);
  return `&or=(email.ilike.${pattern},display_name.ilike.${pattern})`;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function rows(path: string): Promise<Record<string, unknown>[]> {
  try {
    const response = await adminRest(path);
    if (!response.ok) {
      // Never fail silently again: a missing grant on a new table used to turn
      // every role into「普通用户」with no trace in the logs.
      console.warn(`admin read failed: ${response.status} ${path.split("?")[0]}`);
      return [];
    }
    const data = (await response.json().catch(() => [])) as unknown;
    return Array.isArray(data) ? data.map(asRecord) : [];
  } catch (error) {
    console.warn(`admin read error: ${error instanceof Error ? error.message : error}`);
    return [];
  }
}

/** One page of users, newest first, optionally filtered by email/name. */
export async function listAdminUsers(input: {
  query?: string;
  page?: number;
  pageSize?: number;
}): Promise<AdminUsersPage> {
  const pageSize = Math.min(
    USERS_MAX_PAGE_SIZE,
    Math.max(1, Math.trunc(input.pageSize ?? USERS_PAGE_SIZE)),
  );
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const offset = (page - 1) * pageSize;

  if (!hasAdminConfig()) {
    return { users: [], total: null, page, pageSize };
  }

  const path = `/rest/v1/profiles?select=id,email,display_name,created_at&order=created_at.desc&limit=${pageSize}&offset=${offset}${buildUsersFilter(
    input.query ?? "",
  )}`;

  let total: number | null = null;
  let profileRows: Record<string, unknown>[] = [];

  try {
    const response = await adminRest(path, { headers: { Prefer: "count=exact" } });
    if (response.ok) {
      const range = response.headers.get("content-range") ?? "";
      const parsed = Number(range.split("/")[1] ?? "");
      total = Number.isFinite(parsed) ? parsed : null;
      const data = (await response.json().catch(() => [])) as unknown;
      profileRows = Array.isArray(data) ? data.map(asRecord) : [];
    }
  } catch {
    return { users: [], total: null, page, pageSize };
  }

  const ids = profileRows
    .map((row) => (typeof row.id === "string" ? row.id : ""))
    .filter(Boolean);
  if (ids.length === 0) return { users: [], total, page, pageSize };

  const inList = ids.map(encodeURIComponent).join(",");
  const [roleRows, banRows] = await Promise.all([
    rows(`/rest/v1/platform_members?select=user_id,role&user_id=in.(${inList})`),
    rows(`/rest/v1/account_bans?select=user_id,reason,banned_at&user_id=in.(${inList})`),
  ]);

  const roleById = new Map<string, PlatformRole>();
  for (const row of roleRows) {
    const id = typeof row.user_id === "string" ? row.user_id : "";
    if (id && isPlatformRole(row.role)) roleById.set(id, row.role);
  }

  const banById = new Map<string, { reason: string; at: string | null }>();
  for (const row of banRows) {
    const id = typeof row.user_id === "string" ? row.user_id : "";
    if (!id) continue;
    banById.set(id, {
      reason: typeof row.reason === "string" ? row.reason : "",
      at: typeof row.banned_at === "string" ? row.banned_at : null,
    });
  }

  const superAdmins = parseSuperAdminEmails(process.env.SUPER_ADMIN_EMAILS);

  const users = profileRows
    .map((row) => {
      const userId = typeof row.id === "string" ? row.id : "";
      if (!userId) return null;
      const ban = banById.get(userId);
      const email = typeof row.email === "string" ? row.email : "";
      return {
        userId,
        email,
        displayName: typeof row.display_name === "string" ? row.display_name : "",
        createdAt: typeof row.created_at === "string" ? row.created_at : null,
        // Env allowlist wins, then the DB row — same rule as resolvePlatformIdentity().
        role: effectiveRole(email, roleById.get(userId), superAdmins),
        banned: Boolean(ban),
        banReason: ban?.reason ?? "",
        bannedAt: ban?.at ?? null,
      } satisfies AdminUser;
    })
    .filter((user): user is AdminUser => user !== null);

  return { users, total, page, pageSize };
}

/** Email of one profile row (empty string when it cannot be read). */
async function profileEmail(userId: string): Promise<string> {
  const found = await rows(
    `/rest/v1/profiles?select=email&id=eq.${encodeURIComponent(userId)}&limit=1`,
  );
  const email = found[0]?.email;
  return typeof email === "string" ? email : "";
}

export type RoleChangeError =
  | "self_forbidden"
  | "super_admin_protected"
  | "role_write_failed"
  | "not_configured";

/** Grant / change / clear a platform role, with the console's safety rules. */
export async function changeUserRole(input: {
  actorId: string;
  targetId: string;
  role: "admin" | "vip1" | "vip2" | "vip3" | null;
}): Promise<{ ok: true } | { ok: false; error: RoleChangeError }> {
  if (!hasAdminConfig()) return { ok: false, error: "not_configured" };
  if (input.actorId === input.targetId) return { ok: false, error: "self_forbidden" };

  const current = await platformRoleOf(input.targetId);
  if (current === "super_admin") return { ok: false, error: "super_admin_protected" };

  // Env-listed super admins may have no `platform_members` row at all, so the
  // allowlist has to be checked explicitly before any downgrade.
  const allowlist = parseSuperAdminEmails(process.env.SUPER_ADMIN_EMAILS);
  if (isSuperAdminEmail(await profileEmail(input.targetId), allowlist)) {
    return { ok: false, error: "super_admin_protected" };
  }

  const saved = input.role
    ? await upsertPlatformRole({
        userId: input.targetId,
        role: input.role,
        grantedBy: input.actorId,
      })
    : await removePlatformRole(input.targetId);

  return saved ? { ok: true } : { ok: false, error: "role_write_failed" };
}

/** Supabase Auth admin update: `ban_duration` invalidates refresh tokens. */
async function setAuthBan(userId: string, banned: boolean): Promise<boolean> {
  const base = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!base || !secret) return false;

  try {
    const response = await fetch(
      `${base}/auth/v1/admin/users/${encodeURIComponent(userId)}`,
      {
        method: "PUT",
        headers: {
          apikey: secret,
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ban_duration: banned ? BAN_DURATION : "none" }),
        signal: AbortSignal.timeout(AUTH_ADMIN_TIMEOUT_MS),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}

/** Bans the account (Auth) and records the reason in `account_bans`. */
export async function banUser(input: {
  userId: string;
  reason: string;
  actorId: string;
}): Promise<boolean> {
  const applied = await setAuthBan(input.userId, true);
  if (!applied) return false;

  try {
    const response = await adminRest("/rest/v1/account_bans", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([
        {
          user_id: input.userId,
          reason: input.reason.slice(0, 200),
          banned_by: input.actorId,
        },
      ]),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function unbanUser(userId: string): Promise<boolean> {
  const applied = await setAuthBan(userId, false);
  if (!applied) return false;

  try {
    const response = await adminRest(
      `/rest/v1/account_bans?user_id=eq.${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );
    return response.ok;
  } catch {
    return false;
  }
}

