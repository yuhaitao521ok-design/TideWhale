/**
 * Server-only platform identity resolution (service role).
 *
 * Env super admins always win, so a broken/missing DB row can never lock the
 * owner out. Everyone else is looked up in `platform_members` (RLS: service
 * role only).
 */

import { adminRest, hasAdminConfig } from "@/lib/db/admin";
import {
  canAccessConsole,
  canManagePlatform,
  isPlatformRole,
  isSuperAdminEmail,
  parseSuperAdminEmails,
  type EffectiveRole,
  type PlatformRole,
} from "@/lib/platform-roles";

export interface PlatformIdentity {
  userId: string;
  email: string;
  role: EffectiveRole;
  canViewConsole: boolean;
  canManage: boolean;
}

export async function resolvePlatformIdentity(user: {
  id: string;
  email?: string | null;
}): Promise<PlatformIdentity> {
  const email = (user.email ?? "").trim();
  const superAdmins = parseSuperAdminEmails(process.env.SUPER_ADMIN_EMAILS);

  if (isSuperAdminEmail(email, superAdmins)) {
    return {
      userId: user.id,
      email,
      role: "super_admin",
      canViewConsole: true,
      canManage: true,
    };
  }

  let role: EffectiveRole = "user";
  if (hasAdminConfig()) {
    try {
      const response = await adminRest(
        `/rest/v1/platform_members?select=role&user_id=eq.${encodeURIComponent(user.id)}&limit=1`,
      );
      if (response.ok) {
        const rows = (await response.json().catch(() => [])) as { role?: unknown }[];
        const value = Array.isArray(rows) ? rows[0]?.role : undefined;
        if (isPlatformRole(value)) role = value;
      }
    } catch {
      // Fall back to "user": unknown states stay read-only / no console.
    }
  }

  return {
    userId: user.id,
    email,
    role,
    canViewConsole: canAccessConsole(role),
    canManage: canManagePlatform(role),
  };
}

export interface PlatformMember {
  userId: string;
  email: string;
  displayName: string;
  role: PlatformRole;
  grantedAt: string | null;
}

/** All platform roles with their profile emails, most privileged first. */
export async function listPlatformMembers(): Promise<PlatformMember[]> {
  if (!hasAdminConfig()) return [];

  try {
    const response = await adminRest(
      "/rest/v1/platform_members?select=user_id,role,granted_at&order=granted_at.asc&limit=200",
    );
    if (!response.ok) return [];

    const rows = (await response.json().catch(() => [])) as Record<string, unknown>[];
    const ids = rows
      .map((row) => (typeof row.user_id === "string" ? row.user_id : ""))
      .filter(Boolean);
    if (ids.length === 0) return [];

    const profiles = await adminRest(
      `/rest/v1/profiles?select=id,email,display_name&id=in.(${ids
        .map(encodeURIComponent)
        .join(",")})`,
    );
    const profileRows = profiles.ok
      ? ((await profiles.json().catch(() => [])) as Record<string, unknown>[])
      : [];
    const byId = new Map(
      profileRows.map((row) => [
        typeof row.id === "string" ? row.id : "",
        {
          email: typeof row.email === "string" ? row.email : "",
          displayName: typeof row.display_name === "string" ? row.display_name : "",
        },
      ]),
    );

    const order: Record<string, number> = { super_admin: 0, admin: 1, vip1: 2, vip2: 3, vip3: 4 };

    return rows
      .map((row) => {
        const userId = typeof row.user_id === "string" ? row.user_id : "";
        const role = isPlatformRole(row.role) ? row.role : null;
        if (!userId || !role) return null;
        const profile = byId.get(userId);
        return {
          userId,
          email: profile?.email ?? "",
          displayName: profile?.displayName ?? "",
          role,
          grantedAt: typeof row.granted_at === "string" ? row.granted_at : null,
        } satisfies PlatformMember;
      })
      .filter((member): member is PlatformMember => member !== null)
      .sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9));
  } catch {
    return [];
  }
}

export async function findProfileIdByEmail(
  email: string,
): Promise<{ id: string; email: string } | null> {
  if (!hasAdminConfig()) return null;
  try {
    const response = await adminRest(
      `/rest/v1/profiles?select=id,email&email=eq.${encodeURIComponent(email)}&limit=1`,
    );
    if (!response.ok) return null;
    const rows = (await response.json().catch(() => [])) as { id?: unknown; email?: unknown }[];
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row || typeof row.id !== "string") return null;
    return { id: row.id, email: typeof row.email === "string" ? row.email : email };
  } catch {
    return null;
  }
}

/** Upserts one platform role (service role; caller must be a super admin). */
export async function upsertPlatformRole(input: {
  userId: string;
  role: PlatformRole;
  grantedBy: string;
}): Promise<boolean> {
  try {
    const response = await adminRest("/rest/v1/platform_members", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([
        {
          user_id: input.userId,
          role: input.role,
          granted_by: input.grantedBy,
          updated_at: new Date().toISOString(),
        },
      ]),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function removePlatformRole(userId: string): Promise<boolean> {
  try {
    const response = await adminRest(
      `/rest/v1/platform_members?user_id=eq.${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );
    return response.ok;
  } catch {
    return false;
  }
}

/** Role of one user id (used to protect the existing super admin row). */
export async function platformRoleOf(userId: string): Promise<PlatformRole | null> {
  if (!hasAdminConfig()) return null;
  try {
    const response = await adminRest(
      `/rest/v1/platform_members?select=role&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    );
    if (!response.ok) return null;
    const rows = (await response.json().catch(() => [])) as { role?: unknown }[];
    const value = Array.isArray(rows) ? rows[0]?.role : undefined;
    return isPlatformRole(value) ? value : null;
  } catch {
    return null;
  }
}

