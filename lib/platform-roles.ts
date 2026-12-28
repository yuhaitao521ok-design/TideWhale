/**
 * Platform-level roles (site-wide), separate from workspace roles.
 *
 *   super_admin : console access + can grant/revoke roles (delegation)
 *   admin       : read-only console
 *   vip1..vip3  : no console access (reserved for future gating)
 *
 * Pure helpers so the gating rules can be unit tested without Supabase.
 */

export const PLATFORM_ROLES = ["super_admin", "admin", "vip1", "vip2", "vip3"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/** What we resolve for a signed-in account that has no platform row. */
export type EffectiveRole = PlatformRole | "user";

export const VIP_ROLES = ["vip1", "vip2", "vip3"] as const;
export type VipRole = (typeof VIP_ROLES)[number];

/** Roles a super admin may assign (never another super admin via the UI). */
export const ASSIGNABLE_ROLES = ["admin", "vip1", "vip2", "vip3"] as const;

/** Default super admin; override with `SUPER_ADMIN_EMAILS="a@x,b@y"`. */
export const DEFAULT_SUPER_ADMIN_EMAILS = ["yuhaitao521ok@gmail.com"] as const;

export function parseSuperAdminEmails(
  raw: string | undefined,
  fallback: readonly string[] = DEFAULT_SUPER_ADMIN_EMAILS,
): string[] {
  const parsed = (raw ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.includes("@"));

  return parsed.length > 0 ? parsed : fallback.map((email) => email.toLowerCase());
}

export function isSuperAdminEmail(
  email: string | null | undefined,
  allowlist: readonly string[],
): boolean {
  if (!email) return false;
  const target = email.trim().toLowerCase();
  return allowlist.some((allowed) => allowed.trim().toLowerCase() === target);
}

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === "string" && (PLATFORM_ROLES as readonly string[]).includes(value);
}

export function isVipRole(value: unknown): value is VipRole {
  return typeof value === "string" && (VIP_ROLES as readonly string[]).includes(value);
}

export function isAssignableRole(value: unknown): value is (typeof ASSIGNABLE_ROLES)[number] {
  return typeof value === "string" && (ASSIGNABLE_ROLES as readonly string[]).includes(value);
}

/** super_admin + admin can open the console; VIPs and normal users cannot. */
export function canAccessConsole(role: EffectiveRole | null | undefined): boolean {
  return role === "super_admin" || role === "admin";
}

/**
 * Resolves the role to *show* for one account: the env allowlist always wins
 * over the database, so the owner's row can never render as「普通用户」just
 * because a DB read failed (or the bootstrap row is missing).
 *
 * `dbRole` is what `platform_members` said (null = no row / unreadable).
 */
export function effectiveRole(
  email: string | null | undefined,
  dbRole: PlatformRole | null | undefined,
  allowlist: readonly string[],
): EffectiveRole {
  if (isSuperAdminEmail(email, allowlist)) return "super_admin";
  return isPlatformRole(dbRole) ? dbRole : "user";
}

/** Only the super admin may change roles. */
export function canManagePlatform(role: EffectiveRole | null | undefined): boolean {
  return role === "super_admin";
}

/* -------------------------------- VIP 等级 --------------------------------- */

/**
 * 导航里是否显示「AI 选股」入口（顶部导航与移动端底部标签栏共用）。
 * 目前先隐藏：只影响入口，`/ai-picks` 页面、接口与权限判断都保留；改回 true 即恢复。
 */
export const AI_PICKS_NAV_VISIBLE: boolean = false;

/** 「AI 选股」这类会员功能的最低门槛 */
export const AI_PICKS_MIN_VIP = 1;

/** VIP 等级数字（普通用户 / 非 VIP 角色一律 0） */
export function vipRank(role: EffectiveRole | null | undefined): number {
  switch (role) {
    case "vip1":
      return 1;
    case "vip2":
      return 2;
    case "vip3":
      return 3;
    default:
      return 0;
  }
}

/**
 * 是否可以使用「AI 选股」：VIP 1 及以上。
 *
 * 管理员（admin / super_admin）走控制台权限，一并放行 —— 运营需要能看见会员看到的内容。
 * 纯函数，页面、API、导航角标三处共用同一口径，避免「页面能进、接口 403」这类撕裂。
 */
export function canUseAiPicks(role: EffectiveRole | null | undefined): boolean {
  if (canAccessConsole(role)) return true;
  return vipRank(role) >= AI_PICKS_MIN_VIP;
}

/** Console label key for a role (callers pass it through `t`). */
export function roleLabelKey(role: EffectiveRole): string {
  switch (role) {
    case "super_admin":
      return "超级管理员";
    case "admin":
      return "管理员";
    case "vip1":
      return "VIP 1";
    case "vip2":
      return "VIP 2";
    case "vip3":
      return "VIP 3";
    default:
      return "普通用户";
  }
}
