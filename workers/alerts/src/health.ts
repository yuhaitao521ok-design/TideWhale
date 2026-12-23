/**
 * Uptime watchdog for the main Worker (runs inside the alerts Worker).
 *
 * The alerts Worker already ticks every minute and can reach the app through
 * its `MAIN_WORKER` service binding, so health checks + email alerts live here
 * instead of an external monitor. Rendering/verdicts are pure and unit tested.
 */

export const HEALTH_CHECK_INTERVAL_MINUTES = 10;
export const HEALTH_ALERT_COOLDOWN_MINUTES = 60;
/** 连续多少轮健康检查失败才发信（配合 10 分钟一次巡检，约 20 分钟）。 */
export const HEALTH_FAILURE_THRESHOLD = 2;

/** 连续多少轮「报价失败」才告警（配合 5 分钟一次 cron，约 30 分钟）。 */
export const QUOTE_FAILURE_THRESHOLD = 6;
/** 同一条「报价失败」告警的冷却时间。 */
export const QUOTE_FAILURE_ALERT_COOLDOWN_MINUTES = 120;

const FAILURE_STATUSES = new Set(["partial", "error"]);

function isFailureStatus(status: unknown): boolean {
  return typeof status === "string" && FAILURE_STATUSES.has(status);
}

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
    "（需连续 2 轮失败才发信；同类告警 60 分钟内只发一次，恢复后不会自动发「已恢复」）",
  ];

  return {
    subject: `[TideWhale] 健康检查失败：${input.reason}`,
    text: lines.join("\n"),
  };
}

export interface ConsecutiveFailureVerdict {
  alert: boolean;
  /** 最近连续失败的轮数 */
  failures: number;
  /** 参与判断的样本数 */
  sample: number;
  reason: string;
}

export type QuoteFailureVerdict = ConsecutiveFailureVerdict;
export type HealthFailureVerdict = ConsecutiveFailureVerdict;

/**
 * 「健康检查连续失败」判定（纯函数）。
 *
 * `statuses` 必须按时间**从新到旧**排列。只有最近连续 `threshold` 轮都不是
 * `ok` 才告警——单轮跨区域超时或偶发 503 不值得发信。
 */
export function healthFailureVerdict(
  statuses: unknown,
  threshold: number = HEALTH_FAILURE_THRESHOLD,
): HealthFailureVerdict {
  const limit = Math.max(1, Math.trunc(threshold));
  const list = Array.isArray(statuses) ? statuses.filter((status) => typeof status === "string") : [];
  const sample = list.slice(0, limit);

  let failures = 0;
  for (const status of sample) {
    if (status === "ok") break;
    failures += 1;
  }

  const alert = sample.length >= limit && failures >= limit;
  return {
    alert,
    failures,
    sample: sample.length,
    reason: alert ? `health_failed_${failures}x` : `health_pending_${failures}/${sample.length}`,
  };
}

/**
 * 「行情源连续失败」判定（纯函数）。
 *
 * `statuses` 必须按时间**从新到旧**排列。只有最近连续 `threshold` 轮全部是
 * `partial` / `error` 才告警——偶发的单轮 502 不值得发信。
 */
export function quoteFailureVerdict(
  statuses: unknown,
  threshold: number = QUOTE_FAILURE_THRESHOLD,
): QuoteFailureVerdict {
  const limit = Math.max(1, Math.trunc(threshold));
  const list = Array.isArray(statuses) ? statuses.filter((status) => typeof status === "string") : [];
  const sample = list.slice(0, limit);

  let failures = 0;
  for (const status of sample) {
    if (!isFailureStatus(status)) break;
    failures += 1;
  }

  const alert = sample.length >= limit && failures >= limit;
  return {
    alert,
    failures,
    sample: sample.length,
    reason: alert ? `quotes_failed_${failures}x` : `quotes_ok_${failures}/${sample.length}`,
  };
}

export function quoteFailureAlertContent(input: {
  statuses: string[];
  checkedAt: Date;
  appUrl: string;
  cooldownMinutes?: number;
}): { subject: string; text: string } {
  const cooldown = input.cooldownMinutes ?? QUOTE_FAILURE_ALERT_COOLDOWN_MINUTES;
  const lines = [
    "TideWhale 行情源连续失败，价格提醒暂停评估",
    "",
    `时间：${input.checkedAt.toISOString()}`,
    `最近 ${input.statuses.length} 轮状态：${input.statuses.join(" / ")}`,
    "",
    "含义：这些轮次里上游报价全部失败（Yahoo / Nasdaq 都不可用），",
    "价格提醒在这段时间内没有被评估，价格穿越可能会漏报。",
    "",
    "排查顺序：",
    "1. 打开 /admin 看「定时任务」与「最近任务」是否都是 partial；",
    "2. 手动跑 `GET /run`（带 X-Internal-Token）看 /api/internal/quotes 返回什么；",
    "3. 若是上游限流，观察是否只集中在开盘/收盘瞬间，必要时把 cron 再放宽。",
    "",
    `站点：${input.appUrl}`,
    `（同类告警 ${cooldown} 分钟内只发一次）`,
  ];

  return {
    subject: `[TideWhale] 行情源连续失败：价格提醒暂停评估（${input.statuses.length} 轮）`,
    text: lines.join("\n"),
  };
}
