import { NextResponse } from "next/server";

import { hasSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";
import { collectHealthProbe } from "@/lib/health-probe";
import { buildHealthReport } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/health — public, no secrets; used by uptime checks / keep-alive. */
export async function GET() {
  const authEnabled = isAuthEnabled();
  const supabaseConfigured = hasSupabaseConfig();

  const probe = await collectHealthProbe({ authEnabled, supabaseConfigured });

  const report = buildHealthReport({
    authEnabled,
    supabaseConfigured,
    supabaseReachable: probe.authReachable,
    time: new Date().toISOString(),
    database:
      probe.databaseReachable === null
        ? null
        : { reachable: probe.databaseReachable, latencyMs: probe.databaseLatencyMs },
    cronLastRunAgeMinutes: probe.cronLastRunAgeMinutes,
  });

  return NextResponse.json(report, {
    status: report.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}


