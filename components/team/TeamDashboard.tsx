"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import PageShell from "@/components/PageShell";
import { useI18n } from "@/lib/i18n";

interface WorkspaceSummary {
  id: string;
  name: string;
  role: string;
  isOwner: boolean;
  memberCount: number;
  personal: boolean;
}

interface TeamMember {
  userId: string;
  role: string;
  joinedAt: string | null;
  displayName: string;
  email: string;
  isOwner: boolean;
  isSelf: boolean;
}

interface TeamInvite {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string | null;
  createdAt: string | null;
}

interface AuditRow {
  id: string;
  action: string;
  actor: string;
  metadata: Record<string, unknown>;
  createdAt: string | null;
}

interface TeamPayload {
  workspace: { id: string; name: string; ownerId: string; isOwner: boolean };
  role: string;
  canManage: boolean;
  members: TeamMember[];
  invites: TeamInvite[];
  audit: AuditRow[];
}

const INVITABLE_ROLES = ["admin", "member", "viewer"] as const;

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

function metadataSummary(metadata: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof metadata.email === "string") parts.push(metadata.email);
  if (typeof metadata.role === "string") parts.push(metadata.role);
  if (typeof metadata.userId === "string") parts.push(`${metadata.userId.slice(0, 8)}…`);
  return parts.join(" · ");
}

