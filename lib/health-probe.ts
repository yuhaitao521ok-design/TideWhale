/**
 * Server-only health probes shared by `/api/health` and the admin dashboard.
 *
 * `probeDatabase` touches Postgres (reads the newest `job_runs` row) so a paused
 * Free-plan project or a broken service key shows up as unreachable — the auth
 * endpoint alone can stay green while the database is gone.
 */

import { getSupabaseConfig } from "@/lib/auth/config";
import { adminRest, hasAdminConfig } from "@/lib/db/admin";

const PROBE_TIMEOUT_MS = 2_500;

export interface HealthProbe {
  authReachable: boolean | null;
  databaseReachable: boolean | null;
  databaseLatencyMs: number | null;
  cronLastRunAgeMinutes: number | null;
}

export async function probeSupabaseAuth(): Promise<boolean> {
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

export async function probeDatabase(): Promise<{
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

export async function collectHealthProbe(input: {
  authEnabled: boolean;
  supabaseConfigured: boolean;
}): Promise<HealthProbe> {
  const [authReachable, database] = await Promise.all([
    input.authEnabled && input.supabaseConfigured
      ? probeSupabaseAuth()
      : Promise.resolve<boolean | null>(null),
    probeDatabase(),
  ]);

  return {
    authReachable,
    databaseReachable: database.reachable,
    databaseLatencyMs: database.latencyMs,
    cronLastRunAgeMinutes: database.cronLastRunAgeMinutes,
  };
}
