import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import { isUuid } from "@/lib/watchlist-cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MISSING_RPC = /does not exist|PGRST202|42883/i;

/** GET /api/me/watchlist[?listId=<uuid>] — default list or one specific list. */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json(
      { error: "认证未启用", code: "auth_disabled" },
      { status: 404 },
    );
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError || !userData.user) {
      return commit(
        NextResponse.json(
          { error: "请先登录", code: "unauthorized" },
          { status: 401 },
        ),
      );
    }

    const listId = request.nextUrl.searchParams.get("listId");
    if (listId !== null) {
      if (!isUuid(listId)) {
        return commit(
          NextResponse.json(
            { error: "自选列表请求不合法", code: "invalid_watchlist" },
            { status: 400 },
          ),
        );
      }

      const { data, error } = await supabase.rpc("watchlist_payload", {
        p_list_id: listId,
      });
      if (error) {
        return commit(
          NextResponse.json(
            { error: "自选股读取失败", code: "watchlist_read_failed" },
            { status: 500 },
          ),
        );
      }
      if (!data) {
        return commit(
          NextResponse.json(
            { error: "自选列表不存在", code: "watchlist_not_found" },
            { status: 404 },
          ),
        );
      }

      return commit(NextResponse.json({ watchlist: data }));
    }

    const workspaceId = request.nextUrl.searchParams.get("workspaceId") ?? "";
    if (workspaceId && !isUuid(workspaceId)) {
      return commit(
        NextResponse.json(
          { error: "工作区不合法", code: "invalid_workspace" },
          { status: 400 },
        ),
      );
    }

    const { data, error } = workspaceId
      ? await supabase.rpc("get_workspace_watchlist", { p_ws: workspaceId })
      : await supabase.rpc("get_my_watchlist");
    if (error) {
      return commit(
        NextResponse.json(
          { error: "自选股读取失败", code: "watchlist_read_failed" },
          { status: 500 },
        ),
      );
    }

    // Personal: `{ workspaceId, watchlist }`; team without a list: `watchlist: null`.
    return commit(NextResponse.json({ watchlist: data ?? null }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** PUT /api/me/watchlist — atomically replace groups + items with a version check. */
export async function PUT(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json(
      { error: "认证未启用", code: "auth_disabled" },
      { status: 404 },
    );
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "跨站请求被拒绝", code: "invalid_origin" },
      { status: 403 },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const body = asObject(payload);
  const listId = typeof body.listId === "string" ? body.listId : null;
  const expectedVersion =
    typeof body.expectedVersion === "number" && Number.isInteger(body.expectedVersion)
      ? body.expectedVersion
      : null;
  const groups = Array.isArray(body.groups) ? body.groups : null;
  const items = Array.isArray(body.items) ? body.items : null;

  if (!listId || !isUuid(listId) || expectedVersion === null || !groups || !items) {
    return NextResponse.json(
      { error: "自选股参数不完整", code: "invalid_input" },
      { status: 400 },
    );
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError || !userData.user) {
      return commit(
        NextResponse.json(
          { error: "请先登录", code: "unauthorized" },
          { status: 401 },
        ),
      );
    }

    const { data, error } = await supabase.rpc("replace_my_watchlist", {
      p_list_id: listId,
      p_expected_version: expectedVersion,
      p_groups: groups,
      p_items: items,
    });

    if (error) {
      const message = error.message ?? "";
      if (message.includes("version_conflict")) {
        const { data: latest } = await supabase.rpc("watchlist_payload", {
          p_list_id: listId,
        });
        return commit(
          NextResponse.json(
            {
              error: "自选股已在其他设备更新，请重试",
              code: "version_conflict",
              watchlist: latest ?? null,
            },
            { status: 409 },
          ),
        );
      }

      if (
        message.includes("invalid_") ||
        message.includes("too_many_") ||
        message.includes("watchlist_not_found")
      ) {
        return commit(
          NextResponse.json(
            { error: "自选股数据不合法", code: "invalid_watchlist" },
            { status: 400 },
          ),
        );
      }

      return commit(
        NextResponse.json(
          { error: "自选股保存失败", code: "watchlist_write_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ watchlist: data ?? null }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
