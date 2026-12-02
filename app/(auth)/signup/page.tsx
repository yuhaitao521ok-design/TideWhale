"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import PageShell from "@/components/PageShell";
import TurnstileWidget from "@/components/auth/TurnstileWidget";
import AuthCard, {
  AuthDivider,
  AuthMessage,
  GoogleButton,
  authButtonClass,
  authInputClass,
} from "@/components/auth/AuthCard";
import { useI18n } from "@/lib/i18n";

export default function SignupPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const onTurnstile = useCallback((token: string) => setTurnstileToken(token), []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (password.length < 8) {
      setError(t("密码至少 8 位"));
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, displayName, turnstileToken }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        needsConfirmation?: boolean;
      };
      if (!response.ok) {
        setError(data.error || t("注册失败，请稍后重试"));
        return;
      }
      if (data.needsConfirmation) {
        setNotice(t("注册成功，请查收验证邮件"));
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError(t("注册失败，请稍后重试"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <PageShell title={t("注册")} description={t("登录后可在多设备同步自选股")}>
      <AuthCard>
        <form onSubmit={onSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-foreground">{t("显示名称（可选）")}</span>
            <input
              type="text"
              name="displayName"
              autoComplete="name"
              maxLength={60}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              className={authInputClass}
              placeholder="Alex"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-foreground">{t("邮箱")}</span>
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

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-foreground">{t("密码")}</span>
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

          {error && <AuthMessage tone="error">{error}</AuthMessage>}
          {notice && <AuthMessage tone="success">{notice}</AuthMessage>}

          <TurnstileWidget onToken={onTurnstile} action="signup" />

          <button type="submit" className={authButtonClass} disabled={loading}>
            {loading ? t("注册中…") : t("创建账号")}
          </button>
        </form>

        <AuthDivider />
        <GoogleButton label={t("使用 Google 登录")} />

        <p className="mt-4 text-center text-[13px] text-muted-foreground">
          {t("已有账号？")}{" "}
          <Link href="/login" className="font-medium text-accent hover:underline">
            {t("去登录")}
          </Link>
        </p>
      </AuthCard>
    </PageShell>
  );
}
