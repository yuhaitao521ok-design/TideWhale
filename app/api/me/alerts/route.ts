import { NextResponse, type NextRequest } from "next/server";

import { MAX_ALERTS } from "@/lib/alerts";
import { isUuid, type CloudAlert } from "@/lib/alerts-cloud";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MISSING_RPC = /does not exist|PGRST202|42883/i;
const SYMBOL_RE = /^[A-Z0-9.^=-]{1,12}$/;

function toIso(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** Validate one alert coming from the browser; null means "reject the request". */
function readAlert(raw: unknown): CloudAlert | null {
  const row = asObject(raw);

  const id = typeof row.id === "string" && isUuid(row.id) ? row.id : null;
  const symbol = typeof row.symbol === "string" && SYMBOL_RE.test(row.symbol) ? row.symbol : null;
  const direction =
    row.direction === "above" || row.direction === "below" ? row.direction : null;
  const targetPrice =
    typeof row.targetPrice === "number" &&
    Number.isFinite(row.targetPrice) &&
    row.targetPrice > 0
      ? row.targetPrice
      : null;

  const triggeredPrice =
    typeof row.triggeredPrice === "number" && Number.isFinite(row.triggeredPrice)
      ? row.triggeredPrice
      : null;
  const triggeredAt = toIso(row.triggeredAt);
  const createdAt = toIso(row.createdAt);

  if (!id || !symbol || !direction || targetPrice === null) return null;
  if ((row.triggeredAt ?? null) !== null && !triggeredAt) return null;
  if ((row.createdAt ?? null) !== null && !createdAt) return null;

  // `paused` has no UI yet; anything unexpected falls back to the safe values.
  const status: CloudAlert["status"] =
    row.status === "triggered" || row.status === "paused" ? row.status : "active";

  return {
    id,
    symbol,
    direction,
    targetPrice,
    status,
    triggeredAt,
    triggeredPrice,
    createdAt: createdAt ?? new Date().toISOString(),
  };
}

function toAlerts(raw: unknown): CloudAlert[] {
  return Array.isArray(raw) ? (raw as CloudAlert[]) : [];
}

/** GET /api/me/alerts — the signed-in user's price alerts. */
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

    const { data, error } = await supabase.rpc("get_my_alerts");
    if (error) {
      if (MISSING_RPC.test(error.message ?? "")) {
        return commit(
          NextResponse.json(
            { error: "提醒同步尚未就绪", code: "alerts_unavailable" },
            { status: 501 },
          ),
        );
      }
      return commit(
        NextResponse.json(
          { error: "提醒读取失败", code: "alerts_read_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ alerts: toAlerts(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** PUT /api/me/alerts — atomically replace the alert set. */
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

  // 每个 IP 每分钟最多 30 次写提醒（前端自动同步遇到死循环时会被挡住；不是精确配额）
  const limited = rateLimitResponse(request, {
    scope: "me:alerts:put",
    rule: { limit: 30, windowMs: 60_000 },
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  if (!Array.isArray(body.alerts)) {
    return NextResponse.json(
      { error: "提醒参数不完整", code: "invalid_alerts" },
      { status: 400 },
    );
  }
  if (body.alerts.length > MAX_ALERTS) {
    return NextResponse.json(
      { error: `提醒数量不能超过 ${MAX_ALERTS} 条`, code: "too_many_alerts" },
      { status: 400 },
    );
  }

  const alerts: CloudAlert[] = [];
  for (const item of body.alerts) {
    const parsed = readAlert(item);
    if (!parsed) {
      return NextResponse.json(
        { error: "提醒数据不合法", code: "invalid_alerts" },
        { status: 400 },
      );
    }
    alerts.push(parsed);
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();

    if (userError || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    const { data, error } = await supabase.rpc("replace_my_alerts", { p_alerts: alerts });

    if (error) {
      const message = error.message ?? "";

      if (MISSING_RPC.test(message)) {
        return commit(
          NextResponse.json(
            { error: "提醒同步尚未就绪", code: "alerts_unavailable" },
            { status: 501 },
          ),
        );
      }

      if (
        message.includes("invalid_alerts") ||
        message.includes("too_many_alerts") ||
        message.includes("alerts_too_large") ||
        message.includes("invalid input syntax")
      ) {
        return commit(
          NextResponse.json(
            { error: "提醒数据不合法", code: "invalid_alerts" },
            { status: 400 },
          ),
        );
      }

      // 登录态问题：PostgREST 用过期/缺失的 JWT 时 auth.uid() 为空或直接 401，
      // 以前会落到下面的 500「提醒保存失败」，让人以为是数据问题。
      if (
        error.code === "PGRST301" ||
        /jwt|token|not_authenticated|not authenticated/i.test(message)
      ) {
        console.warn("[alerts] rpc auth failed", { code: error.code, message });
        return commit(
          NextResponse.json(
            { error: "登录状态已过期，请重新登录后再试", code: "unauthorized" },
            { status: 401 },
          ),
        );
      }

      // 数据库约束（价格 ≤ 0、代码格式、方向非法……）与 RLS 拒绝都属于数据问题，不是服务故障
      if (error.code === "23514" || error.code === "23503" || error.code === "42501") {
        console.warn("[alerts] rpc constraint violation", {
          code: error.code,
          message,
          details: error.details,
        });
        return commit(
          NextResponse.json(
            {
              error: "提醒数据不合法",
              code: "invalid_alerts",
              reason: message.slice(0, 120),
            },
            { status: 400 },
          ),
        );
      }

      console.warn("[alerts] rpc failed", {
        code: error.code,
        message,
        details: error.details,
        hint: error.hint,
      });
      return commit(
        NextResponse.json(
          { error: "提醒保存失败", code: "alerts_write_failed", reason: message.slice(0, 120) },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ alerts: toAlerts(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
