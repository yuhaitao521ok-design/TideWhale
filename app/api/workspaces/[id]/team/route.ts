import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import {
  canManageWorkspace,
  inviteStatus,
  isUuid,
  isWorkspaceRole,
  maskEmail,
  type WorkspaceRole,
} from "@/lib/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_AUDIT_ROWS = 50;

/**
 * GET /api/workspaces/:id/team — one request for the team panel:
 * workspace meta, my role, members, pending invites and (admins only) the
 * recent audit trail. RLS decides what is visible; we only shape the payload.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "工作区不合法", code: "invalid_workspace" }, { status: 400 });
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

    const { data: meRow } = await supabase
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (!meRow) {
      // Not a member (or the workspace does not exist): never leak existence.
      return commit(
        NextResponse.json({ error: "工作区不存在", code: "workspace_not_found" }, { status: 404 }),
      );
    }

    const meSource = asObject(meRow);
    const myRole: WorkspaceRole = isWorkspaceRole(meSource.role) ? meSource.role : "member";
    const canManage = canManageWorkspace(myRole);

    const [{ data: workspaceRow }, { data: memberRows }] = await Promise.all([
      supabase.from("workspaces").select("id,name,owner_id,created_at").eq("id", id).maybeSingle(),
      supabase
        .from("workspace_members")
        .select("user_id,role,joined_at")
        .eq("workspace_id", id)
        .order("joined_at", { ascending: true }),
    ]);

    if (!workspaceRow) {
      return commit(
        NextResponse.json({ error: "工作区不存在", code: "workspace_not_found" }, { status: 404 }),
      );
    }
    const workspace = asObject(workspaceRow);
    const ownerId = typeof workspace.owner_id === "string" ? workspace.owner_id : "";

    const memberIds = (memberRows ?? [])
      .map((row) => asObject(row).user_id)
      .filter((value): value is string => typeof value === "string");

    const { data: profileRows } = memberIds.length
      ? await supabase.from("profiles").select("id,email,display_name").in("id", memberIds)
      : { data: [] as unknown[] };

    const profileById = new Map<string, { email: string; displayName: string }>();
    for (const row of profileRows ?? []) {
      const source = asObject(row);
      const profileId = typeof source.id === "string" ? source.id : "";
      if (!profileId) continue;
      profileById.set(profileId, {
        email: typeof source.email === "string" ? source.email : "",
        displayName: typeof source.display_name === "string" ? source.display_name : "",
      });
    }

    const members = (memberRows ?? [])
      .map((row) => {
        const source = asObject(row);
        const memberId = typeof source.user_id === "string" ? source.user_id : "";
        const profile = profileById.get(memberId);
        const email = profile?.email ?? "";
        return {
          userId: memberId,
          role: isWorkspaceRole(source.role) ? source.role : "member",
          joinedAt: typeof source.joined_at === "string" ? source.joined_at : null,
          displayName: profile?.displayName || (email ? email.split("@")[0] : ""),
          // Admins need the real address to identify people; everyone else gets a mask.
          email: canManage ? email : maskEmail(email),
          isOwner: memberId === ownerId,
          isSelf: memberId === userId,
        };
      })
      .filter((member) => member.userId !== "");

    let invites: {
      id: string;
      email: string;
      role: WorkspaceRole;
      status: string;
      expiresAt: string | null;
      createdAt: string | null;
    }[] = [];
    let audit: {
      id: string;
      action: string;
      actor: string;
      metadata: Record<string, unknown>;
      createdAt: string | null;
    }[] = [];

    if (canManage) {
      const { data: inviteRows } = await supabase
        .from("workspace_invites")
        .select("id,email,role,expires_at,accepted_at,created_at")
        .eq("workspace_id", id)
        .order("created_at", { ascending: false })
        .limit(20);

      invites = (inviteRows ?? []).map((row) => {
        const source = asObject(row);
        const expiresAt = typeof source.expires_at === "string" ? source.expires_at : null;
        const acceptedAt = typeof source.accepted_at === "string" ? source.accepted_at : null;
        return {
          id: typeof source.id === "string" ? source.id : "",
          email: typeof source.email === "string" ? source.email : "",
          role: isWorkspaceRole(source.role) ? source.role : "member",
          status: inviteStatus({ acceptedAt, expiresAt }),
          expiresAt,
          createdAt: typeof source.created_at === "string" ? source.created_at : null,
        };
      });

      const { data: auditRows } = await supabase
        .from("audit_logs")
        .select("id,user_id,action,metadata,created_at")
        .eq("workspace_id", id)
        .order("created_at", { ascending: false })
        .limit(MAX_AUDIT_ROWS);

      const actorIds = Array.from(
        new Set(
          (auditRows ?? [])
            .map((row) => asObject(row).user_id)
            .filter((value): value is string => typeof value === "string"),
        ),
      ).filter((actorId) => !profileById.has(actorId));

      if (actorIds.length) {
        const { data: actorRows } = await supabase
          .from("profiles")
          .select("id,email,display_name")
          .in("id", actorIds);
        for (const row of actorRows ?? []) {
          const source = asObject(row);
          const profileId = typeof source.id === "string" ? source.id : "";
          if (!profileId) continue;
          profileById.set(profileId, {
            email: typeof source.email === "string" ? source.email : "",
            displayName: typeof source.display_name === "string" ? source.display_name : "",
          });
        }
      }

      audit = (auditRows ?? []).map((row) => {
        const source = asObject(row);
        const actorId = typeof source.user_id === "string" ? source.user_id : "";
        const profile = profileById.get(actorId);
        return {
          id: String(source.id ?? ""),
          action: typeof source.action === "string" ? source.action : "",
          actor: profile?.displayName || profile?.email || "",
          metadata: asObject(source.metadata),
          createdAt: typeof source.created_at === "string" ? source.created_at : null,
        };
      });
    }

    return commit(
      NextResponse.json({
        workspace: {
          id,
          name: typeof workspace.name === "string" ? workspace.name : "",
          ownerId,
          isOwner: ownerId === userId,
        },
        role: myRole,
        canManage,
        members,
        invites,
        audit,
      }),
    );
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
