import { NextResponse } from "next/server";

import { getSupabaseConfig, hasSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";
import { adminRest, hasAdminConfig } from "@/lib/db/admin";
import { buildHealthReport } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROBE_TIMEOUT_MS = 2_500;

async function probeSupabaseAuth(): Promise<boolean> {
  try {
    const { url, publishableKey } = getSupabaseConfig();
    const response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/health`, {
      headers: { apikey: publishableKey },
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Touches Postgres (not just the auth service) so a paused Free-plan project or
 * a broken service key shows up as `database.reachable: false`. Reading the
 * newest `job_runs` row doubles as a cron heartbeat, with no extra query.
 */
async function probeDatabase(): Promise<{
  reachable: boolean;
  latencyMs: number | null;
  cronLastRunAgeMinutes: number | null;
}> {
  if (!hasAdminConfig()) {
    return { reachable: false, latencyMs: null, cronLastRunAgeMinutes: null };
  }

  const startedAt = Date.now();
  try {
    const response = await adminRest(
      "/rest/v1/job_runs?select=started_at&order=started_at.desc&limit=1",
    );
    const latencyMs = Date.now() - startedAt;
    if (!response.ok) {
      return { reachable: false, latencyMs, cronLastRunAgeMinutes: null };
    }

    const rows = (await response.json().catch(() => [])) as { started_at?: string }[];
    const row = Array.isArray(rows) ? rows[0] : undefined;
    const time = typeof row?.started_at === "string" ? Date.parse(row.started_at) : NaN;
    const age = Number.isFinite(time)
      ? Math.max(0, Math.round((Date.now() - time) / 60_000))
      : null;

    return { reachable: true, latencyMs, cronLastRunAgeMinutes: age };
  } catch {
    return { reachable: false, latencyMs: null, cronLastRunAgeMinutes: null };
  }
}

/** GET /api/health — public, no secrets; used by uptime checks / keep-alive. */
export async function GET() {
  const authEnabled = isAuthEnabled();
  const supabaseConfigured = hasSupabaseConfig();

  const [supabaseReachable, database] = await Promise.all([
    authEnabled && supabaseConfigured
      ? probeSupabaseAuth()
      : Promise.resolve<boolean | null>(null),
    probeDatabase(),
  ]);

  const report = buildHealthReport({
    authEnabled,
    supabaseConfigured,
    supabaseReachable,
    time: new Date().toISOString(),
    database: { reachable: database.reachable, latencyMs: database.latencyMs },
    cronLastRunAgeMinutes: database.cronLastRunAgeMinutes,
  });

  return NextResponse.json(report, {
    status: report.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}

