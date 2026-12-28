/**
 * Owner-only ops overview (server side, service role).
 *
 * Everything here is aggregate/operational data: counts, recent audit rows,
 * share links, cron history and health probes. No secrets are ever returned —
 * configuration is exposed as booleans only.
 */

import { hasSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";
import { adminRest, hasAdminConfig } from "@/lib/db/admin";
import { isEmailConfigured } from "@/lib/email/send";
import { collectHealthProbe, type HealthProbe } from "@/lib/health-probe";
import {
  listPlatformMembers,
  type PlatformIdentity,
  type PlatformMember,
} from "@/lib/platform-auth";
import type { EffectiveRole } from "@/lib/platform-roles";
import { isTurnstileEnabled } from "@/lib/turnstile";

export interface AdminCounts {
  users: number | null;
  workspaces: number | null;
  members: number | null;
  pendingInvites: number | null;
  alertsActive: number | null;
  alertEvents24h: number | null;
  shareLinks: number | null;
  shareLinksActive: number | null;
  jobRuns24h: number | null;
  jobFailures24h: number | null;
}

export interface AdminAuditRow {
  action: string;
  createdAt: string | null;
  actorEmail: string;
  workspaceId: string | null;
  metadata: Record<string, unknown>;
}

export interface AdminShareRow {
  id: string;
  resourceType: string;
  createdAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  viewCount: number;
}

export interface AdminJobRow {
  job: string;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface AdminUserRow {
  email: string;
  displayName: string;
  createdAt: string | null;
}

export interface AdminOverview {
  time: string;
  viewer: {
    email: string;
    role: EffectiveRole;
    canManage: boolean;
  };
  platform: PlatformMember[];
  config: {
    authEnabled: boolean;
    supabaseConfigured: boolean;
    serviceRoleConfigured: boolean;
    turnstileEnabled: boolean;
    emailConfigured: boolean;
  };
  health: HealthProbe;
  counts: AdminCounts;
  recent: {
    audit: AdminAuditRow[];
    shares: AdminShareRow[];
    jobs: AdminJobRow[];
    users: AdminUserRow[];
  };
  error?: string;
}

const EMPTY_COUNTS: AdminCounts = {
  users: null,
  workspaces: null,
  members: null,
  pendingInvites: null,
  alertsActive: null,
  alertEvents24h: null,
  shareLinks: null,
  shareLinksActive: null,
  jobRuns24h: null,
  jobFailures24h: null,
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function countRows(path: string, select = "id"): Promise<number | null> {
  try {
    const response = await adminRest(
      `${path}${path.includes("?") ? "&" : "?"}select=${select}&limit=1`,
      { headers: { Prefer: "count=exact" } },
    );
    if (!response.ok) return null;
    const range = response.headers.get("content-range") ?? "";
    const total = Number(range.split("/")[1] ?? "");
    return Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

async function fetchRows(path: string): Promise<Record<string, unknown>[]> {
  try {
    const response = await adminRest(path);
    if (!response.ok) return [];
    const rows = (await response.json().catch(() => [])) as unknown;
    return Array.isArray(rows) ? rows.map(asRecord) : [];
  } catch {
    return [];
  }
}

export async function collectAdminOverview(
  viewer: PlatformIdentity,
  now: Date = new Date(),
): Promise<AdminOverview> {
  const config = {
    authEnabled: isAuthEnabled(),
    supabaseConfigured: hasSupabaseConfig(),
    serviceRoleConfigured: hasAdminConfig(),
    turnstileEnabled: isTurnstileEnabled(),
    emailConfigured: isEmailConfigured(),
  };

  const viewerInfo = {
    email: viewer.email,
    role: viewer.role,
    canManage: viewer.canManage,
  };

  if (!config.serviceRoleConfigured) {
    return {
      time: now.toISOString(),
      viewer: viewerInfo,
      platform: [],
      config,
      health: {
        authReachable: null,
        databaseReachable: null,
        databaseLatencyMs: null,
        cronLastRunAgeMinutes: null,
      },
      counts: { ...EMPTY_COUNTS },
      recent: { audit: [], shares: [], jobs: [], users: [] },
      error: "缺少 SUPABASE_SECRET_KEY，无法读取运营数据（健康探测仍可用）",
    };
  }

  return collectWithServiceRole(now, config, viewerInfo);
}

async function collectWithServiceRole(
  now: Date,
  config: AdminOverview["config"],
  viewer: AdminOverview["viewer"],
): Promise<AdminOverview> {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const encoded = encodeURIComponent(since);

  const [health, countList, auditRows, shareRows, jobRows, userRows, platform] = await Promise.all([
    collectHealthProbe({
      authEnabled: config.authEnabled,
      supabaseConfigured: config.supabaseConfigured,
    }),
    Promise.all([
      countRows("/rest/v1/profiles"),
      countRows("/rest/v1/workspaces?deleted_at=is.null"),
      countRows("/rest/v1/workspace_members", "workspace_id"),
      countRows("/rest/v1/workspace_invites?accepted_at=is.null"),
      countRows("/rest/v1/price_alerts?status=eq.active"),
      countRows(`/rest/v1/alert_events?triggered_at=gte.${encoded}`),
      countRows("/rest/v1/share_links"),
      countRows(
        `/rest/v1/share_links?revoked_at=is.null&or=(expires_at.is.null,expires_at.gt.${encodeURIComponent(now.toISOString())})`,
      ),
      countRows(`/rest/v1/job_runs?started_at=gte.${encoded}`),
      countRows(`/rest/v1/job_runs?started_at=gte.${encoded}&status=in.(error,partial)`),
    ]),
    fetchRows(
      "/rest/v1/audit_logs?select=action,created_at,workspace_id,user_id,metadata&order=created_at.desc&limit=20",
    ),
    fetchRows(
      "/rest/v1/share_links?select=id,resource_type,created_at,expires_at,revoked_at,view_count&order=created_at.desc&limit=10",
    ),
    fetchRows(
      "/rest/v1/job_runs?select=job,status,started_at,finished_at&order=started_at.desc&limit=10",
    ),
    fetchRows(
      "/rest/v1/profiles?select=email,display_name,created_at&order=created_at.desc&limit=10",
    ),
    listPlatformMembers(),
  ]);

  const [users, workspaces, members, pendingInvites, alertsActive, alertEvents24h, shareLinks, shareLinksActive, jobRuns24h, jobFailures24h] =
    countList;

  const actorIds = Array.from(
    new Set(auditRows.map((row) => asString(row.user_id)).filter(Boolean)),
  );
  const actorEmails = new Map<string, string>();
  if (actorIds.length > 0) {
    const profiles = await fetchRows(
      `/rest/v1/profiles?select=id,email&id=in.(${actorIds.map(encodeURIComponent).join(",")})`,
    );
    for (const profile of profiles) {
      const id = asString(profile.id);
      const email = asString(profile.email);
      if (id && email) actorEmails.set(id, email);
    }
  }

  return {
    time: now.toISOString(),
    viewer,
    platform,
    config,
    health,
    counts: {
      users,
      workspaces,
      members,
      pendingInvites,
      alertsActive,
      alertEvents24h,
      shareLinks,
      shareLinksActive,
      jobRuns24h,
      jobFailures24h,
    },
    recent: {
      audit: auditRows.map((row) => ({
        action: asString(row.action),
        createdAt: asString(row.created_at) || null,
        actorEmail: actorEmails.get(asString(row.user_id)) ?? "",
        workspaceId: asString(row.workspace_id) || null,
        metadata: asRecord(row.metadata),
      })),
      shares: shareRows.map((row) => ({
        id: asString(row.id),
        resourceType: asString(row.resource_type),
        createdAt: asString(row.created_at) || null,
        expiresAt: asString(row.expires_at) || null,
        revokedAt: asString(row.revoked_at) || null,
        viewCount: Number(row.view_count) || 0,
      })),
      jobs: jobRows.map((row) => ({
        job: asString(row.job),
        status: asString(row.status) || "running",
        startedAt: asString(row.started_at) || null,
        finishedAt: asString(row.finished_at) || null,
      })),
      users: userRows.map((row) => ({
        email: asString(row.email),
        displayName: asString(row.display_name),
        createdAt: asString(row.created_at) || null,
      })),
    },
  };
}
