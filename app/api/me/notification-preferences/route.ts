import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import {
  parseNotificationPreferences,
  preferencesToRow,
} from "@/lib/notification-preferences";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLUMNS =
  "email_enabled,push_enabled,quiet_hours_start,quiet_hours_end,timezone";

/** GET /api/me/notification-preferences — email / push / quiet hours. */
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

    const { data, error } = await supabase
      .from("notification_preferences")
      .select(COLUMNS)
      .eq("user_id", userData.user.id)
      .maybeSingle();

    if (error) {
      return commit(
        NextResponse.json(
          { error: "通知设置读取失败", code: "preferences_read_failed" },
          { status: 500 },
        ),
      );
    }

    // A missing row means "defaults" (sign-up normally creates it).
    return commit(NextResponse.json({ preferences: parseNotificationPreferences(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** PUT /api/me/notification-preferences — replace the five preference fields. */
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

  const preferences = parseNotificationPreferences(body);
  if (
    body.emailEnabled !== undefined &&
    typeof body.emailEnabled !== "boolean"
  ) {
    return NextResponse.json(
      { error: "通知设置不合法", code: "invalid_preferences" },
      { status: 400 },
    );
  }
  if (body.pushEnabled !== undefined && typeof body.pushEnabled !== "boolean") {
    return NextResponse.json(
      { error: "通知设置不合法", code: "invalid_preferences" },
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

    const { data, error } = await supabase
      .from("notification_preferences")
      .upsert(preferencesToRow(userData.user.id, preferences), { onConflict: "user_id" })
      .select(COLUMNS)
      .maybeSingle();

    if (error) {
      return commit(
        NextResponse.json(
          { error: "通知设置保存失败", code: "preferences_write_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ preferences: parseNotificationPreferences(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
