"use client";

import Link from "next/link";
import { useCallback, useState } from "react";

import PageShell from "@/components/PageShell";
import TurnstileWidget from "@/components/auth/TurnstileWidget";
import AuthCard, { AuthMessage, authButtonClass, authInputClass } from "@/components/auth/AuthCard";
import { useI18n } from "@/lib/i18n";

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const onTurnstile = useCallback((token: string) => setTurnstileToken(token), []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const response = await fetch("/api/auth/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, turnstileToken }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error || t("邮件发送失败，请稍后重试"));
        return;
      }
      setNotice(t("重置密码邮件已发送，请查收"));
    } catch {
      setError(t("邮件发送失败，请稍后重试"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <PageShell title={t("重置密码")} description={t("登录后可在多设备同步自选股")}>
      <AuthCard>
        <form onSubmit={onSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-[12px] font-medium text-foreground">{t("邮箱")}</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={authInputClass}
              placeholder="you@example.com"
            />
          </label>

          {error && <AuthMessage tone="error">{error}</AuthMessage>}
          {notice && <AuthMessage tone="success">{notice}</AuthMessage>}

          <TurnstileWidget onToken={onTurnstile} action="forgot" />

          <button type="submit" className={authButtonClass} disabled={loading}>
            {loading ? t("发送中…") : t("发送重置邮件")}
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
