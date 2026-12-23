/**
 * Server-only health probes shared by `/api/health` and the admin dashboard.
 *
 * `probeDatabase` touches Postgres (reads the newest `job_runs` row) so a paused
 * Free-plan project or a broken service key shows up as unreachable — the auth
 * endpoint alone can stay green while the database is gone.
 *
 * Auth lives in Tokyo while the Worker may run from a distant PoP, so a single
 * 2.5s attempt produced false `supabaseReachable: false` / HTTP 503. The probe
 * now uses the same 8s budget as `adminRest` and retries once on timeout,
 * network errors, or non-OK responses.
 */

import { getSupabaseConfig } from "@/lib/auth/config";
import { adminRest, hasAdminConfig } from "@/lib/db/admin";

/** Match the database probe budget (`lib/db/admin.ts`) for cross-region Auth. */
export const AUTH_PROBE_TIMEOUT_MS = 8_000;
export const AUTH_PROBE_ATTEMPTS = 2;
export const AUTH_PROBE_RETRY_MS = 400;

export interface HealthProbe {
  authReachable: boolean | null;
  databaseReachable: boolean | null;
  databaseLatencyMs: number | null;
  cronLastRunAgeMinutes: number | null;
}

export interface AuthProbeOptions {
  attempts?: number;
  timeoutMs?: number;
  retryMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function probeSupabaseAuth(options: AuthProbeOptions = {}): Promise<boolean> {
  const attempts = Math.max(1, Math.trunc(options.attempts ?? AUTH_PROBE_ATTEMPTS));
  const timeoutMs = Math.max(1, Math.trunc(options.timeoutMs ?? AUTH_PROBE_TIMEOUT_MS));
  const retryMs = Math.max(0, Math.trunc(options.retryMs ?? AUTH_PROBE_RETRY_MS));

  let lastError = "unknown";

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const { url, publishableKey } = getSupabaseConfig();
      const response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/health`, {
        headers: { apikey: publishableKey },
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return true;
      lastError = `http_${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }

    console.warn(`supabase auth probe failed (attempt ${attempt}/${attempts}): ${lastError}`);
    if (attempt < attempts && retryMs > 0) await sleep(retryMs);
  }

  return false;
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
