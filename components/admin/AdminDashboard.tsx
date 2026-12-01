"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import AdminAppearance, { type AdminSyncState } from "@/components/admin/AdminAppearance";
import UserDirectory from "@/components/admin/UserDirectory";
import { useI18n } from "@/lib/i18n";
import {
  EMPTY_PALETTE_SET,
  buildAdminThemeVars,
  readAdminAppearance,
  resolvePalette,
  writeAdminAppearance,
  type AdminAppearanceRecord,
  type AdminPaletteSet,
  type AdminTheme,
} from "@/lib/admin-appearance";
import { roleLabelKey } from "@/lib/platform-roles";
import {
  pickNewerSection,
  sanitizeSettingsData,
  type CloudSettingsPayload,
  type SettingsSection,
} from "@/lib/user-settings";
import type { AdminOverview } from "@/lib/admin-data";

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
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Link
            href={reason === "login" ? "/login?next=/admin" : "/"}
            className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90"
          >
            {reason === "login" ? t("去登录") : t("回到首页")}
          </Link>
          {reason === "login" && (
            <Link
              href="/"
              className="inline-flex h-9 items-center rounded-lg border border-border px-4 text-[12.5px] font-medium text-foreground transition-colors hover:border-accent/40 hover:text-accent"
            >
              {t("回到首页")}
            </Link>
          )}
        </div>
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
  const [appearance, setAppearance] = useState<AdminAppearanceRecord | null>(null);
  const [syncState, setSyncState] = useState<AdminSyncState>("unknown");
  const [theme, setTheme] = useState<AdminTheme>("light");

  const recordRef = useRef<AdminAppearanceRecord | null>(null);
  const versionRef = useRef(0);
  const readyRef = useRef(false);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  /** 云端那份更新 → 落到本地（顺带写回 localStorage）。 */
  const applyRemoteAppearance = useCallback((section: SettingsSection<AdminPaletteSet>) => {
    const record: AdminAppearanceRecord = { updatedAt: section.updatedAt, set: section.value };
    recordRef.current = record;
    setAppearance(record);
    if (typeof window !== "undefined") writeAdminAppearance(window.localStorage, record);
  }, []);

  /**
   * 上行到账号设置（`/api/me/settings` 的 appearance 分区）。
   * 单飞 + while 循环：连点几次只会有一次请求在跑，最后一次状态一定会写上去。
   */
  const flushAppearance = useCallback(async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    let retries = 0;
    try {
      while (dirtyRef.current) {
        dirtyRef.current = false;
        const record = recordRef.current;
        if (!record) break;

        const response = await fetch("/api/me/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sections: { appearance: { updatedAt: record.updatedAt, value: record.set } },
            expectedVersion: versionRef.current,
          }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          settings?: CloudSettingsPayload | null;
        };

        if (response.ok && payload.settings) {
          versionRef.current = payload.settings.version;
          setSyncState("cloud");
          continue;
        }

        // 版本冲突：谁新听谁的。云端那份更新 → 以云端为准；
        // 只是别的分区（如图表设置）抢先占了版本号 → 拿新版本号重试一次，别丢掉刚改的颜色
        if (response.status === 409 && payload.settings) {
          versionRef.current = payload.settings.version;
          const remote = sanitizeSettingsData(payload.settings.data).appearance;
          const current = recordRef.current;
          if (remote && current && remote.updatedAt > current.updatedAt) {
            applyRemoteAppearance(remote);
            setSyncState("cloud");
            break;
          }
          if (retries < 2) {
            retries += 1;
            dirtyRef.current = true;
            continue;
          }
          setSyncState("local");
          break;
        }

        // 501（迁移未应用）/ 404（认证未启用）/ 网络异常：静默降级为「仅本机」
        setSyncState("local");
        break;
      }
    } catch {
      setSyncState("local");
    } finally {
      savingRef.current = false;
    }
  }, [applyRemoteAppearance]);

  /** 面板改了一个作用域：先落本地（立即生效），再防抖上行。 */
  const changeAppearance = useCallback(
    (next: AdminPaletteSet) => {
      const record: AdminAppearanceRecord = { updatedAt: Date.now(), set: next };
      recordRef.current = record;
      setAppearance(record);
      if (typeof window !== "undefined") writeAdminAppearance(window.localStorage, record);

      if (!readyRef.current) return;
      dirtyRef.current = true;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void flushAppearance();
      }, 800);
    },
    [flushAppearance],
  );

  // 首帧不输出配色（与 SSR 一致）：挂载后先读本地，再问一次云端，按 updatedAt 取新的
  useEffect(() => {
    const storage = typeof window === "undefined" ? null : window.localStorage;
    const local = readAdminAppearance(storage);
    if (local) {
      recordRef.current = local;
      setAppearance(local);
    }

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/me/settings", { cache: "no-store" });
        if (cancelled) return;

        const payload = (await response.json().catch(() => ({}))) as {
          settings?: CloudSettingsPayload | null;
        };
        if (!response.ok || !payload.settings) {
          setSyncState("local");
          return;
        }

        versionRef.current = payload.settings.version;
        const remote = sanitizeSettingsData(payload.settings.data).appearance;
        // 用 ref 而不是闭包里的 local：等待期间用户可能已经又改过一次
        const current = recordRef.current;
        const winner = pickNewerSection(
          current ? { updatedAt: current.updatedAt, value: current.set } : undefined,
          remote,
        );

        readyRef.current = true;
        setSyncState("cloud");

        if (winner === "remote" && remote) {
          applyRemoteAppearance(remote);
          return;
        }
        if (winner === "local" && current) {
          dirtyRef.current = true;
          void flushAppearance();
        }
      } catch {
        if (!cancelled) setSyncState("local");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyRemoteAppearance, flushAppearance]);

  // 卸载时清掉待发的防抖请求
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  // 明暗可能由 ThemeToggle 切换：观察 <html class="dark"> 同步本地状态，
  // 供「首次选色时以站点配色为底」与「亮/暗两套配色切换」使用
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setTheme(root.classList.contains("dark") ? "dark" : "light");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  // 亮/暗各一套时，切主题这里会自动取到对应那套
  const paletteSet = appearance?.set ?? EMPTY_PALETTE_SET;
  const palette = resolvePalette(paletteSet, theme);
  const themeVars = palette ? buildAdminThemeVars(palette) : undefined;

  function refresh() {
    setRefreshing(true);
    router.refresh();
    window.setTimeout(() => setRefreshing(false), 800);
  }

  const { health, config, counts, recent, viewer } = data;
  const cronOk = health.cronLastRunAgeMinutes === null ? null : health.cronLastRunAgeMinutes <= 30;

  return (
    <div
      style={themeVars}
      className="relative mx-auto w-full max-w-[1200px] px-4 py-6"
    >
      {/* 底色铺满视口：CSS 变量挂在根节点上，整页背景才会跟着变 */}
      <div aria-hidden className="pointer-events-none fixed inset-0 -z-10" style={{ background: "var(--background)" }} />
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
              {t(roleLabelKey(viewer.role))}
            </span>
            {!viewer.canManage && (
              <span className="rounded bg-muted px-1 text-[9.5px]">{t("只读模式")}</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminAppearance
            set={paletteSet}
            theme={theme}
            onChange={changeAppearance}
            syncState={syncState}
          />
          <Link
            href="/"
            className="inline-flex h-8 items-center rounded-lg bg-accent px-3 text-[11.5px] font-medium text-white transition-opacity hover:opacity-90"
          >
            ← {t("回到首页")}
          </Link>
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


      <UserDirectory canManage={viewer.canManage} viewerEmail={viewer.email} />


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