/** `/team`: workspace list + members / invites / audit for the selected one. */
export default function TeamDashboard() {
  const { t } = useI18n();

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [workspacesLoading, setWorkspacesLoading] = useState(true);
  const [workspacesError, setWorkspacesError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState("");

  const [team, setTeam] = useState<TeamPayload | null>(null);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<(typeof INVITABLE_ROLES)[number]>("member");
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteSentTo, setInviteSentTo] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);

  const roleLabel = useCallback(
    (role: string) =>
      role === "owner"
        ? t("所有者")
        : role === "admin"
          ? t("管理员")
          : role === "viewer"
            ? t("只读成员")
            : t("成员"),
    [t],
  );

  const actionLabel = useCallback(
    (action: string) =>
      action === "invite.created"
        ? t("创建了邀请")
        : action === "invite.revoked"
          ? t("撤销了邀请")
          : action === "invite.accepted"
            ? t("接受了邀请")
            : action === "member.role_changed"
              ? t("修改了成员角色")
              : action === "member.removed"
                ? t("移除了成员")
                : action,
    [t],
  );

  const loadWorkspaces = useCallback(async () => {
    setWorkspacesLoading(true);
    setWorkspacesError(null);
    try {
      const response = await fetch("/api/me/workspaces", { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as {
        workspaces?: WorkspaceSummary[];
        error?: string;
      };
      if (response.status === 401) {
        setWorkspacesError(t("请先登录，再打开这个链接"));
        return;
      }
      if (!response.ok) {
        setWorkspacesError(data.error || t("读取失败"));
        return;
      }
      const list = Array.isArray(data.workspaces) ? data.workspaces : [];
      setWorkspaces(list);
      setActiveId((current) => {
        if (current && list.some((item) => item.id === current)) return current;
        const shared = list.find((item) => !item.personal);
        return (shared ?? list[0])?.id ?? "";
      });
    } catch {
      setWorkspacesError(t("读取失败"));
    } finally {
      setWorkspacesLoading(false);
    }
  }, [t]);

  const loadTeam = useCallback(
    async (workspaceId: string) => {
      if (!workspaceId) {
        setTeam(null);
        return;
      }
      setTeamLoading(true);
      setTeamError(null);
      setInviteUrl("");
      try {
        const response = await fetch(`/api/workspaces/${workspaceId}/team`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as TeamPayload & { error?: string };
        if (!response.ok) {
          setTeamError(data.error || t("读取失败"));
          setTeam(null);
          return;
        }
        setTeam({
          workspace: data.workspace,
          role: data.role,
          canManage: Boolean(data.canManage),
          members: Array.isArray(data.members) ? data.members : [],
          invites: Array.isArray(data.invites) ? data.invites : [],
          audit: Array.isArray(data.audit) ? data.audit : [],
        });
      } catch {
        setTeamError(t("读取失败"));
        setTeam(null);
      } finally {
        setTeamLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    if (activeId) void loadTeam(activeId);
  }, [activeId, loadTeam]);

  const activeWorkspace = useMemo(
    () => workspaces.find((item) => item.id === activeId) ?? null,
    [activeId, workspaces],
  );

  async function mutate(
    key: string,
    request: () => Promise<Response>,
    fallback: string,
  ): Promise<boolean> {
    setBusyId(key);
    setActionError(null);
    try {
      const response = await request();
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setActionError(data.error || fallback);
        return false;
      }
      if (activeId) await loadTeam(activeId);
      return true;
    } catch {
      setActionError(fallback);
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function changeRole(userId: string, role: string) {
    if (!activeId) return;
    await mutate(
      userId,
      () =>
        fetch(`/api/workspaces/${activeId}/members`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, role }),
        }),
      t("角色更新失败"),
    );
  }

  async function removeMember(userId: string, name: string) {
    if (!activeId) return;
    if (!window.confirm(`${t("确认移除")} ${name || userId} ?`)) return;
    await mutate(
      userId,
      () => fetch(`/api/workspaces/${activeId}/members?userId=${encodeURIComponent(userId)}`, {
        method: "DELETE",
      }),
      t("移除失败"),
    );
  }

  async function createInvite() {
    if (!activeId || !inviteEmail.trim()) return;
    setInviteLoading(true);
    setActionError(null);
    setInviteUrl("");
    setInviteSentTo("");
    try {
      const response = await fetch(`/api/workspaces/${activeId}/invites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        invite?: { url?: string; emailSent?: boolean };
        error?: string;
      };
      if (!response.ok || !data.invite?.url) {
        setActionError(data.error || t("邀请失败"));
        return;
      }
      setInviteUrl(data.invite.url);
      if (data.invite.emailSent) setInviteSentTo(inviteEmail.trim());
      setInviteEmail("");
      await loadTeam(activeId);
    } catch {
      setActionError(t("邀请失败"));
    } finally {
      setInviteLoading(false);
    }
  }

  async function revokeInvite(id: string) {
    if (!activeId) return;
    await mutate(
      id,
      () => fetch(`/api/workspaces/${activeId}/invites?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
      t("撤销失败"),
    );
  }

  async function copyInviteUrl() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      // Clipboard blocked: the read-only input can be copied manually.
    }
  }

  return (
    <PageShell
      title={t("团队")}
      description={t("管理工作区成员、邀请与操作记录")}
      actions={
        <Link
          href="/"
          className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-[12px] text-muted-foreground transition-colors hover:border-accent/40 hover:text-accent"
        >
          {t("回到首页")}
        </Link>
      }
    >
      {workspacesError ? (
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[12.5px] text-negative-text">{workspacesError}</p>
          <Link
            href="/login?next=/team"
            className="mt-2 inline-flex h-8 items-center rounded-lg bg-accent px-3 text-[12px] font-medium text-white"
          >
            {t("去登录")}
          </Link>
        </div>
      ) : workspacesLoading ? (
        <p className="text-[12px] text-muted-foreground">{t("加载中")}…</p>
      ) : workspaces.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-4 text-[12.5px] text-muted-foreground">
          {t("还没有工作区")}
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {workspaces.map((workspace) => (
              <button
                key={workspace.id}
                type="button"
                onClick={() => setActiveId(workspace.id)}
                className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[12px] transition-colors ${
                  workspace.id === activeId
                    ? "border-accent/50 bg-accent-soft text-foreground"
                    : "border-border bg-card text-muted-foreground hover:border-accent/40 hover:text-foreground"
                }`}
              >
                <span className="font-medium">{workspace.name}</span>
                <span className="text-[10px] text-muted-foreground">
                  {roleLabel(workspace.role)} · {workspace.memberCount}
                </span>
                {workspace.personal && (
                  <span className="rounded bg-muted px-1 text-[9.5px] text-muted-foreground">
                    {t("个人")}
                  </span>
                )}
              </button>
            ))}
          </div>

          {actionError && (
            <p className="rounded-lg border border-border bg-negative-soft px-3 py-2 text-[12px] text-negative-text">
              {actionError}
            </p>
          )}


          {teamError ? (
            <p className="rounded-lg border border-border bg-card px-3 py-2 text-[12.5px] text-negative-text">
              {teamError}
            </p>
          ) : teamLoading && !team ? (
            <p className="text-[12px] text-muted-foreground">{t("加载中")}…</p>
          ) : team ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-border bg-card">
                <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
                  <h2 className="text-[13px] font-medium text-foreground">
                    {t("成员")}{" "}
                    <span className="num text-[11px] text-muted-foreground">
                      {team.members.length}
                    </span>
                  </h2>
                  <span className="text-[10.5px] text-muted-foreground">
                    {team.canManage ? t("可管理") : t("只读")}
                  </span>
                </header>
                <ul className="divide-y divide-border">
                  {team.members.map((member) => (
                    <li
                      key={member.userId}
                      className="flex flex-wrap items-center gap-2 px-4 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-[12.5px] text-foreground">
                          {member.displayName || member.userId.slice(0, 8)}
                          {member.isSelf && (
                            <span className="rounded bg-accent-soft px-1 text-[9.5px] text-accent">
                              {t("你")}
                            </span>
                          )}
                          {member.isOwner && (
                            <span className="rounded bg-muted px-1 text-[9.5px] text-muted-foreground">
                              {t("所有者")}
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {member.email || "—"}
                        </p>
                      </div>

                      {team.canManage && !member.isOwner ? (
                        <select
                          value={member.role}
                          onChange={(event) => void changeRole(member.userId, event.target.value)}
                          disabled={busyId === member.userId}
                          aria-label={t("角色")}
                          className="h-7 rounded-md border border-border bg-background px-1.5 text-[11.5px] text-foreground outline-none"
                        >
                          <option value="admin">{t("管理员")}</option>
                          <option value="member">{t("成员")}</option>
                          <option value="viewer">{t("只读成员")}</option>
                        </select>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          {roleLabel(member.role)}
                        </span>
                      )}

                      {team.canManage && !member.isOwner && (
                        <button
                          type="button"
                          onClick={() => void removeMember(member.userId, member.displayName)}
                          disabled={busyId === member.userId}
                          className="rounded px-1.5 text-[11px] text-negative-text transition-colors hover:bg-hover disabled:opacity-50"
                        >
                          {t("移除")}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>

              <section className="rounded-xl border border-border bg-card">
                <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
                  <h2 className="text-[13px] font-medium text-foreground">
                    {t("待接受邀请")}{" "}
                    <span className="num text-[11px] text-muted-foreground">
                      {team.invites.filter((invite) => invite.status === "pending").length}
                    </span>
                  </h2>
                  <span className="text-[10.5px] text-muted-foreground">7 {t("天")}</span>
                </header>

                {team.canManage ? (
                  <>
                    <div className="flex flex-wrap gap-2 border-b border-border px-4 py-2.5">
                      <input
                        type="email"
                        value={inviteEmail}
                        onChange={(event) => setInviteEmail(event.target.value)}
                        placeholder={t("邮箱")}
                        aria-label={t("邮箱")}
                        className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-[12px] text-foreground outline-none"
                      />
                      <select
                        value={inviteRole}
                        onChange={(event) =>
                          setInviteRole(event.target.value as (typeof INVITABLE_ROLES)[number])
                        }
                        aria-label={t("角色")}
                        className="h-8 rounded-md border border-border bg-background px-1.5 text-[11.5px] text-foreground outline-none"
                      >
                        <option value="admin">{t("管理员")}</option>
                        <option value="member">{t("成员")}</option>
                        <option value="viewer">{t("只读成员")}</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void createInvite()}
                        disabled={inviteLoading || !inviteEmail.trim()}
                        className="h-8 rounded-md bg-foreground px-2.5 text-[11.5px] font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {inviteLoading ? t("邀请中…") : t("邀请")}
                      </button>
                    </div>

                    {inviteUrl && (
                      <div className="border-b border-border bg-muted/30 px-4 py-2">
                        {inviteSentTo && (
                          <p className="mb-1 text-[10.5px] text-positive-text">
                            {t("已发送邀请邮件到")} {inviteSentTo}
                          </p>
                        )}
                        <p className="text-[10.5px] text-muted-foreground">
                          {t("链接只显示一次，复制后发给对方")}
                        </p>
                        <div className="mt-1 flex items-center gap-1">
                          <input
                            readOnly
                            value={inviteUrl}
                            onFocus={(event) => event.currentTarget.select()}
                            aria-label={t("邀请链接")}
                            className="h-7 min-w-0 flex-1 rounded-md border border-border bg-card px-2 text-[10.5px] text-foreground outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void copyInviteUrl()}
                            className="h-7 shrink-0 rounded-md bg-foreground px-2 text-[10.5px] font-medium text-background"
                          >
                            {inviteCopied ? t("已复制") : t("复制链接")}
                          </button>
                        </div>
                      </div>
                    )}

                    <ul className="divide-y divide-border">
                      {team.invites.length === 0 ? (
                        <li className="px-4 py-3 text-[11.5px] text-muted-foreground">
                          {t("还没有待接受的邀请")}
                        </li>
                      ) : (
                        team.invites.map((invite) => (
                          <li key={invite.id} className="flex items-center gap-2 px-4 py-2">
                            <span className="min-w-0 flex-1 truncate text-[11.5px] text-foreground/85">
                              {invite.email}
                            </span>
                            <span className="shrink-0 text-[10.5px] text-muted-foreground">
                              {roleLabel(invite.role)}
                            </span>
                            <span
                              className={`shrink-0 text-[10.5px] ${
                                invite.status === "pending"
                                  ? "text-positive-text"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {invite.status === "pending"
                                ? t("待接受")
                                : invite.status === "accepted"
                                  ? t("已接受")
                                  : t("已过期")}
                            </span>
                            <span className="num shrink-0 text-[10px] text-muted-foreground">
                              {formatDate(invite.expiresAt)}
                            </span>
                            {invite.status === "pending" && (
                              <button
                                type="button"
                                onClick={() => void revokeInvite(invite.id)}
                                disabled={busyId === invite.id}
                                className="shrink-0 rounded px-1 text-[10.5px] text-negative-text transition-colors hover:bg-hover disabled:opacity-50"
                              >
                                {t("撤销")}
                              </button>
                            )}
                          </li>
                        ))
                      )}
                    </ul>
                  </>
                ) : (
                  <p className="px-4 py-3 text-[11.5px] text-muted-foreground">
                    {t("只有管理员可以管理邀请")}
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-border bg-card lg:col-span-2">
                <header className="border-b border-border px-4 py-2.5">
                  <h2 className="text-[13px] font-medium text-foreground">{t("审计日志")}</h2>
                </header>
                {!team.canManage ? (
                  <p className="px-4 py-3 text-[11.5px] text-muted-foreground">
                    {t("只有管理员可以查看审计日志")}
                  </p>
                ) : team.audit.length === 0 ? (
                  <p className="px-4 py-3 text-[11.5px] text-muted-foreground">
                    {t("还没有操作记录")}
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {team.audit.map((row) => (
                      <li key={row.id} className="flex flex-wrap items-center gap-2 px-4 py-1.5">
                        <span className="text-[11.5px] text-foreground/85">
                          {row.actor || t("系统")}
                        </span>
                        <span className="text-[11.5px] text-muted-foreground">
                          {actionLabel(row.action)}
                        </span>
                        {metadataSummary(row.metadata) && (
                          <span className="min-w-0 flex-1 truncate text-[10.5px] text-muted-foreground">
                            {metadataSummary(row.metadata)}
                          </span>
                        )}
                        <span className="num shrink-0 text-[10px] text-muted-foreground">
                          {formatDate(row.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          ) : null}
        </div>
      )}
    </PageShell>
  );
}

