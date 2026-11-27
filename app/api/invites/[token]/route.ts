import { NextResponse, type NextRequest } from "next/server";

import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { MIN_INVITE_TOKEN_LENGTH, loadInvitePreview } from "@/lib/invite-preview";
import { mapAcceptError } from "@/lib/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/invites/:token — peek at an invite before signing in.
 *
 * Invitees are not members yet, so RLS hides the row; `loadInvitePreview`
 * reads it with the service key and returns masked, non-sensitive fields.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  const { token } = await context.params;
  const result = await loadInvitePreview(token);
  if (!result.ok) {
    return result.code === "invalid"
      ? NextResponse.json(
          { error: "邀请无效或已被撤销", code: "invite_invalid" },
          { status: 404 },
        )
      : NextResponse.json(
          { error: "邀请服务暂不可用", code: "invite_unavailable" },
          { status: 503 },
        );
  }

  return NextResponse.json(
    { invite: result.invite },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * POST /api/invites/:token — accept the invite for the signed-in account.
 *
 * The RPC re-checks expiry and that the invite email matches `profiles.email`,
 * so a leaked link cannot be redeemed by a different account.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  const { token } = await context.params;
  if (!token || token.length < MIN_INVITE_TOKEN_LENGTH) {
    return NextResponse.json(
      { error: "邀请无效或已被撤销", code: "invite_invalid" },
      { status: 404 },
    );
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    const { data, error } = await supabase.rpc("accept_workspace_invite", {
      invite_token: token,
    });

    if (error) {
      const mapped = mapAcceptError(error.message);
      return commit(
        NextResponse.json({ error: mapped.error, code: mapped.code }, { status: mapped.status }),
      );
    }

    const workspaceId = typeof data === "string" ? data : "";
    if (!workspaceId) {
      return commit(
        NextResponse.json(
          { error: "接受邀请失败", code: "invite_accept_failed" },
          { status: 500 },
        ),
      );
    }

    await recordAudit(supabase, {
      workspaceId,
      userId: userData.user.id,
      action: AUDIT_ACTIONS.inviteAccepted,
      metadata: {},
    });

    return commit(NextResponse.json({ workspaceId }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

