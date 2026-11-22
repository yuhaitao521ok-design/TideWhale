"use client";

import Link from "next/link";
import { useState } from "react";

import PageShell from "@/components/PageShell";
import AuthCard, { AuthMessage, authButtonClass, authInputClass } from "@/components/auth/AuthCard";
import { useI18n } from "@/lib/i18n";

export default function ResetPasswordPage() {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (password.length < 8) {
      setError(t("密码至少 8 位"));
      return;
    }
    if (password !== confirm) {
      setError(t("两次密码不一致"));
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/update-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error || t("密码更新失败，请重新申请重置邮件"));
        return;
      }
      setNotice(t("密码已更新，请重新登录"));
    } catch {
      setError(t("密码更新失败，请重新申请重置邮件"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <PageShell title={t("更新密码")} description={t("登录后可在多设备同步自选股")}>
      <AuthCard>
        <form onSubmit={onSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium text-foreground">{t("新密码")}</span>
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={authInputClass}
              placeholder="••••••••"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium text-foreground">{t("确认密码")}</span>
            <input
              type="password"
              name="confirm"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              className={authInputClass}
              placeholder="••••••••"
            />
          </label>

          {error && <AuthMessage tone="error">{error}</AuthMessage>}
          {notice && <AuthMessage tone="success">{notice}</AuthMessage>}

          <button type="submit" className={authButtonClass} disabled={loading}>
            {loading ? t("更新密码") : t("更新密码")}
          </button>
        </form>

        <p className="mt-4 text-center text-[12px] text-muted-foreground">
          <Link href="/login" className="font-medium text-accent hover:underline">
            {t("去登录")}
          </Link>
        </p>
      </AuthCard>
    </PageShell>
  );
}
