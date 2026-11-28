import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import {
  isUuid,
  parseWatchlistsPayload,
  sanitizeWatchlistName,
} from "@/lib/watchlist-cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MISSING_RPC = /does not exist|PGRST202|42883/i;

/**
 * Optional workspace selector. `null` keeps the legacy personal-workspace
 * behaviour (older clients / signed-out-safe defaults); `"invalid"` is a
 * rejected value so handlers can answer 400 instead of silently falling back.
 */
function parseWorkspaceId(value: unknown): string | null | "invalid" {
  if (value === undefined || value === null || value === "") return null;
  return typeof value === "string" && isUuid(value) ? value : "invalid";
}

function toPayload(raw: unknown) {
  return parseWatchlistsPayload(raw) ?? { workspaceId: "", lists: [] };
}

type WriteFailure = { status: number; error: string; code: string };

function mapWriteError(message: string): WriteFailure | null {
  if (message.includes("invalid_watchlist_name")) {
    return { status: 400, error: "列表名称需为 1-20 个字符", code: "invalid_watchlist_name" };
  }
  if (message.includes("too_many_watchlists")) {
    return { status: 422, error: "自选列表数量已达上限", code: "too_many_watchlists" };
  }
  if (message.includes("cannot_delete_last_list")) {
    return { status: 422, error: "至少保留一个自选列表", code: "cannot_delete_last_list" };
  }
  if (message.includes("watchlist_not_found")) {
    return { status: 404, error: "自选列表不存在", code: "watchlist_not_found" };
  }
  if (message.includes("workspace_not_found")) {
    return { status: 404, error: "工作区不存在", code: "workspace_not_found" };
  }
  if (message.includes("forbidden")) {
    return { status: 403, error: "只读成员不能修改自选列表", code: "forbidden" };
  }
  if (
    message.includes("duplicate key") ||
    message.includes("watchlists_name_key") ||
    message.includes("23505")
  ) {
    return { status: 409, error: "同名自选列表已存在", code: "watchlist_name_conflict" };
  }
  return null;
}

