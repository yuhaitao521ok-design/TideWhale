"use client";

import Link from "next/link";
import { useCallback, useState } from "react";

import TurnstileWidget from "@/components/auth/TurnstileWidget";
import AuthCard, {
  AuthHeading,
  AuthInput,
  AuthMessage,
  authButtonClass,
} from "@/components/auth/AuthCard";
import { useI18n } from "@/lib/i18n";
import { authErrorSource } from "@/lib/auth/errors";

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
      const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
      if (!response.ok) {
        setError(authErrorSource(data, "邮件发送失败，请稍后重试"));
        return;
      }
      setNotice("重置密码邮件已发送，请查收");
    } catch {
      setError("邮件发送失败，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard>
      <AuthHeading
        title={t("找回密码")}
        subtitle={t("输入注册邮箱，我们会发送一封带重置链接的邮件")}
      />

      <form onSubmit={onSubmit} className="space-y-4">
        <AuthInput
          label={t("邮箱")}
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
        />

        {error && <AuthMessage tone="error">{t(error)}</AuthMessage>}
        {notice && <AuthMessage tone="success">{t(notice)}</AuthMessage>}

        <TurnstileWidget onToken={onTurnstile} action="forgot" />

        <button type="submit" className={authButtonClass} disabled={loading}>
          {loading ? t("发送中…") : t("发送重置邮件")}
        </button>
      </form>

      <p className="mt-5 text-center text-[13px] text-muted-foreground">
        <Link href="/login" className="font-medium text-accent hover:underline">
          {t("返回登录")}
        </Link>
      </p>
    </AuthCard>
  );
}
