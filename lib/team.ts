/**
 * Workspace team helpers (roles, invites). Pure functions so they can be unit
 * tested; the API routes keep the Supabase / RLS plumbing.
 */

export const WORKSPACE_ROLES = ["owner", "admin", "member", "viewer"] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

/** `owner` is transferable only by the current owner, so it is not offered as
 * an invitation role in the UI; the API still accepts it for owner callers. */
export const INVITABLE_ROLES = ["admin", "member", "viewer"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export const DEFAULT_INVITE_DAYS = 7;
export const MAX_INVITE_DAYS = 30;
const MAX_EMAIL_LENGTH = 254;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export function isWorkspaceRole(value: unknown): value is WorkspaceRole {
  return typeof value === "string" && (WORKSPACE_ROLES as readonly string[]).includes(value);
}

export function isInvitableRole(value: unknown): value is InvitableRole {
  return typeof value === "string" && (INVITABLE_ROLES as readonly string[]).includes(value);
}

/** Invites and role/member changes require owner or admin. */
export function canManageWorkspace(role: WorkspaceRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/** Clamps to 1..30 days; invalid input falls back to 7. */
export function normalizeInviteDays(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_INVITE_DAYS;
  return Math.min(MAX_INVITE_DAYS, Math.max(1, Math.trunc(parsed)));
}

/** Trim + lowercase; returns null for anything that is not a plausible email. */
export function normalizeInviteEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > MAX_EMAIL_LENGTH) return null;
  if (!EMAIL_RE.test(email)) return null;
  return email;
}

/** `alice@example.com` → `a***@example.com` (shown to non-admins / invitees). */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const head = local.slice(0, 1);
  return `${head}${"*".repeat(Math.max(3, local.length - 1))}@${domain}`;
}

export type InviteStatus = "pending" | "accepted" | "expired";

/**
 * The `protect_workspace_owner` trigger raises human-readable messages; map
 * them onto HTTP statuses instead of leaking a 500 for a permission problem.
 */
export function mapMemberError(message: string): {
  status: number;
  error: string;
  code: string;
} {
  const text = (message ?? "").toLowerCase();
  if (text.includes("only the owner")) {
    return { status: 403, error: "只有所有者可以授予或移除所有者", code: "owner_only" };
  }
  if (text.includes("transfer workspace ownership")) {
    return { status: 409, error: "请先转让工作区所有权", code: "ownership_transfer_required" };
  }
  if (text.includes("must keep at least one owner")) {
    return { status: 409, error: "工作区至少保留一名所有者", code: "last_owner" };
  }
  return { status: 400, error: "成员更新失败", code: "member_update_failed" };
}

/**
 * `accept_workspace_invite` raises one of a few known messages; map them to HTTP
 * instead of returning 400 for everything.
 */
export function mapAcceptError(message: string): {
  status: number;
  error: string;
  code: string;
} {
  const text = (message ?? "").toLowerCase();
  if (text.includes("invite expired")) {
    return { status: 410, error: "邀请已过期", code: "invite_expired" };
  }
  if (text.includes("does not match")) {
    return { status: 403, error: "邀请邮箱与当前账号不一致", code: "email_mismatch" };
  }
  if (text.includes("invalid invite token")) {
    return { status: 404, error: "邀请无效或已被撤销", code: "invite_invalid" };
  }
  return { status: 400, error: "接受邀请失败", code: "invite_accept_failed" };
}
export function inviteStatus(
  invite: { acceptedAt: string | null; expiresAt: string | null },
  now: Date = new Date(),
): InviteStatus {
  if (invite.acceptedAt) return "accepted";
  if (!invite.expiresAt) return "pending";
  const expires = Date.parse(invite.expiresAt);
  if (!Number.isFinite(expires)) return "expired";
  return expires <= now.getTime() ? "expired" : "pending";
}
