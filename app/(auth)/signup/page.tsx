"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import TurnstileWidget from "@/components/auth/TurnstileWidget";
import AuthCard, {
  AuthDivider,
  AuthHeading,
  AuthInput,
  AuthMessage,
  AuthPassword,
  GoogleButton,
  authButtonClass,
} from "@/components/auth/AuthCard";
import { useI18n } from "@/lib/i18n";
import { authErrorSource } from "@/lib/auth/errors";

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
      setError("密码至少 8 位");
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
        code?: string;
        needsConfirmation?: boolean;
      };
      if (!response.ok) {
        setError(authErrorSource(data, "注册失败，请稍后重试"));
        return;
      }
      if (data.needsConfirmation) {
        setNotice("注册成功，请查收验证邮件");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("注册失败，请稍后重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard>
      <AuthHeading title={t("创建账号")} subtitle={t("一个账号，全站通用：行情、研究、回测进度都会保存")} />

      <form onSubmit={onSubmit} className="space-y-4">
        <AuthInput
          label={t("显示名称（可选）")}
          type="text"
          name="displayName"
          autoComplete="name"
          maxLength={60}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          placeholder="Alex"
        />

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

        <AuthPassword
          label={t("密码")}
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••"
          hint={<span className="text-[12px] text-muted-foreground">{t("至少 8 位")}</span>}
        />

        {error && <AuthMessage tone="error">{t(error)}</AuthMessage>}
        {notice && <AuthMessage tone="success">{t(notice)}</AuthMessage>}

        <TurnstileWidget onToken={onTurnstile} action="signup" />

        <button type="submit" className={authButtonClass} disabled={loading}>
          {loading && (
            <span
              aria-hidden="true"
              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent-foreground/30 border-t-accent-foreground"
            />
          )}
          {loading ? t("注册中…") : t("创建账号")}
        </button>
      </form>

      <AuthDivider label={t("或")} />
      <GoogleButton label={t("使用 Google 登录")} />

      <p className="mt-5 text-center text-[13px] text-muted-foreground">
        {t("已有账号？")}{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          {t("去登录")}
        </Link>
      </p>
    </AuthCard>
  );
}
