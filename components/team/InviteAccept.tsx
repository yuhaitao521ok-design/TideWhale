"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import DisclaimerNotice from "@/components/DisclaimerNotice";
import { useI18n } from "@/lib/i18n";
import type { InvitePreview } from "@/lib/invite-preview";

/** Shown when the token is unknown / revoked / the service is down. */
export function InviteUnavailable({ reason }: { reason: "invalid" | "unavailable" }) {
  const { t } = useI18n();

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:py-16">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <p className="text-[12px] uppercase tracking-[0.08em] text-muted-foreground">
          {t("团队邀请")}
        </p>
        <h1 className="mt-1 text-[19px] font-semibold text-foreground">
          {reason === "unavailable" ? t("邀请服务暂不可用") : t("邀请无效或已被撤销")}
        </h1>
        <Link
          href="/"
          className="mt-4 inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
        >
          {t("回到首页")}
        </Link>
      </div>
      <DisclaimerNotice variant="plain" />
    </div>
  );
}

/** `/invite/<token>`: preview the workspace, then accept with one click. */
export default function InviteAccept({
  token,
  invite,
}: {
  token: string;
  invite: InvitePreview;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);

  async function onAccept() {
    setLoading(true);
    setError(null);
    setNeedsLogin(false);
    try {
      const response = await fetch(`/api/invites/${encodeURIComponent(token)}`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.status === 401) {
        setNeedsLogin(true);
        return;
      }
      if (!response.ok) {
        setError(data.error || t("接受邀请失败"));
        return;
      }
      setJoined(true);
      router.refresh();
    } catch {
      setError(t("接受邀请失败"));
    } finally {
      setLoading(false);
    }
  }

  const roleLabel =
    invite.role === "admin"
      ? t("管理员")
      : invite.role === "viewer"
        ? t("只读成员")
        : t("成员");

  const expired = invite.status === "expired";
  const alreadyAccepted = invite.status === "accepted";

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:py-14">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <p className="text-[12px] uppercase tracking-[0.08em] text-muted-foreground">
          {t("团队邀请")}
        </p>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight text-foreground">
          {t("邀请加入")} {invite.workspaceName || "TideWhale"}
        </h1>
        <p className="mt-2 text-[13.5px] leading-5 text-muted-foreground">
          {t("受邀邮箱")}：<span className="text-foreground/80">{invite.email}</span> ·{" "}
          {t("角色")}：<span className="text-foreground/80">{roleLabel}</span>
        </p>

        {joined ? (
          <div className="mt-4 rounded-lg border border-border bg-positive-soft px-3 py-2 text-[13.5px] text-positive-text">
            {t("已加入团队")}
          </div>
        ) : expired ? (
          <div className="mt-4 rounded-lg border border-border bg-negative-soft px-3 py-2 text-[13.5px] text-negative-text">
            {t("邀请已过期，请联系管理员重新发送")}
          </div>
        ) : alreadyAccepted ? (
          <div className="mt-4 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13.5px] text-muted-foreground">
            {t("这个邀请已经接受过了")}
          </div>
        ) : null}

        {needsLogin && (
          <div className="mt-4 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13.5px] text-muted-foreground">
            {t("请先登录，再打开这个链接")}
          </div>
        )}

        {error && (
          <p className="mt-3 text-[13px] text-negative-text" role="alert">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          {!joined && !expired && !alreadyAccepted && (
            <button
              type="button"
              onClick={() => void onAccept()}
              disabled={loading}
              className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {loading ? t("正在接受…") : t("接受邀请")}
            </button>
          )}
          {needsLogin && (
            <Link
              href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
              className="inline-flex h-9 items-center rounded-lg border border-border px-4 text-[13.5px] font-medium text-foreground transition-colors hover:border-accent/40 hover:text-accent"
            >
              {t("去登录")}
            </Link>
          )}
          <Link
            href="/"
            className="inline-flex h-9 items-center rounded-lg border border-border px-4 text-[13.5px] font-medium text-foreground transition-colors hover:border-accent/40 hover:text-accent"
          >
            {t("回到首页")}
          </Link>
        </div>
      </div>
      <DisclaimerNotice variant="plain" />
    </div>
  );
}
