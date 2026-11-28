import { NextResponse, type NextRequest } from "next/server";

import { MAX_SNAPSHOTS } from "@/lib/backtest-snapshot";
import { isUuid } from "@/lib/backtest-cloud";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MISSING_RPC = /does not exist|PGRST202|42883/i;
/** Snapshots carry ~400 equity points each; 6 of them are ~50KB. */
const MAX_SNAPSHOTS_BYTES = 512 * 1024;
const SYMBOL_RE = /^[A-Z0-9.^=-]{1,12}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Optional workspace selector: `null` = personal workspace, `"invalid"` = reject. */
function parseWorkspaceId(value: unknown): string | null | "invalid" {
  if (value === undefined || value === null || value === "") return null;
  return typeof value === "string" && UUID_RE.test(value) ? value : "invalid";
}

function toIso(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function readSnapshot(raw: unknown): Record<string, unknown> | null {
  const row = asObject(raw);
  const id = typeof row.id === "string" && isUuid(row.id) ? row.id : null;
  const label = typeof row.label === "string" ? row.label.trim().slice(0, 60) : "";
  const createdAt = toIso(row.createdAt);
  const result = row.result;

  if (!id || !label || !createdAt) return null;
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;

  const value = result as Record<string, unknown>;
  if (typeof value.symbol !== "string" || !SYMBOL_RE.test(value.symbol)) return null;
  if (typeof value.range !== "string" || typeof value.interval !== "string") return null;
  if (!value.params || typeof value.params !== "object") return null;
  if (!value.stats || typeof value.stats !== "object") return null;
  if (!Array.isArray(value.equity) || value.equity.length < 2) return null;

  return { id, label, result, createdAt };
}

/** GET /api/me/backtest-snapshots[?workspaceId=<uuid>] — comparison snapshots. */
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
      ? await supabase.rpc("get_workspace_backtest_snapshots", { p_ws: workspaceId })
      : await supabase.rpc("get_my_backtest_snapshots");
    if (error) {
      if (MISSING_RPC.test(error.message ?? "")) {
        return commit(
          NextResponse.json(
            { error: "快照同步尚未就绪", code: "snapshots_unavailable" },
            { status: 501 },
          ),
        );
      }
      return commit(
        NextResponse.json(
          { error: "快照读取失败", code: "snapshots_read_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ snapshots: Array.isArray(data) ? data : [] }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** PUT /api/me/backtest-snapshots — atomically replace the snapshot set. */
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

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  if (!Array.isArray(body.snapshots)) {
    return NextResponse.json(
      { error: "快照参数不完整", code: "invalid_snapshots" },
      { status: 400 },
    );
  }
  if (body.snapshots.length > MAX_SNAPSHOTS) {
    return NextResponse.json(
      { error: `快照数量不能超过 ${MAX_SNAPSHOTS} 组`, code: "too_many_snapshots" },
      { status: 400 },
    );
  }

  const snapshots: Record<string, unknown>[] = [];
  for (const item of body.snapshots) {
    const parsed = readSnapshot(item);
    if (!parsed) {
      return NextResponse.json(
        { error: "快照数据不合法", code: "invalid_snapshots" },
        { status: 400 },
      );
    }
    snapshots.push(parsed);
  }

  if (JSON.stringify(snapshots).length > MAX_SNAPSHOTS_BYTES) {
    return NextResponse.json(
      { error: "快照数据过大", code: "snapshots_too_large" },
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
      ? await supabase.rpc("replace_workspace_backtest_snapshots", {
          p_ws: workspaceId,
          p_snapshots: snapshots,
        })
      : await supabase.rpc("replace_my_backtest_snapshots", {
          p_snapshots: snapshots,
        });

    if (error) {
      const message = error.message ?? "";

      if (MISSING_RPC.test(message)) {
        return commit(
          NextResponse.json(
            { error: "快照同步尚未就绪", code: "snapshots_unavailable" },
            { status: 501 },
          ),
        );
      }

      if (
        message.includes("invalid_snapshots") ||
        message.includes("too_many_snapshots") ||
        message.includes("snapshots_too_large") ||
        message.includes("invalid input syntax")
      ) {
        return commit(
          NextResponse.json(
            { error: "快照数据不合法", code: "invalid_snapshots" },
            { status: 400 },
          ),
        );
      }

      if (message.includes("forbidden")) {
        return commit(
          NextResponse.json(
            { error: "只读成员不能保存回测快照", code: "forbidden" },
            { status: 403 },
          ),
        );
      }

      if (message.includes("workspace_not_found")) {
        return commit(
          NextResponse.json(
            { error: "工作区不存在", code: "workspace_not_found" },
            { status: 404 },
          ),
        );
      }

      return commit(
        NextResponse.json(
          { error: "快照保存失败", code: "snapshots_write_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ snapshots: Array.isArray(data) ? data : [] }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