/** GET /api/me/watchlists[?workspaceId=<uuid>] — list metadata. */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json(
      { error: "认证未启用", code: "auth_disabled" },
      { status: 404 },
    );
  }

  const workspaceId = parseWorkspaceId(request.nextUrl.searchParams.get("workspaceId"));
  if (workspaceId === "invalid") {
    return NextResponse.json(
      { error: "工作区不合法", code: "invalid_workspace" },
      { status: 400 },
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

    const { data, error } = workspaceId
      ? await supabase.rpc("get_workspace_watchlists", { p_ws: workspaceId })
      : await supabase.rpc("get_my_watchlists");
    if (error) {
      // Code can ship before the migration is applied; keep the UI quiet.
      if (MISSING_RPC.test(error.message ?? "")) {
        return commit(
          NextResponse.json(
            { error: "多自选列表尚未就绪", code: "watchlists_unavailable" },
            { status: 501 },
          ),
        );
      }
      return commit(
        NextResponse.json(
          { error: "自选列表读取失败", code: "watchlists_read_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json(toPayload(data)));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** POST /api/me/watchlists — create a list. Body: `{ name }`. */
export async function POST(request: NextRequest) {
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

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const name = sanitizeWatchlistName(body.name);
  if (!name) {
    return NextResponse.json(
      { error: "列表名称需为 1-20 个字符", code: "invalid_watchlist_name" },
      { status: 400 },
    );
  }

  const workspaceId = parseWorkspaceId(body.workspaceId);
  if (workspaceId === "invalid") {
    return NextResponse.json(
      { error: "工作区不合法", code: "invalid_workspace" },
      { status: 400 },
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

    const { data, error } = workspaceId
      ? await supabase.rpc("create_workspace_watchlist", { p_ws: workspaceId, p_name: name })
      : await supabase.rpc("create_my_watchlist", { p_name: name });

    if (error) {
      const message = error.message ?? "";
      if (MISSING_RPC.test(message)) {
        return commit(
          NextResponse.json(
            { error: "多自选列表尚未就绪", code: "watchlists_unavailable" },
            { status: 501 },
          ),
        );
      }
      const failure = mapWriteError(message);
      if (failure) {
        return commit(
          NextResponse.json({ error: failure.error, code: failure.code }, { status: failure.status }),
        );
      }
      return commit(
        NextResponse.json(
          { error: "自选列表创建失败", code: "watchlist_write_failed" },
          { status: 500 },
        ),
      );
    }

    const source = asObject(data);
    const id = typeof source.id === "string" ? source.id : "";
    return commit(NextResponse.json({ id, ...toPayload(source) }, { status: 201 }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** PATCH /api/me/watchlists — rename a list. Body: `{ id, name }`. */
export async function PATCH(request: NextRequest) {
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

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const id = typeof body.id === "string" ? body.id : "";
  if (!isUuid(id)) {
    return NextResponse.json(
      { error: "自选列表请求不合法", code: "invalid_watchlist" },
      { status: 400 },
    );
  }
  const name = sanitizeWatchlistName(body.name);
  if (!name) {
    return NextResponse.json(
      { error: "列表名称需为 1-20 个字符", code: "invalid_watchlist_name" },
      { status: 400 },
    );
  }

  const workspaceId = parseWorkspaceId(body.workspaceId);
  if (workspaceId === "invalid") {
    return NextResponse.json(
      { error: "工作区不合法", code: "invalid_workspace" },
      { status: 400 },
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

    const { data, error } = workspaceId
      ? await supabase.rpc("rename_workspace_watchlist", {
          p_ws: workspaceId,
          p_list_id: id,
          p_name: name,
        })
      : await supabase.rpc("rename_my_watchlist", {
          p_list_id: id,
          p_name: name,
        });

    if (error) {
      const message = error.message ?? "";
      if (MISSING_RPC.test(message)) {
        return commit(
          NextResponse.json(
            { error: "多自选列表尚未就绪", code: "watchlists_unavailable" },
            { status: 501 },
          ),
        );
      }
      const failure = mapWriteError(message);
      if (failure) {
        return commit(
          NextResponse.json({ error: failure.error, code: failure.code }, { status: failure.status }),
        );
      }
      return commit(
        NextResponse.json(
          { error: "自选列表改名失败", code: "watchlist_write_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json(toPayload(data)));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** DELETE /api/me/watchlists?id=<uuid> — delete a list (never the last one). */
export async function DELETE(request: NextRequest) {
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

  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!isUuid(id)) {
    return NextResponse.json(
      { error: "自选列表请求不合法", code: "invalid_watchlist" },
      { status: 400 },
    );
  }

  const workspaceId = parseWorkspaceId(request.nextUrl.searchParams.get("workspaceId"));
  if (workspaceId === "invalid") {
    return NextResponse.json(
      { error: "工作区不合法", code: "invalid_workspace" },
      { status: 400 },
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

    const { data, error } = workspaceId
      ? await supabase.rpc("delete_workspace_watchlist", { p_ws: workspaceId, p_list_id: id })
      : await supabase.rpc("delete_my_watchlist", { p_list_id: id });

    if (error) {
      const message = error.message ?? "";
      if (MISSING_RPC.test(message)) {
        return commit(
          NextResponse.json(
            { error: "多自选列表尚未就绪", code: "watchlists_unavailable" },
            { status: 501 },
          ),
        );
      }
      const failure = mapWriteError(message);
      if (failure) {
        return commit(
          NextResponse.json({ error: failure.error, code: failure.code }, { status: failure.status }),
        );
      }
      return commit(
        NextResponse.json(
          { error: "自选列表删除失败", code: "watchlist_write_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json(toPayload(data)));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
