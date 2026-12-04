"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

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
import { sanitizeNextPath } from "@/lib/auth/guard";
import { authErrorSource, authErrorSourceFromQuery } from "@/lib/auth/errors";
import { useI18n } from "@/lib/i18n";

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nextPath, setNextPath] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const onTurnstile = useCallback((token: string) => setTurnstileToken(token), []);

  // `?next=` 由登录墙写入（例如 /backtest?range=5Y），登录后原地返回。
  // `?error=` 由 Google 回调写入（google_unavailable / missing_code / callback_failed）。
  // 从 window.location 读而不是 useSearchParams，页面保持可静态渲染。
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNextPath(sanitizeNextPath(params.get("next")));
    const oauthError = authErrorSourceFromQuery(window.location.search);
    if (oauthError) setError(oauthError);
  }, []);

  // 已经登录的人不该再看到登录表单：先问一次会话接口（顺带触发 cookie 刷新），
  // 有用户就直接送进去。接口失败 / 未启用认证时安静地留在表单上。
  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { authEnabled?: boolean; user?: { id?: string } | null } | null) => {
        if (cancelled || !data?.authEnabled || !data.user) return;
        router.replace(nextPath || "/");
      })
      .catch(() => {
        // 会话接口不可用时不要拦着用户手动登录
      });
    return () => {
      cancelled = true;
    };
  }, [nextPath, router]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, turnstileToken }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
      if (!response.ok) {
        setError(authErrorSource(data, "登录失败，请检查邮箱和密码"));
        return;
      }
      router.replace(nextPath || "/");
      router.refresh();
    } catch {
      setError(t("登录失败，请检查邮箱和密码"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard>
      <AuthHeading
        title={t("登录 TideWhale")}
        subtitle={
          nextPath
            ? `${t("登录后继续访问")} ${nextPath}`
            : t("登录后自选股、分组与回测参数会跟着账号同步")
        }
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

        <AuthPassword
          label={t("密码")}
          name="password"
          autoComplete="current-password"
          required
          minLength={8}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••"
          hint={
            <Link
              href="/forgot-password"
              className="text-[12.5px] text-muted-foreground transition-colors hover:text-accent"
            >
              {t("忘记密码？")}
            </Link>
          }
        />

        {error && <AuthMessage tone="error">{t(error)}</AuthMessage>}

        <TurnstileWidget onToken={onTurnstile} action="login" />

        <button type="submit" className={authButtonClass} disabled={loading}>
          {loading && (
            <span
              aria-hidden="true"
              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent-foreground/30 border-t-accent-foreground"
            />
          )}
          {loading ? t("登录中…") : t("登录")}
        </button>
      </form>

      <AuthDivider label={t("或")} />
      <GoogleButton label={t("使用 Google 登录")} />

      <p className="mt-5 text-center text-[13px] text-muted-foreground">
        {t("还没有账号？")}{" "}
        <Link href="/signup" className="font-medium text-accent hover:underline">
          {t("注册一个")}
        </Link>
      </p>
    </AuthCard>
  );
}
