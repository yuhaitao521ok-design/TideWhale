/**
 * One account for the admin console (service role, read only).
 *
 * Privacy: counts and timestamps only. Which symbols somebody follows or what
 * their alerts say is never read, let alone returned.
 */

import { countRows } from "@/lib/admin-insights";
import { adminRest, hasAdminConfig } from "@/lib/db/admin";

export interface AdminUserDetail {
  createdAt: string | null;
  lastSignInAt: string | null;
  counts: {
    watchlist: number | null;
    alerts: number | null;
    alertsActive: number | null;
    alertEvents: number | null;
    research: number | null;
    backtests: number | null;
    shares: number | null;
  };
  /** null = could not be read */
  activity: Array<{ action: string; createdAt: string | null }> | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUserId(value: string): boolean {
  return UUID_RE.test(value);
}

const asTime = (value: unknown) => (typeof value === "string" && value ? value : null);

async function readJson(path: string): Promise<unknown> {
  try {
    const response = await adminRest(path);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function getAdminUserDetail(userId: string): Promise<AdminUserDetail | null> {
  if (!hasAdminConfig() || !isUserId(userId)) return null;

  const [auth, watchlist, alerts, alertsActive, alertEvents, research, backtests, shares, audit] =
    await Promise.all([
      readJson(`/auth/v1/admin/users/${userId}`),
      countRows(`/rest/v1/watchlist_items?select=id&added_by=eq.${userId}`),
      countRows(`/rest/v1/price_alerts?select=id&user_id=eq.${userId}`),
      countRows(`/rest/v1/price_alerts?select=id&user_id=eq.${userId}&status=eq.active`),
      countRows(`/rest/v1/alert_events?select=id&user_id=eq.${userId}`),
      countRows(`/rest/v1/research_pool_items?select=id&added_by=eq.${userId}`),
      countRows(`/rest/v1/backtest_snapshots?select=id&user_id=eq.${userId}`),
      countRows(`/rest/v1/share_links?select=id&created_by=eq.${userId}`),
      readJson(
        `/rest/v1/audit_logs?select=action,created_at&user_id=eq.${userId}&order=created_at.desc&limit=10`,
      ),
    ]);

  const account = (auth ?? {}) as Record<string, unknown>;
  return {
    createdAt: asTime(account.created_at),
    lastSignInAt: asTime(account.last_sign_in_at),
    counts: { watchlist, alerts, alertsActive, alertEvents, research, backtests, shares },
    activity: Array.isArray(audit)
      ? (audit as Record<string, unknown>[]).map((row) => ({
          action: typeof row.action === "string" ? row.action : "",
          createdAt: asTime(row.created_at),
        }))
      : null,
  };
}
