/**
 * Server-only invite lookup shared by `GET /api/invites/:token` and the
 * `/invite/:token` page. Invitees are not members yet, so RLS hides the row and
 * we must read it with the service key. Only non-sensitive fields are returned.
 */

import { adminRest, hasAdminConfig } from "@/lib/db/admin";
import { inviteStatus, maskEmail, type InviteStatus } from "@/lib/team";
import { hashToken } from "@/lib/token";

export const MIN_INVITE_TOKEN_LENGTH = 20;

export interface InvitePreview {
  workspaceName: string;
  email: string;
  role: string;
  status: InviteStatus;
  expiresAt: string | null;
  acceptedAt: string | null;
}

export type InvitePreviewResult =
  | { ok: true; invite: InvitePreview }
  | { ok: false; code: "invalid" | "unavailable" };

export async function loadInvitePreview(token: string): Promise<InvitePreviewResult> {
  if (!token || token.length < MIN_INVITE_TOKEN_LENGTH) return { ok: false, code: "invalid" };
  if (!hasAdminConfig()) return { ok: false, code: "unavailable" };

  try {
    const hash = await hashToken(token);
    const response = await adminRest(
      `/rest/v1/workspace_invites?select=workspace_id,email,role,expires_at,accepted_at&token_hash=eq.${encodeURIComponent(
        hash,
      )}&limit=1`,
    );
    if (!response.ok) return { ok: false, code: "unavailable" };

    const rows = (await response.json().catch(() => [])) as Record<string, unknown>[];
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row) return { ok: false, code: "invalid" };

    const workspaceId = typeof row.workspace_id === "string" ? row.workspace_id : "";
    let workspaceName = "";
    const workspaceResponse = await adminRest(
      `/rest/v1/workspaces?select=name&id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
    );
    if (workspaceResponse.ok) {
      const workspaceRows = (await workspaceResponse.json().catch(() => [])) as Record<
        string,
        unknown
      >[];
      const workspace = Array.isArray(workspaceRows) ? workspaceRows[0] : undefined;
      workspaceName = typeof workspace?.name === "string" ? workspace.name : "";
    }

    const expiresAt = typeof row.expires_at === "string" ? row.expires_at : null;
    const acceptedAt = typeof row.accepted_at === "string" ? row.accepted_at : null;

    return {
      ok: true,
      invite: {
        workspaceName,
        email: maskEmail(typeof row.email === "string" ? row.email : ""),
        role: typeof row.role === "string" ? row.role : "member",
        status: inviteStatus({ acceptedAt, expiresAt }),
        expiresAt,
        acceptedAt,
      },
    };
  } catch {
    return { ok: false, code: "unavailable" };
  }
}
