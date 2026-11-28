"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { AdminOverview } from "@/lib/admin-data";
import { useI18n } from "@/lib/i18n";

function formatTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

function StatusPill({ ok, label }: { ok: boolean | null; label: string }) {
  const tone =
    ok === null
      ? "border-border bg-muted/50 text-muted-foreground"
      : ok
        ? "border-border bg-positive-soft text-positive-text"
        : "border-border bg-negative-soft text-negative-text";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] ${tone}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function roleLabel(role: string, t: (key: string) => string): string {
  if (role === "super_admin") return t("超级管理员");
  if (role === "admin") return t("管理员");
  if (role === "vip1") return t("VIP 1");
  if (role === "vip2") return t("VIP 2");
  if (role === "vip3") return t("VIP 3");
  return t("普通用户");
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
        <p className="text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
          {t("运营后台")}
        </p>
        <h1 className="mt-1 text-[18px] font-semibold text-foreground">
          {reason === "login" ? t("请先登录") : t("你没有权限访问这个页面")}
        </h1>
        {email && (
          <p className="mt-1 text-[12px] text-muted-foreground">
            {t("当前账号")}：{email}
          </p>
        )}
        <Link
          href={reason === "login" ? "/login?next=/admin" : "/"}
          className="mt-4 inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90"
        >
          {reason === "login" ? t("去登录") : t("回到首页")}
        </Link>
      </div>
    </div>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-3 py-2.5">
      <p className="text-[10.5px] text-muted-foreground">{label}</p>
      <p className="num mt-0.5 text-[17px] font-medium leading-6 text-foreground">{value}</p>
      {hint && <p className="text-[9.5px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function AdminDashboard({ data }: { data: AdminOverview }) {
  const { t } = useI18n();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  function refresh() {
    setRefreshing(true);
    router.refresh();
    window.setTimeout(() => setRefreshing(false), 800);
  }

  const { health, config, counts, recent, viewer, platform } = data;
  const cronOk = health.cronLastRunAgeMinutes === null ? null : health.cronLastRunAgeMinutes <= 30;

  const [grantEmail, setGrantEmail] = useState("");
  const [grantRoleValue, setGrantRoleValue] = useState<"admin" | "vip1" | "vip2" | "vip3">("admin");
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);

  async function grantRole() {
    if (!grantEmail.trim()) return;
    setRoleBusy(true);
    setRoleError(null);
    try {
      const response = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: grantEmail.trim(), role: grantRoleValue }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setRoleError(payload.error || t("权限保存失败"));
        return;
      }
      setGrantEmail("");
      router.refresh();
    } catch {
      setRoleError(t("权限保存失败"));
    } finally {
      setRoleBusy(false);
    }
  }

  async function revokeRole(userId: string) {
    setRoleBusy(true);
    setRoleError(null);
    try {
      const response = await fetch(
        `/api/admin/roles?userId=${encodeURIComponent(userId)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setRoleError(payload.error || t("权限撤销失败"));
        return;
      }
      router.refresh();
    } catch {
      setRoleError(t("权限撤销失败"));
    } finally {
      setRoleBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-6">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
            {t("运营后台")}
          </p>
          <h1 className="mt-0.5 text-[20px] font-semibold leading-tight text-foreground">
            {t("安全与健康")}
          </h1>
          <p className="num mt-1 text-[11px] text-muted-foreground">{formatTime(data.time)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
            <span className="truncate">{viewer.email}</span>
            <span className="rounded bg-muted px-1 text-[9.5px]">
              {roleLabel(viewer.role, t)}
            </span>
            {!viewer.canManage && (
              <span className="rounded bg-muted px-1 text-[9.5px]">{t("只读模式")}</span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/api/health"
            className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-[11.5px] text-muted-foreground transition-colors hover:border-accent/40 hover:text-accent"
          >
            {t("公开健康接口")}
          </Link>
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex h-8 items-center rounded-lg bg-foreground px-3 text-[11.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {refreshing ? t("刷新中…") : t("刷新")}
          </button>
        </div>
      </header>

      {data.error && (
        <p className="mb-4 rounded-lg border border-border bg-negative-soft px-3 py-2 text-[12px] text-negative-text">
          {data.error}
        </p>
      )}

      <section className="mb-4">
        <h2 className="mb-1.5 text-[12.5px] font-medium text-foreground">{t("服务状态")}</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-card px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11.5px] text-foreground/85">{t("认证服务")}</p>
              <StatusPill
                ok={health.authReachable}
                label={
                  health.authReachable === null
                    ? t("未探测")
                    : health.authReachable
                      ? t("正常")
                      : t("异常")
                }
              />
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11.5px] text-foreground/85">{t("数据库")}</p>
              <StatusPill
                ok={health.databaseReachable}
                label={
                  health.databaseReachable === null
                    ? t("未探测")
                    : health.databaseReachable
                      ? t("正常")
                      : t("异常")
                }
              />
            </div>
            <p className="num mt-1 text-[10px] text-muted-foreground">
              {t("延迟")} {health.databaseLatencyMs === null ? "—" : `${health.databaseLatencyMs} ms`}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11.5px] text-foreground/85">{t("定时任务")}</p>
              <StatusPill
                ok={cronOk}
                label={
                  health.cronLastRunAgeMinutes === null
                    ? t("未探测")
                    : cronOk
                      ? t("正常")
                      : t("异常")
                }
              />
            </div>
            <p className="num mt-1 text-[10px] text-muted-foreground">
              {health.cronLastRunAgeMinutes === null
                ? "—"
                : `${t("上次运行")} ${health.cronLastRunAgeMinutes} ${t("分钟前")}`}
            </p>
          </div>
        </div>
      </section>


      <section className="mb-4">
        <h2 className="mb-1.5 text-[12.5px] font-medium text-foreground">{t("配置")}</h2>
        <div className="flex flex-wrap gap-1.5">
          {[
            { label: t("登录功能"), ok: config.authEnabled },
            { label: t("Supabase 配置"), ok: config.supabaseConfigured },
            { label: t("服务端密钥"), ok: config.serviceRoleConfigured },
            { label: t("人机验证"), ok: config.turnstileEnabled },
            { label: t("邮件发送"), ok: config.emailConfigured },
          ].map((item) => (
            <span
              key={item.label}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-[10.5px] text-foreground/80"
            >
              {item.label}
              <span className={item.ok ? "text-positive-text" : "text-muted-foreground"}>
                {item.ok ? t("已启用") : t("未启用")}
              </span>
            </span>
          ))}
        </div>
      </section>

      <section className="mb-4">
        <h2 className="mb-1.5 text-[12.5px] font-medium text-foreground">{t("数据总览")}</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard label={t("用户")} value={String(counts.users ?? "—")} />
          <StatCard label={t("工作区")} value={String(counts.workspaces ?? "—")} />
          <StatCard label={t("成员")} value={String(counts.members ?? "—")} />
          <StatCard label={t("待接受邀请")} value={String(counts.pendingInvites ?? "—")} />
          <StatCard label={t("活跃提醒")} value={String(counts.alertsActive ?? "—")} />
          <StatCard
            label={t("24 小时触发")}
            value={String(counts.alertEvents24h ?? "—")}
            hint={t("提醒事件")}
          />
          <StatCard label={t("分享链接")} value={String(counts.shareLinks ?? "—")} />
          <StatCard
            label={t("有效分享")}
            value={String(counts.shareLinksActive ?? "—")}
            hint={t("未撤销且未过期")}
          />
          <StatCard
            label={t("24 小时 Cron")}
            value={String(counts.jobRuns24h ?? "—")}
            hint={t("运行次数")}
          />
          <StatCard
            label={t("失败（24 小时）")}
            value={String(counts.jobFailures24h ?? "—")}
            hint={
              counts.jobRuns24h && counts.jobFailures24h !== null
                ? `${Math.round((counts.jobFailures24h / counts.jobRuns24h) * 100)}%`
                : t("error / partial")
            }
          />
        </div>
      </section>


      <section className="mb-4 rounded-xl border border-border bg-card">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-2">
          <h2 className="text-[12.5px] font-medium text-foreground">{t("权限管理")}</h2>
          <span className="text-[10px] text-muted-foreground">
            {viewer.canManage
              ? t("超级管理员可授权 / 撤销")
              : t("只有超级管理员可以修改权限")}
          </span>
        </header>

        {viewer.canManage && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-3.5 py-2">
            <input
              type="email"
              value={grantEmail}
              onChange={(event) => setGrantEmail(event.target.value)}
              placeholder={t("邮箱")}
              aria-label={t("邮箱")}
              className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-[11.5px] text-foreground outline-none"
            />
            <select
              value={grantRoleValue}
              onChange={(event) =>
                setGrantRoleValue(event.target.value as "admin" | "vip1" | "vip2" | "vip3")
              }
              aria-label={t("角色")}
              className="h-7 rounded-md border border-border bg-background px-1.5 text-[11px] text-foreground outline-none"
            >
              <option value="admin">{t("管理员")}</option>
              <option value="vip1">{t("VIP 1")}</option>
              <option value="vip2">{t("VIP 2")}</option>
              <option value="vip3">{t("VIP 3")}</option>
            </select>
            <button
              type="button"
              onClick={() => void grantRole()}
              disabled={roleBusy || !grantEmail.trim()}
              className="h-7 rounded-md bg-foreground px-2.5 text-[11px] font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {t("授权")}
            </button>
          </div>
        )}

        {roleError && (
          <p className="border-b border-border bg-negative-soft px-3.5 py-1.5 text-[11px] text-negative-text">
            {roleError}
          </p>
        )}

        {platform.length === 0 ? (
          <p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("暂无数据")}</p>
        ) : (
          <ul className="divide-y divide-border">
            {platform.map((member) => (
              <li
                key={member.userId}
                className="flex flex-wrap items-center gap-2 px-3.5 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-foreground/85">
                  {member.email}
                  {member.email === viewer.email && (
                    <span className="ml-1.5 rounded bg-accent-soft px-1 text-[9px] text-accent">
                      {t("你")}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-[10.5px] text-muted-foreground">
                  {roleLabel(member.role, t)}
                </span>
                <span className="num shrink-0 text-[10px] text-muted-foreground">
                  {formatTime(member.grantedAt)}
                </span>
                {viewer.canManage &&
                  member.role !== "super_admin" &&
                  member.email !== viewer.email && (
                    <button
                      type="button"
                      onClick={() => void revokeRole(member.userId)}
                      disabled={roleBusy}
                      className="shrink-0 rounded px-1 text-[10.5px] text-negative-text transition-colors hover:bg-hover disabled:opacity-50"
                    >
                      {t("撤销")}
                    </button>
                  )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card">
          <header className="border-b border-border px-3.5 py-2">
            <h2 className="text-[12.5px] font-medium text-foreground">{t("最近审计")}</h2>
          </header>
          {recent.audit.length === 0 ? (
            <p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("暂无数据")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {recent.audit.map((row, index) => (
                <li key={`${row.createdAt}-${index}`} className="flex flex-wrap items-center gap-2 px-3.5 py-1.5">
                  <span className="text-[11.5px] text-foreground/85">{row.action}</span>
                  <span className="min-w-0 flex-1 truncate text-[10.5px] text-muted-foreground">
                    {row.actorEmail ||
                      (typeof row.metadata.email === "string" ? row.metadata.email : "")}
                  </span>
                  <span className="num shrink-0 text-[10px] text-muted-foreground">
                    {formatTime(row.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card">
          <header className="border-b border-border px-3.5 py-2">
            <h2 className="text-[12.5px] font-medium text-foreground">{t("最近分享")}</h2>
          </header>
          {recent.shares.length === 0 ? (
            <p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("暂无数据")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {recent.shares.map((row) => {
                const status = row.revokedAt
                  ? t("已撤销")
                  : row.expiresAt && Date.parse(row.expiresAt) <= Date.now()
                    ? t("已过期")
                    : t("有效");
                return (
                  <li key={row.id} className="flex flex-wrap items-center gap-2 px-3.5 py-1.5">
                    <span className="text-[11.5px] text-foreground/85">{row.resourceType}</span>
                    <span className="min-w-0 flex-1 truncate text-[10.5px] text-muted-foreground">
                      {row.viewCount} {t("次浏览")}
                    </span>
                    <span
                      className={`shrink-0 text-[10.5px] ${
                        status === t("有效") ? "text-positive-text" : "text-muted-foreground"
                      }`}
                    >
                      {status}
                    </span>
                    <span className="num shrink-0 text-[10px] text-muted-foreground">
                      {formatTime(row.createdAt)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card">
          <header className="border-b border-border px-3.5 py-2">
            <h2 className="text-[12.5px] font-medium text-foreground">{t("最近任务")}</h2>
          </header>
          {recent.jobs.length === 0 ? (
            <p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("暂无数据")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {recent.jobs.map((row, index) => (
                <li key={`${row.startedAt}-${index}`} className="flex items-center gap-2 px-3.5 py-1.5">
                  <span className="text-[11.5px] text-foreground/85">{row.job}</span>
                  <span
                    className={`min-w-0 flex-1 text-[10.5px] ${
                      row.status === "ok"
                        ? "text-positive-text"
                        : row.status === "running"
                          ? "text-muted-foreground"
                          : "text-negative-text"
                    }`}
                  >
                    {row.status}
                  </span>
                  <span className="num shrink-0 text-[10px] text-muted-foreground">
                    {formatTime(row.startedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card">
          <header className="border-b border-border px-3.5 py-2">
            <h2 className="text-[12.5px] font-medium text-foreground">{t("最近注册")}</h2>
          </header>
          {recent.users.length === 0 ? (
            <p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("暂无数据")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {recent.users.map((row, index) => (
                <li key={`${row.email}-${index}`} className="flex items-center gap-2 px-3.5 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-foreground/85">
                    {row.email}
                  </span>
                  <span className="num shrink-0 text-[10px] text-muted-foreground">
                    {formatTime(row.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <p className="mt-4 text-[10px] text-muted-foreground">
        {t("数据来自 service role，只展示汇总与最近记录，不含任何密钥")}
      </p>
    </div>
  );
}

