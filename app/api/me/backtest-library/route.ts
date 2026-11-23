import { NextResponse, type NextRequest } from "next/server";

import { sanitizeLibrary } from "@/lib/backtest-library";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MISSING_RPC = /does not exist|PGRST202|42883/i;
/** Must stay in sync with the `octet_length(...) > 32768` guard in SQL. */
const MAX_LIBRARY_BYTES = 32 * 1024;

function toPayload(raw: unknown) {
  const source = asObject(raw);
  return {
    version: typeof source.version === "number" ? source.version : 0,
    data: sanitizeLibrary(source.data),
  };
}

/** GET /api/me/backtest-library — the signed-in user's backtest library. */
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
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    const { data, error } = await supabase.rpc("get_my_backtest_library");
    if (error) {
      if (MISSING_RPC.test(error.message ?? "")) {
        return commit(
          NextResponse.json(
            { error: "回测库同步尚未就绪", code: "library_unavailable" },
            { status: 501 },
          ),
        );
      }
      return commit(
        NextResponse.json(
          { error: "回测库读取失败", code: "library_read_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ library: toPayload(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** PATCH /api/me/backtest-library — replace the library with a version check. */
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

  const expectedVersion =
    typeof body.expectedVersion === "number" && Number.isInteger(body.expectedVersion)
      ? body.expectedVersion
      : null;

  const library = sanitizeLibrary(body.data);
  const serialized = JSON.stringify(library);
  if (serialized.length > MAX_LIBRARY_BYTES) {
    return NextResponse.json(
      { error: "回测库数据过大", code: "library_too_large" },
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

    const { data, error } = await supabase.rpc("replace_my_backtest_library", {
      p_data: library,
      p_expected_version: expectedVersion,
    });

    if (error) {
      const message = error.message ?? "";

      if (MISSING_RPC.test(message)) {
        return commit(
          NextResponse.json(
            { error: "回测库同步尚未就绪", code: "library_unavailable" },
            { status: 501 },
          ),
        );
      }

      if (message.includes("version_conflict")) {
        const { data: latest } = await supabase.rpc("get_my_backtest_library");
        return commit(
          NextResponse.json(
            {
              error: "回测库已在其他设备更新，请重试",
              code: "version_conflict",
              library: toPayload(latest),
            },
            { status: 409 },
          ),
        );
      }

      if (message.includes("invalid_library") || message.includes("library_too_large")) {
        return commit(
          NextResponse.json(
            { error: "回测库数据不合法", code: "invalid_library" },
            { status: 400 },
          ),
        );
      }

      return commit(
        NextResponse.json(
          { error: "回测库保存失败", code: "library_write_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ library: toPayload(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
