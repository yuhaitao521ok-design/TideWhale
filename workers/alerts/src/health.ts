/**
 * Uptime watchdog for the main Worker (runs inside the alerts Worker).
 *
 * The alerts Worker already ticks every minute and can reach the app through
 * its `MAIN_WORKER` service binding, so health checks + email alerts live here
 * instead of an external monitor. Rendering/verdicts are pure and unit tested.
 */

export const HEALTH_CHECK_INTERVAL_MINUTES = 10;
export const HEALTH_ALERT_COOLDOWN_MINUTES = 60;

export interface HealthVerdict {
  ok: boolean;
  reason: string;
}

/** Cheap stateless gate: only run on :00, :10, :20 … (cron fires every minute). */
export function shouldCheckHealth(
  now: Date,
  intervalMinutes: number = HEALTH_CHECK_INTERVAL_MINUTES,
): boolean {
  const interval = Math.max(1, Math.trunc(intervalMinutes));
  return now.getUTCMinutes() % interval === 0;
}

export function healthVerdict(httpStatus: number, body: unknown): HealthVerdict {
  if (httpStatus !== 200) return { ok: false, reason: `http_${httpStatus}` };
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, reason: "invalid_body" };
  }

  const row = body as Record<string, unknown>;
  if (row.status !== "ok") {
    return { ok: false, reason: `status_${typeof row.status === "string" ? row.status : "unknown"}` };
  }
  return { ok: true, reason: "ok" };
}

export function healthAlertContent(input: {
  report: unknown;
  httpStatus: number;
  reason: string;
  appUrl: string;
  checkedAt: Date;
}): { subject: string; text: string } {
  const report = (input.report ?? null) as Record<string, unknown> | null;
  const auth = (report?.auth ?? {}) as Record<string, unknown>;
  const database = (report?.database ?? {}) as Record<string, unknown>;
  const cron = (report?.cron ?? {}) as Record<string, unknown>;

  const lines = [
    "TideWhale 健康检查失败",
    "",
    `时间：${input.checkedAt.toISOString()}`,
    `原因：${input.reason}（HTTP ${input.httpStatus}）`,
    `status：${String(report?.status ?? "unknown")}`,
    `auth.supabaseReachable：${String(auth.supabaseReachable ?? "n/a")}`,
    `database.reachable：${String(database.reachable ?? "n/a")}（延迟 ${String(
      database.latencyMs ?? "n/a",
    )}ms）`,
    `cron.lastRunAgeMinutes：${String(cron.lastRunAgeMinutes ?? "n/a")}（stale=${String(
      cron.stale ?? "n/a",
    )}）`,
    "",
    "原始响应：",
    JSON.stringify(report ?? null, null, 2).slice(0, 2000),
    "",
    `站点：${input.appUrl}`,
    "（同类告警 60 分钟内只发一次，恢复后不会自动发「已恢复」）",
  ];

  return {
    subject: `[TideWhale] 健康检查失败：${input.reason}`,
    text: lines.join("\n"),
  };
}
