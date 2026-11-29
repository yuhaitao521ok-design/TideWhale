import { NextResponse, type NextRequest } from "next/server";

import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import { inviteEmailContent } from "@/lib/email/invite";
import { isEmailConfigured, sendEmail } from "@/lib/email/send";
import {
  canManageWorkspace,
  isInvitableRole,
  isUuid,
  isWorkspaceRole,
  normalizeInviteDays,
  normalizeInviteEmail,
  type WorkspaceRole,
} from "@/lib/team";
import { generateToken, hashToken } from "@/lib/token";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/workspaces/:id/invites — create (or replace) a pending invite.
 *
 * The response carries the invite URL exactly once; the database only keeps
 * `sha256(token)`, mirroring share links. Re-inviting the same address rotates
 * the token, which silently kills the previous link.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "工作区不合法", code: "invalid_workspace" }, { status: 400 });
  }

  // 邀请会真的发邮件（Resend 有配额/成本），每 IP 每分钟最多 5 次
  const limited = rateLimitResponse(request, {
    scope: "workspaces:invites:post",
    rule: { limit: 5, windowMs: 60_000 },
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const email = normalizeInviteEmail(body.email);
  if (!email) {
    return NextResponse.json({ error: "邮箱不合法", code: "invalid_email" }, { status: 400 });
  }

  const role = body.role === undefined ? "member" : body.role;
  if (!isInvitableRole(role)) {
    return NextResponse.json({ error: "邀请角色不合法", code: "invalid_role" }, { status: 400 });
  }

  const days = normalizeInviteDays(body.expiresInDays);

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    const { data: meRow } = await supabase
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", id)
      .eq("user_id", userData.user.id)
      .maybeSingle();
    const meSource = asObject(meRow ?? {});
    const myRole: WorkspaceRole | null = isWorkspaceRole(meSource.role) ? meSource.role : null;
    if (!canManageWorkspace(myRole)) {
      return commit(
        NextResponse.json({ error: "需要管理员权限", code: "forbidden" }, { status: 403 }),
      );
    }

    // One pending invite per address: rotate instead of accumulating rows.
    const { error: clearError } = await supabase
      .from("workspace_invites")
      .delete()
      .eq("workspace_id", id)
      .eq("email", email)
      .is("accepted_at", null);
    if (clearError) {
      return commit(
        NextResponse.json({ error: "邀请创建失败", code: "invite_create_failed" }, { status: 500 }),
      );
    }

    const token = generateToken();
    const tokenHash = await hashToken(token);
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

    const { data: inserted, error: insertError } = await supabase
      .from("workspace_invites")
      .insert({
        workspace_id: id,
        email,
        role,
        token_hash: tokenHash,
        invited_by: userData.user.id,
        expires_at: expiresAt,
      })
      .select("id")
      .single();

    if (insertError || !inserted) {
      const conflict = insertError?.code === "23505";
      return commit(
        NextResponse.json(
          conflict
            ? { error: "该邮箱已有待接受邀请", code: "invite_exists" }
            : { error: "邀请创建失败", code: "invite_create_failed" },
          { status: conflict ? 409 : 500 },
        ),
      );
    }

    await recordAudit(supabase, {
      workspaceId: id,
      userId: userData.user.id,
      action: AUDIT_ACTIONS.inviteCreated,
      metadata: { email, role, expiresAt },
    });

    const inviteUrl = `${request.nextUrl.origin}/invite/${token}`;

    // Best effort: a missing Resend key (or a delivery error) must not block
    // the invite — the UI falls back to "copy the link".
    let emailSent = false;
    if (isEmailConfigured()) {
      const [{ data: workspaceRow }, { data: profileRow }] = await Promise.all([
        supabase.from("workspaces").select("name").eq("id", id).maybeSingle(),
        supabase
          .from("profiles")
          .select("display_name,email")
          .eq("id", userData.user.id)
          .maybeSingle(),
      ]);

      const workspace = asObject(workspaceRow ?? {});
      const profile = asObject(profileRow ?? {});
      const inviterName =
        typeof profile.display_name === "string" && profile.display_name.trim()
          ? profile.display_name.trim()
          : (userData.user.email ?? "");

      const content = inviteEmailContent({
        workspaceName: typeof workspace.name === "string" ? workspace.name : "",
        inviteUrl,
        role,
        inviterName,
        expiresAt,
      });
      const result = await sendEmail({ to: email, ...content });
      emailSent = result.sent;
    }

    return commit(
      NextResponse.json(
        {
          invite: {
            id: inserted.id,
            email,
            role,
            expiresAt,
            url: inviteUrl,
            emailSent,
          },
        },
        { status: 201 },
      ),
    );
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** DELETE /api/workspaces/:id/invites?id=<uuid> — revoke a pending invite. */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  const { id } = await context.params;
  const inviteId = request.nextUrl.searchParams.get("id") ?? "";
  if (!isUuid(id) || !isUuid(inviteId)) {
    return NextResponse.json({ error: "邀请不合法", code: "invalid_invite" }, { status: 400 });
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    const { data: deleted, error } = await supabase
      .from("workspace_invites")
      .delete()
      .eq("id", inviteId)
      .eq("workspace_id", id)
      .is("accepted_at", null)
      .select("id,email,role");

    if (error) {
      return commit(
        NextResponse.json({ error: "邀请撤销失败", code: "invite_revoke_failed" }, { status: 500 }),
      );
    }
    if (!deleted || deleted.length === 0) {
      return commit(
        NextResponse.json({ error: "邀请不存在", code: "invite_not_found" }, { status: 404 }),
      );
    }

    const removed = asObject(deleted[0]);
    await recordAudit(supabase, {
      workspaceId: id,
      userId: userData.user.id,
      action: AUDIT_ACTIONS.inviteRevoked,
      metadata: {
        email: typeof removed.email === "string" ? removed.email : "",
        role: typeof removed.role === "string" ? removed.role : "",
      },
    });

    return commit(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
