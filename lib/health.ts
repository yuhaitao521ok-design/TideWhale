/**
 * Public health report (Phase 2 ops).
 *
 * Only exposes booleans, ages and a timestamp: no keys, no user data.
 *
 * `degraded` means one of:
 *   - auth is enabled but the Supabase auth endpoint did not answer
 *     (this is what a paused Free-plan project looks like from outside), or
 *   - the database probe failed, or
 *   - the alerts cron has not written a `job_runs` row for a long time.
 */

/** The alerts Worker writes a `job_runs` row every minute. */
export const CRON_STALE_MINUTES = 30;

export interface HealthReport {
  status: "ok" | "degraded";
  time: string;
  auth: {
    enabled: boolean;
    supabaseConfigured: boolean;
    /** null = 未探测（认证关闭或未配置） */
    supabaseReachable: boolean | null;
  };
  database: {
    /** null = 未探测（没有 service key） */
    reachable: boolean | null;
    latencyMs: number | null;
  };
  cron: {
    /** null = 没有可读的 job_runs 记录 */
    lastRunAgeMinutes: number | null;
    stale: boolean;
  };
}

export function buildHealthReport(input: {
  authEnabled: boolean;
  supabaseConfigured: boolean;
  supabaseReachable: boolean | null;
  time: string;
  database?: { reachable: boolean; latencyMs: number | null } | null;
  cronLastRunAgeMinutes?: number | null;
}): HealthReport {
  const authDown =
    input.authEnabled && input.supabaseConfigured && input.supabaseReachable === false;
  const databaseDown = input.database?.reachable === false;
  const cronAge = input.cronLastRunAgeMinutes ?? null;
  const cronStale = cronAge !== null && cronAge > CRON_STALE_MINUTES;

  return {
    status: authDown || databaseDown || cronStale ? "degraded" : "ok",
    time: input.time,
    auth: {
      enabled: input.authEnabled,
      supabaseConfigured: input.supabaseConfigured,
      supabaseReachable: input.supabaseReachable,
    },
    database: {
      reachable: input.database ? input.database.reachable : null,
      latencyMs: input.database ? input.database.latencyMs : null,
    },
    cron: {
      lastRunAgeMinutes: cronAge,
      stale: cronStale,
    },
  };
}

