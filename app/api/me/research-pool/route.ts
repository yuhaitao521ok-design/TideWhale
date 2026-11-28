import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import {
  MAX_RESEARCH_POOL_BYTES,
  parseResearchPool,
  sanitizeResearchSymbols,
  type CloudResearchPool,
} from "@/lib/research-pool-cloud";
import { isUuid } from "@/lib/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MISSING_RPC = /does not exist|PGRST202|42883/i;

/** Optional workspace selector: `null` = personal workspace, `"invalid"` = reject. */
function parseWorkspaceId(value: unknown): string | null | "invalid" {
  if (value === undefined || value === null || value === "") return null;
  return typeof value === "string" && isUuid(value) ? value : "invalid";
}

function toPayload(raw: unknown): CloudResearchPool {
  return parseResearchPool(raw) ?? { id: "", name: "My Research", version: 0, symbols: [] };
}

/** GET /api/me/research-pool[?workspaceId=<uuid>] — default pool. */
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
      ? await supabase.rpc("get_workspace_research_pool", { p_ws: workspaceId })
      : await supabase.rpc("get_my_research_pool");
    if (error) {
      // Code can ship before the migration is applied; keep the UI quiet in that case.
      if (MISSING_RPC.test(error.message ?? "")) {
        return commit(
          NextResponse.json(
            { error: "研究池同步尚未就绪", code: "research_pool_unavailable" },
            { status: 501 },
          ),
        );
      }
      return commit(
        NextResponse.json(
          { error: "研究池读取失败", code: "research_pool_read_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ pool: toPayload(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** PUT /api/me/research-pool — replace the pool symbols with a version check. */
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

  if (!Array.isArray(body.symbols)) {
    return NextResponse.json(
      { error: "研究池标的格式不合法", code: "invalid_research_pool" },
      { status: 400 },
    );
  }

  const expectedVersion =
    typeof body.expectedVersion === "number" && Number.isInteger(body.expectedVersion)
      ? body.expectedVersion
      : null;

  const symbols = sanitizeResearchSymbols(body.symbols);
  if (JSON.stringify(symbols).length > MAX_RESEARCH_POOL_BYTES) {
    return NextResponse.json(
      { error: "研究池数据过大", code: "research_pool_too_large" },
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
      ? await supabase.rpc("replace_workspace_research_pool", {
          p_ws: workspaceId,
          p_symbols: symbols,
          p_expected_version: expectedVersion,
        })
      : await supabase.rpc("replace_my_research_pool", {
          p_symbols: symbols,
          p_expected_version: expectedVersion,
        });

    if (error) {
      const message = error.message ?? "";

      if (MISSING_RPC.test(message)) {
        return commit(
          NextResponse.json(
            { error: "研究池同步尚未就绪", code: "research_pool_unavailable" },
            { status: 501 },
          ),
        );
      }

      if (message.includes("version_conflict")) {
        const { data: latest } = workspaceId
          ? await supabase.rpc("get_workspace_research_pool", { p_ws: workspaceId })
          : await supabase.rpc("get_my_research_pool");
        return commit(
          NextResponse.json(
            {
              error: "研究池已在其他设备更新，请重试",
              code: "version_conflict",
              pool: toPayload(latest),
            },
            { status: 409 },
          ),
        );
      }

      if (
        message.includes("invalid_pool") ||
        message.includes("invalid_symbol") ||
        message.includes("too_many_symbols") ||
        message.includes("pool_too_large")
      ) {
        return commit(
          NextResponse.json(
            { error: "研究池数据不合法", code: "invalid_research_pool" },
            { status: 400 },
          ),
        );
      }

      if (message.includes("forbidden")) {
        return commit(
          NextResponse.json(
            { error: "只读成员不能修改研究池", code: "forbidden" },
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
          { error: "研究池保存失败", code: "research_pool_write_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ pool: toPayload(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
