/**
 * Append-only team audit trail. Writes are best effort: an audit failure must
 * never break the user-facing action, so callers ignore the rejected promise.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export const AUDIT_ACTIONS = {
  inviteCreated: "invite.created",
  inviteRevoked: "invite.revoked",
  inviteAccepted: "invite.accepted",
  roleChanged: "member.role_changed",
  memberRemoved: "member.removed",
  platformRoleChanged: "platform.role_changed",
  accountBanned: "platform.account_banned",
  accountUnbanned: "platform.account_unbanned",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export interface AuditEntry {
  /** null for site-wide events (platform roles) that are not bound to a workspace. */
  workspaceId: string | null;
  userId: string;
  action: AuditAction;
  metadata?: Record<string, unknown>;
}

/**
 * Insert one row via the caller's session. RLS only allows inserts where
 * `user_id = auth.uid()` and the user is a workspace member, so this cannot be
 * used to forge entries for somebody else.
 */
export async function recordAudit(
  supabase: SupabaseClient,
  entry: AuditEntry,
): Promise<void> {
  try {
    await supabase.from("audit_logs").insert({
      workspace_id: entry.workspaceId,
      user_id: entry.userId,
      action: entry.action,
      metadata: entry.metadata ?? {},
    });
  } catch {
    // Audit is observability, not a precondition.
  }
}
