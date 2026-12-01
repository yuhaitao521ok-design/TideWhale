import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import {
  appearanceSection,
  chartSection,
  exceedsSettingsLimit,
  sanitizeAppearanceSettings,
  sanitizeChartSettings,
  sanitizeSettingsData,
  type CloudSettingsPayload,
  type SettingsData,
} from "@/lib/user-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sections the API accepts today. Extend together with `SettingsData`. */
const KNOWN_SECTIONS = new Set(["chart", "appearance"]);

const MISSING_RPC = /does not exist|PGRST202|42883/i;

function toPayload(raw: unknown): CloudSettingsPayload {
  const source = asObject(raw);
  return {
    version: typeof source.version === "number" ? source.version : 0,
    data: sanitizeSettingsData(source.data),
  };
}

/** GET /api/me/settings — the signed-in user's synced UI settings. */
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

    const { data, error } = await supabase.rpc("get_my_settings");
    if (error) {
      // Code can ship before the migration is applied; keep the UI quiet in that case.
      if (MISSING_RPC.test(error.message ?? "")) {
        return commit(
          NextResponse.json(
            { error: "设置同步尚未就绪", code: "settings_unavailable" },
            { status: 501 },
          ),
        );
      }
      return commit(
        NextResponse.json(
          { error: "设置读取失败", code: "settings_read_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ settings: toPayload(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** PATCH /api/me/settings — merge one level of sections with a version check. */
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
  const sectionsRaw = asObject(body.sections);

  const unknownKey = Object.keys(sectionsRaw).find((key) => !KNOWN_SECTIONS.has(key));
  if (unknownKey) {
    return NextResponse.json(
      { error: "设置分区不受支持", code: "invalid_settings" },
      { status: 400 },
    );
  }

  const sections: SettingsData = {};
  if (sectionsRaw.chart !== undefined) {
    const chartRaw = asObject(sectionsRaw.chart);
    const value = sanitizeChartSettings(chartRaw.value);
    if (!value) {
      return NextResponse.json(
        { error: "图表设置不合法", code: "invalid_settings" },
        { status: 400 },
      );
    }
    const updatedAt =
      typeof chartRaw.updatedAt === "number" && Number.isFinite(chartRaw.updatedAt)
        ? Math.max(0, Math.floor(chartRaw.updatedAt))
        : 0;
    sections.chart = chartSection(value, updatedAt);
  }

  if (sectionsRaw.appearance !== undefined) {
    const appearanceRaw = asObject(sectionsRaw.appearance);
    const value = sanitizeAppearanceSettings(appearanceRaw.value);
    if (!value) {
      return NextResponse.json(
        { error: "外观设置不合法", code: "invalid_settings" },
        { status: 400 },
      );
    }
    const updatedAt =
      typeof appearanceRaw.updatedAt === "number" && Number.isFinite(appearanceRaw.updatedAt)
        ? Math.max(0, Math.floor(appearanceRaw.updatedAt))
        : 0;
    sections.appearance = appearanceSection(value, updatedAt);
  }

  if (Object.keys(sections).length === 0) {
    return NextResponse.json(
      { error: "没有可保存的设置", code: "invalid_settings" },
      { status: 400 },
    );
  }
  if (exceedsSettingsLimit(sections)) {
    return NextResponse.json(
      { error: "设置数据过大", code: "settings_too_large" },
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

    const { data, error } = await supabase.rpc("patch_my_settings", {
      p_sections: sections,
      p_expected_version: expectedVersion,
    });

    if (error) {
      const message = error.message ?? "";

      if (MISSING_RPC.test(message)) {
        return commit(
          NextResponse.json(
            { error: "设置同步尚未就绪", code: "settings_unavailable" },
            { status: 501 },
          ),
        );
      }

      if (message.includes("version_conflict")) {
        const { data: latest } = await supabase.rpc("get_my_settings");
        return commit(
          NextResponse.json(
            {
              error: "设置已在其他设备更新，请重试",
              code: "version_conflict",
              settings: toPayload(latest),
            },
            { status: 409 },
          ),
        );
      }

      if (message.includes("invalid_sections") || message.includes("settings_too_large")) {
        return commit(
          NextResponse.json(
            { error: "设置数据不合法", code: "invalid_settings" },
            { status: 400 },
          ),
        );
      }

      return commit(
        NextResponse.json(
          { error: "设置保存失败", code: "settings_write_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ settings: toPayload(data) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
