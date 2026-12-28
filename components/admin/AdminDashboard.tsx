"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import AdminInsights from "@/components/admin/AdminInsights";
import UserDirectory from "@/components/admin/UserDirectory";
import AuthMenu from "@/components/AuthMenu";
import BrandMark from "@/components/BrandMark";
import DisclaimerNotice from "@/components/DisclaimerNotice";
import { useI18n } from "@/lib/i18n";
import { roleLabelKey } from "@/lib/platform-roles";
import type { AdminOverview } from "@/lib/admin-data";

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCount(value: number | null): string {
  return value === null ? "—" : value.toLocaleString();
}

type Tone = "ok" | "bad" | "idle";

const TONE_TEXT: Record<Tone, string> = {
  ok: "text-positive-text",
  bad: "text-negative-text",
  idle: "text-muted-foreground",
};

function toTone(ok: boolean | null): Tone {
  return ok === null ? "idle" : ok ? "ok" : "bad";
}

function Status({ tone, label }: { tone: Tone; label: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium ${TONE_TEXT[tone]}`}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

/** Shown for signed-out visitors and non-admin accounts (no data is fetched). */
export function AdminDenied({
  reason,
  email,
}: {
  reason: "login" | "forbidden";
  email?: string;
}) {
  const { t } = useI18n();

  return (
    <div className="mx-auto w-full max-w-xl px-4 py-16">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <p className="text-[12px] uppercase tracking-[0.08em] text-muted-foreground">
          {t("运营后台")}
        </p>
        <h1 className="mt-1 text-[19px] font-semibold text-foreground">
          {reason === "login" ? t("请先登录") : t("你没有权限访问这个页面")}
        </h1>
        {email && (
          <p className="mt-1 text-[13px] text-muted-foreground">
            {t("当前账号")}：{email}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link
            href={reason === "login" ? "/login?next=/admin" : "/"}
            className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
          >
            {reason === "login" ? t("去登录") : t("回到首页")}
          </Link>
          {reason === "login" && (
            <Link
              href="/"
              className="inline-flex h-9 items-center rounded-lg border border-border px-4 text-[13.5px] font-medium text-foreground transition-colors hover:border-accent/40 hover:text-accent"
            >
              {t("回到首页")}
            </Link>
          )}
        </div>
      </div>
      {/* 无权限 / 未登录也照样有免责声明 */}
      <DisclaimerNotice variant="plain" />
    </div>
  );
}

function StatCard({
  label,
  value,
  details,
}: {
  label: string;
  value: number | null;
  details: Array<{ label: string; value: string; bad?: boolean }>;
}) {
  return (
    <div className="tech-card p-4">
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="num mt-1 text-[28px] font-medium leading-9 text-foreground">{formatCount(value)}</p>
      <dl className="mt-3 space-y-1 border-t border-border pt-3 text-[12.5px]">
        {details.map((item) => (
          <div key={item.label} className="flex items-baseline justify-between gap-2">
            <dt className="text-muted-foreground">{item.label}</dt>
            <dd className={`num ${item.bad ? "text-negative-text" : "text-foreground"}`}>{item.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="tech-card min-w-0 overflow-hidden">
      <h2 className="px-4 pb-2 pt-3.5 text-[15px] font-bold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

interface ActivityRow {
  key: string;
  title: string;
  detail?: string;
  status?: { tone: Tone; label: string };
  time: string | null;
}

function ActivityPanel({ title, rows }: { title: string; rows: ActivityRow[] }) {
  const { t } = useI18n();
  return (
    <Panel title={title}>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-[13px] text-muted-foreground">{t("暂无数据")}</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-foreground">{row.title}</p>
                {row.detail && (
                  <p className="truncate text-[12px] text-muted-foreground">{row.detail}</p>
                )}
              </div>
              {row.status && <Status tone={row.status.tone} label={row.status.label} />}
              <span className="num shrink-0 text-[12px] text-muted-foreground">{formatTime(row.time)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

type AdminTab = "overview" | "insights" | "users" | "activity";

/**
 * 运营后台：总览 / 数据分析 / 用户管理 / 最近动态 四个标签页。
 *
 * 配色与明暗跟随前台（`PaletteProvider` 写在 `<html>` 上），后台不再有自己的外观设置；
 * 要改就用右上角同一个头像菜单。
 */
export default function AdminDashboard({ data }: { data: AdminOverview }) {
  const { t } = useI18n();
  const router = useRouter();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [refreshing, startRefresh] = useTransition();

  const { health, config, counts, recent, viewer } = data;
  const cronAge = health.cronLastRunAgeMinutes;
  const failures = counts.jobFailures24h;

  const services = [
    { label: t("认证服务"), ok: health.authReachable, detail: null },
    {
      label: t("数据库"),
      ok: health.databaseReachable,
      detail: health.databaseLatencyMs === null ? null : `${t("延迟")} ${health.databaseLatencyMs} ms`,
    },
    {
      label: t("定时任务"),
      ok: cronAge === null ? null : cronAge <= 30,
      detail: cronAge === null ? null : `${t("上次运行")} ${cronAge} ${t("分钟前")}`,
    },
  ];

  const configItems = [
    { label: t("登录功能"), ok: config.authEnabled },
    { label: t("Supabase 配置"), ok: config.supabaseConfigured },
    { label: t("服务端密钥"), ok: config.serviceRoleConfigured },
    { label: t("人机验证"), ok: config.turnstileEnabled },
    { label: t("邮件发送"), ok: config.emailConfigured },
  ];

  const tabs: Array<{ key: AdminTab; label: string }> = [
    { key: "overview", label: t("总览") },
    { key: "insights", label: t("数据分析") },
    { key: "users", label: t("用户管理") },
    { key: "activity", label: t("最近动态") },
  ];

  return (
    <div className="tech-page min-h-screen bg-background">
      <header className="tech-header sticky top-0 z-40">
        <div className="mx-auto flex max-w-[1200px] items-center gap-3 px-4 py-2.5 lg:px-6">
          <span className="flex min-w-0 items-center gap-2 text-foreground">
            <BrandMark size={28} />
            <span className="hidden text-[17px] font-bold tracking-tight sm:inline">TideWhale</span>
            <span className="truncate text-[14px] text-muted-foreground">{t("后台管理")}</span>
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-2.5">
            <Link href="/" className="tech-btn-primary h-9 px-3.5 text-[13.5px]">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M19 12H5M11 6l-6 6 6 6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {t("返回前台")}
            </Link>
            <AuthMenu />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 pb-28 pt-6 lg:px-6 lg:pb-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[24px] font-bold leading-tight tracking-tight text-foreground">
              {t("运营后台")}
            </h1>
            <p className="mt-1.5 text-[13px] text-muted-foreground">
              {t(roleLabelKey(viewer.role))}
              {!viewer.canManage && ` · ${t("只读模式")}`}
              {" · "}
              {t("最后更新")} <span className="num">{formatTime(data.time)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => startRefresh(() => router.refresh())}
            disabled={refreshing}
            className="tech-btn h-9 px-3.5 text-[13px]"
          >
            {refreshing ? t("刷新中…") : t("刷新")}
          </button>
        </div>

        <div role="tablist" aria-label={t("后台管理")} className="mb-5 mt-5 flex gap-4 border-b sm:gap-5 border-border">
          {tabs.map((item) => (
            <button
              key={item.key}
              id={`admin-tab-${item.key}`}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              aria-controls="admin-panel"
              onClick={() => setTab(item.key)}
              className={`-mb-px h-10 whitespace-nowrap border-b-2 text-[14px] font-medium transition-colors ${
                tab === item.key
                  ? "border-accent text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {data.error && (
          <p className="mb-4 rounded-lg bg-negative-soft px-4 py-2.5 text-[13px] text-negative-text">
            {data.error}
          </p>
        )}

        <div id="admin-panel" role="tabpanel" aria-labelledby={`admin-tab-${tab}`}>
          {tab === "overview" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard
                  label={t("用户")}
                  value={counts.users}
                  details={[
                    { label: t("工作区"), value: formatCount(counts.workspaces) },
                    { label: t("成员"), value: formatCount(counts.members) },
                    { label: t("待接受邀请"), value: formatCount(counts.pendingInvites) },
                  ]}
                />
                <StatCard
                  label={t("活跃提醒")}
                  value={counts.alertsActive}
                  details={[{ label: t("24 小时触发"), value: formatCount(counts.alertEvents24h) }]}
                />
                <StatCard
                  label={t("有效分享")}
                  value={counts.shareLinksActive}
                  details={[{ label: t("分享链接"), value: formatCount(counts.shareLinks) }]}
                />
                <StatCard
                  label={t("24 小时 Cron")}
                  value={counts.jobRuns24h}
                  details={[
                    {
                      label: t("失败"),
                      value:
                        failures && counts.jobRuns24h
                          ? `${formatCount(failures)} (${Math.round((failures / counts.jobRuns24h) * 100)}%)`
                          : formatCount(failures),
                      bad: Boolean(failures),
                    },
                  ]}
                />
              </div>

              <div className="grid items-start gap-4 lg:grid-cols-2">
                <Panel title={t("服务状态")}>
                  <ul className="divide-y divide-border border-t border-border">
                    {services.map((item) => (
                      <li key={item.label} className="flex min-h-12 items-center gap-3 px-4 py-2">
                        <span className="flex-1 text-[13.5px] text-foreground">{item.label}</span>
                        {item.detail && (
                          <span className="num text-[12px] text-muted-foreground">{item.detail}</span>
                        )}
                        <Status
                          tone={toTone(item.ok)}
                          label={item.ok === null ? t("未探测") : item.ok ? t("正常") : t("异常")}
                        />
                      </li>
                    ))}
                  </ul>
                  <a
                    href="/api/health"
                    target="_blank"
                    rel="noreferrer noopener"
                    title={t("运维排障用：返回服务与数据库的自检结果")}
                    className="block border-t border-border px-4 py-2.5 text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t("健康自检（JSON）")} ↗
                  </a>
                </Panel>

                <Panel title={t("配置")}>
                  <ul className="divide-y divide-border border-t border-border">
                    {configItems.map((item) => (
                      <li key={item.label} className="flex items-center justify-between gap-3 px-4 py-2">
                        <span className="text-[13.5px] text-foreground">{item.label}</span>
                        <Status
                          tone={item.ok ? "ok" : "idle"}
                          label={item.ok ? t("已启用") : t("未启用")}
                        />
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
            </div>
          )}

          {tab === "insights" && <AdminInsights refreshKey={data.time} />}

          {tab === "users" && (
            <UserDirectory canManage={viewer.canManage} viewerEmail={viewer.email} />
          )}

          {tab === "activity" && (
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <ActivityPanel
                title={t("最近审计")}
                rows={recent.audit.map((row, index) => ({
                  key: `${row.createdAt}-${index}`,
                  title: row.action,
                  detail:
                    row.actorEmail ||
                    (typeof row.metadata.email === "string" ? row.metadata.email : undefined),
                  time: row.createdAt,
                }))}
              />
              <ActivityPanel
                title={t("最近任务")}
                rows={recent.jobs.map((row, index) => ({
                  key: `${row.startedAt}-${index}`,
                  title: row.job,
                  status: {
                    tone: row.status === "ok" ? "ok" : row.status === "running" ? "idle" : "bad",
                    label: row.status,
                  },
                  time: row.startedAt,
                }))}
              />
              <ActivityPanel
                title={t("最近注册")}
                rows={recent.users.map((row, index) => ({
                  key: `${row.email}-${index}`,
                  title: row.displayName || row.email,
                  detail: row.displayName ? row.email : undefined,
                  time: row.createdAt,
                }))}
              />
              <ActivityPanel
                title={t("最近分享")}
                rows={recent.shares.map((row) => {
                  const expired = Boolean(row.expiresAt) && Date.parse(row.expiresAt!) <= Date.now();
                  return {
                    key: row.id,
                    title: row.resourceType,
                    detail: `${row.viewCount} ${t("次浏览")}`,
                    status: row.revokedAt
                      ? { tone: "idle" as const, label: t("已撤销") }
                      : expired
                        ? { tone: "idle" as const, label: t("已过期") }
                        : { tone: "ok" as const, label: t("有效") },
                    time: row.createdAt,
                  };
                })}
              />
            </div>
          )}
        </div>

        <p className="mt-6 text-[12px] text-muted-foreground">
          {t("数据来自 service role，只展示汇总与最近记录，不含任何密钥")}
        </p>
        {/* 强免责声明：后台也照常显示，避免「只在主站提示」 */}
        <div className="mt-3">
          <DisclaimerNotice variant="plain" />
        </div>
      </main>
    </div>
  );
}
