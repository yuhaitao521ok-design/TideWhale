import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import { isWorkspaceRole, type WorkspaceRole } from "@/lib/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/me/workspaces — every workspace the caller belongs to.
 *
 * RLS already limits `workspaces` to memberships; we only add role + member
 * count so the UI can tell a personal workspace from a shared team one.
 */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }
    const userId = userData.user.id;

    const { data: mine, error: mineError } = await supabase
      .from("workspace_members")
      .select("workspace_id,role")
      .eq("user_id", userId);

    if (mineError) {
      return commit(
        NextResponse.json({ error: "团队读取失败", code: "team_read_failed" }, { status: 500 }),
      );
    }

    const ids = Array.from(
      new Set(
        (mine ?? [])
          .map((row) => asObject(row).workspace_id)
          .filter((value): value is string => typeof value === "string"),
      ),
    );

    if (ids.length === 0) {
      return commit(NextResponse.json({ workspaces: [] }));
    }

    const [{ data: workspaceRows }, { data: memberRows }] = await Promise.all([
      supabase.from("workspaces").select("id,name,owner_id,created_at").in("id", ids),
      supabase.from("workspace_members").select("workspace_id,user_id,role").in("workspace_id", ids),
    ]);

    const roleByWorkspace = new Map<string, WorkspaceRole>();
    for (const row of mine ?? []) {
      const source = asObject(row);
      const workspaceId = typeof source.workspace_id === "string" ? source.workspace_id : "";
      if (workspaceId && isWorkspaceRole(source.role)) roleByWorkspace.set(workspaceId, source.role);
    }

    const memberCount = new Map<string, number>();
    for (const row of memberRows ?? []) {
      const workspaceId = asObject(row).workspace_id;
      if (typeof workspaceId !== "string") continue;
      memberCount.set(workspaceId, (memberCount.get(workspaceId) ?? 0) + 1);
    }

    const workspaces = (workspaceRows ?? [])
      .map((row) => {
        const source = asObject(row);
        const id = typeof source.id === "string" ? source.id : "";
        const count = memberCount.get(id) ?? 1;
        const isOwner = source.owner_id === userId;
        return {
          id,
          name: typeof source.name === "string" ? source.name : "",
          role: roleByWorkspace.get(id) ?? "member",
          isOwner,
          memberCount: count,
          personal: isOwner && count <= 1,
          createdAt: typeof source.created_at === "string" ? source.created_at : null,
        };
      })
      .filter((workspace) => workspace.id !== "")
      .sort((a, b) => {
        if (a.personal !== b.personal) return a.personal ? -1 : 1;
        if (a.memberCount !== b.memberCount) return b.memberCount - a.memberCount;
        return a.name.localeCompare(b.name);
      });

    return commit(NextResponse.json({ workspaces }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
