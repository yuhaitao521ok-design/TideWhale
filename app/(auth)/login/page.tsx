"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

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

  // `?next=` lets invite links bounce back after signing in. Read it from the
  // URL instead of useSearchParams so the page stays statically renderable.
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("next") ?? "";
    if (raw.startsWith("/") && !raw.startsWith("//")) setNextPath(raw);
  }, []);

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
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error || t("登录失败，请检查邮箱和密码"));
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
    <PageShell title={t("登录")} description={t("登录后可在多设备同步自选股")}>
      <AuthCard>
        <form onSubmit={onSubmit} className="space-y-4">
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
              autoComplete="current-password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={authInputClass}
              placeholder="••••••••"
            />
          </label>

          {error && <AuthMessage tone="error">{error}</AuthMessage>}

          <TurnstileWidget onToken={onTurnstile} action="login" />

          <button type="submit" className={authButtonClass} disabled={loading}>
            {loading ? t("登录中…") : t("登录")}
          </button>
        </form>

        <AuthDivider />
        <GoogleButton label={t("使用 Google 登录")} />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
          <Link href="/forgot-password" className="hover:text-foreground">
            {t("忘记密码？")}
          </Link>
          <span>
            {t("还没有账号？")}{" "}
            <Link href="/signup" className="font-medium text-accent hover:underline">
              {t("注册一个")}
            </Link>
          </span>
        </div>
      </AuthCard>
    </PageShell>
  );
}
