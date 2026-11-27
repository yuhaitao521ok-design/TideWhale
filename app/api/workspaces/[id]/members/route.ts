import { NextResponse, type NextRequest } from "next/server";

import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import { canManageWorkspace, isUuid, isWorkspaceRole, mapMemberError } from "@/lib/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireManager(
  request: NextRequest,
  workspaceId: string,
): Promise<
  | { ok: true; supabase: ReturnType<typeof createRouteSupabase>["supabase"]; commit: ReturnType<typeof createRouteSupabase>["commit"]; userId: string }
  | { ok: false; response: NextResponse }
> {
  const { supabase, commit } = createRouteSupabase(request);
  const { data: userData, error } = await supabase.auth.getUser();
  if (error || !userData.user) {
    return {
      ok: false,
      response: commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      ),
    };
  }

  const { data: row } = await supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userData.user.id)
    .maybeSingle();

  const role = asObject(row ?? {}).role;
  if (!isWorkspaceRole(role) || !canManageWorkspace(role)) {
    return {
      ok: false,
      response: commit(
        NextResponse.json({ error: "需要管理员权限", code: "forbidden" }, { status: 403 }),
      ),
    };
  }

  return { ok: true, supabase, commit, userId: userData.user.id };
}

/** PATCH /api/workspaces/:id/members — change a member role. */
export async function PATCH(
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

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const userId = body.userId;
  const role = body.role;
  if (!isUuid(userId) || !isWorkspaceRole(role)) {
    return NextResponse.json({ error: "成员或角色不合法", code: "invalid_member" }, { status: 400 });
  }

  try {
    const guard = await requireManager(request, id);
    if (!guard.ok) return guard.response;
    const { supabase, commit, userId: actorId } = guard;

    const { data, error } = await supabase
      .from("workspace_members")
      .update({ role })
      .eq("workspace_id", id)
      .eq("user_id", userId)
      .select("user_id,role");

    if (error) {
      const mapped = mapMemberError(error.message);
      return commit(
        NextResponse.json({ error: mapped.error, code: mapped.code }, { status: mapped.status }),
      );
    }
    if (!data || data.length === 0) {
      return commit(
        NextResponse.json({ error: "成员不存在", code: "member_not_found" }, { status: 404 }),
      );
    }

    await recordAudit(supabase, {
      workspaceId: id,
      userId: actorId,
      action: AUDIT_ACTIONS.roleChanged,
      metadata: { userId, role },
    });

    return commit(NextResponse.json({ ok: true, member: { userId, role } }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** DELETE /api/workspaces/:id/members?userId=<uuid> — remove a member. */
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
  const userId = request.nextUrl.searchParams.get("userId") ?? "";
  if (!isUuid(id) || !isUuid(userId)) {
    return NextResponse.json({ error: "成员不合法", code: "invalid_member" }, { status: 400 });
  }

  try {
    const guard = await requireManager(request, id);
    if (!guard.ok) return guard.response;
    const { supabase, commit, userId: actorId } = guard;

    const { data, error } = await supabase
      .from("workspace_members")
      .delete()
      .eq("workspace_id", id)
      .eq("user_id", userId)
      .select("user_id,role");

    if (error) {
      const mapped = mapMemberError(error.message);
      return commit(
        NextResponse.json({ error: mapped.error, code: mapped.code }, { status: mapped.status }),
      );
    }
    if (!data || data.length === 0) {
      return commit(
        NextResponse.json({ error: "成员不存在", code: "member_not_found" }, { status: 404 }),
      );
    }

    await recordAudit(supabase, {
      workspaceId: id,
      userId: actorId,
      action: AUDIT_ACTIONS.memberRemoved,
      metadata: { userId },
    });

    return commit(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
