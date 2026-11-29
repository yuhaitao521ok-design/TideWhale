"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { AdminUser } from "@/lib/admin-users";
import { useI18n } from "@/lib/i18n";

interface UsersPage {
  users: AdminUser[];
  total: number | null;
  page: number;
  pageSize: number;
}

function roleLabel(role: string, t: (key: string) => string): string {
  if (role === "super_admin") return t("超级管理员");
  if (role === "admin") return t("管理员");
  if (role === "vip1") return t("VIP 1");
  if (role === "vip2") return t("VIP 2");
  if (role === "vip3") return t("VIP 3");
  return t("普通用户");
}

/**
 * User directory merged with role management:
 * fuzzy search by email / display name, per-row role change and ban/unban.
 * Every mutation is server-guarded to super admins; `canManage` only hides UI.
 */
export default function UserDirectory({
  canManage,
  viewerEmail,
}: {
  canManage: boolean;
  viewerEmail: string;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<UsersPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** 正在填写封禁原因的那一行（点「封禁」后展开，不再用 window.confirm 弹窗） */
  const [banDraft, setBanDraft] = useState<{ userId: string; reason: string } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (debounced) params.set("q", debounced);
      const response = await fetch(`/api/admin/users?${params.toString()}`, {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as UsersPage & {
        error?: string;
      };
      if (!response.ok) {
        setError(payload.error || t("读取失败"));
        return;
      }
      setData({
        users: Array.isArray(payload.users) ? payload.users : [],
        total: typeof payload.total === "number" ? payload.total : null,
        page: payload.page ?? page,
        pageSize: payload.pageSize ?? 20,
      });
    } catch {
      setError(t("读取失败"));
    } finally {
      setLoading(false);
    }
  }, [debounced, page, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const pages = useMemo(() => {
    if (!data?.total) return 1;
    return Math.max(1, Math.ceil(data.total / data.pageSize));
  }, [data]);

  async function mutate(userId: string, request: () => Promise<Response>, fallback: string) {
    setBusyId(userId);
    setError(null);
    try {
      const response = await request();
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(payload.error || fallback);
        return;
      }
      await load();
    } catch {
      setError(fallback);
    } finally {
      setBusyId(null);
    }
  }

  function setRole(user: AdminUser, role: string) {
    void mutate(
      user.userId,
      () =>
        role === "none"
          ? fetch(`/api/admin/roles?userId=${encodeURIComponent(user.userId)}`, {
              method: "DELETE",
            })
          : fetch("/api/admin/roles", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ userId: user.userId, role }),
            }),
      t("权限保存失败"),
    );
  }

  function toggleBan(user: AdminUser) {
    // 封禁：先展开原因输入（可留空），确认后才发请求
    if (!user.banned) {
      setBanDraft({ userId: user.userId, reason: "" });
      return;
    }
    if (!window.confirm(`${t("解封")} ${user.email} ?`)) return;
    void mutate(
      user.userId,
      () =>
        fetch(`/api/admin/users/ban?userId=${encodeURIComponent(user.userId)}`, {
          method: "DELETE",
        }),
      t("解封失败"),
    );
  }

  function submitBan(user: AdminUser) {
    const reason = (banDraft?.userId === user.userId ? banDraft.reason : "").trim().slice(0, 200);
    setBanDraft(null);
    void mutate(
      user.userId,
      () =>
        fetch("/api/admin/users/ban", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: user.userId, reason }),
        }),
      t("封禁失败"),
    );
  }

  return (
    <section className="mb-4 rounded-xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3.5 py-2">
        <h2 className="text-[12.5px] font-medium text-foreground">
          {t("用户管理")}
          {typeof data?.total === "number" && (
            <span className="num ml-1.5 text-[10.5px] font-normal text-muted-foreground">
              {data.total}
            </span>
          )}
        </h2>
        <span className="text-[10px] text-muted-foreground">
          {canManage ? t("可授权 / 封禁") : t("只读模式")}
        </span>
      </header>

      <div className="border-b border-border px-3.5 py-2">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("搜索邮箱或昵称")}
          aria-label={t("搜索邮箱或昵称")}
          className="h-7 w-full rounded-md border border-border bg-background px-2 text-[11.5px] text-foreground outline-none focus:border-accent/60"
        />
      </div>

      {error && (
        <p className="border-b border-border bg-negative-soft px-3.5 py-1.5 text-[11px] text-negative-text">
          {error}
        </p>
      )}

      {loading && !data ? (
        <p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">{t("加载中")}…</p>
      ) : (data?.users.length ?? 0) === 0 ? (
        <p className="px-3.5 py-3 text-[11.5px] text-muted-foreground">
          {debounced ? t("没有匹配的用户") : t("暂无数据")}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {data?.users.map((user) => (
            <li key={user.userId} className="flex flex-wrap items-center gap-2 px-3.5 py-1.5">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 truncate text-[11.5px] text-foreground/90">
                  {user.displayName || user.email.split("@")[0]}
                  {user.email === viewerEmail && (
                    <span className="rounded bg-accent-soft px-1 text-[9px] text-accent">
                      {t("你")}
                    </span>
                  )}
                  {user.role !== "user" && (
                    <span className="rounded bg-muted px-1 text-[9px] text-muted-foreground">
                      {roleLabel(user.role, t)}
                    </span>
                  )}
                  {user.banned && (
                    <span className="rounded bg-negative-soft px-1 text-[9px] text-negative-text">
                      {t("已封禁")}
                    </span>
                  )}
                  {user.banned && user.banReason && (
                    <span
                      className="max-w-[40ch] truncate text-[9px] text-muted-foreground"
                      title={user.banReason}
                    >
                      · {user.banReason}
                    </span>
                  )}
                </p>
                <p className="truncate text-[10px] text-muted-foreground">{user.email}</p>
              </div>

              {canManage && user.role !== "super_admin" && user.email !== viewerEmail ? (
                <>
                  <select
                    value={user.role === "user" ? "none" : user.role}
                    onChange={(event) => setRole(user, event.target.value)}
                    disabled={busyId === user.userId}
                    aria-label={t("角色")}
                    className="h-6 shrink-0 rounded-md border border-border bg-background px-1 text-[10.5px] text-foreground outline-none"
                  >
                    <option value="none">{t("普通用户")}</option>
                    <option value="admin">{t("管理员")}</option>
                    <option value="vip1">{t("VIP 1")}</option>
                    <option value="vip2">{t("VIP 2")}</option>
                    <option value="vip3">{t("VIP 3")}</option>
                  </select>
                  {banDraft?.userId === user.userId ? (
                    <span className="flex shrink-0 items-center gap-1">
                      <input
                        value={banDraft.reason}
                        onChange={(event) =>
                          setBanDraft({ userId: user.userId, reason: event.target.value })
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter") submitBan(user);
                          if (event.key === "Escape") setBanDraft(null);
                        }}
                        maxLength={200}
                        autoFocus
                        aria-label={t("封禁原因")}
                        placeholder={t("封禁原因（可留空）")}
                        className="h-6 w-36 rounded-md border border-border bg-background px-1.5 text-[10.5px] text-foreground outline-none focus:border-accent/60"
                      />
                      <button
                        type="button"
                        onClick={() => submitBan(user)}
                        disabled={busyId === user.userId}
                        className="rounded px-1.5 text-[10.5px] font-medium text-negative-text transition-colors hover:bg-hover disabled:opacity-50"
                      >
                        {t("确认封禁")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBanDraft(null)}
                        className="rounded px-1.5 text-[10.5px] text-muted-foreground transition-colors hover:bg-hover"
                      >
                        {t("取消")}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleBan(user)}
                      disabled={busyId === user.userId}
                      className={`shrink-0 rounded px-1.5 text-[10.5px] transition-colors hover:bg-hover disabled:opacity-50 ${
                        user.banned ? "text-positive-text" : "text-negative-text"
                      }`}
                    >
                      {user.banned ? t("解封") : t("封禁")}
                    </button>
                  )}
                </>
              ) : (
                <span className="shrink-0 text-[10.5px] text-muted-foreground">
                  {roleLabel(user.role, t)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center justify-between border-t border-border px-3.5 py-1.5">
        <span className="num text-[10px] text-muted-foreground">
          {data?.page ?? page} / {pages}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            disabled={page <= 1 || loading}
            className="h-6 rounded-md border border-border px-2 text-[10.5px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
          >
            {t("上一页")}
          </button>
          <button
            type="button"
            onClick={() => setPage((prev) => Math.min(pages, prev + 1))}
            disabled={page >= pages || loading}
            className="h-6 rounded-md border border-border px-2 text-[10.5px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
          >
            {t("下一页")}
          </button>
        </div>
      </div>
    </section>
  );
}

