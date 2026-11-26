/**
 * Public health report (Phase 2 ops).
 *
 * Only exposes booleans + a timestamp: no keys, no user data. `degraded` means
 * auth is enabled but the Supabase auth endpoint did not answer, which is what
 * the Free-plan "project paused" case looks like from the outside.
 */

export interface HealthReport {
  status: "ok" | "degraded";
  time: string;
  auth: {
    enabled: boolean;
    supabaseConfigured: boolean;
    /** null = 未探测（认证关闭或未配置） */
    supabaseReachable: boolean | null;
  };
}

export function buildHealthReport(input: {
  authEnabled: boolean;
  supabaseConfigured: boolean;
  supabaseReachable: boolean | null;
  time: string;
}): HealthReport {
  const degraded =
    input.authEnabled && input.supabaseConfigured && input.supabaseReachable === false;

  return {
    status: degraded ? "degraded" : "ok",
    time: input.time,
    auth: {
      enabled: input.authEnabled,
      supabaseConfigured: input.supabaseConfigured,
      supabaseReachable: input.supabaseReachable,
    },
  };
}
