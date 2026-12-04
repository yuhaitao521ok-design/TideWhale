"use client";

import Link from "next/link";
import { useState } from "react";

import AuthCard, {
  AuthHeading,
  AuthMessage,
  AuthPassword,
  authButtonClass,
} from "@/components/auth/AuthCard";
import { useI18n } from "@/lib/i18n";
import { authErrorSource } from "@/lib/auth/errors";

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
      setError("密码至少 8 位");
      return;
    }
    if (password !== confirm) {
      setError("两次密码不一致");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/update-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
      if (!response.ok) {
        setError(authErrorSource(data, "密码更新失败，请重新申请重置邮件"));
        return;
      }
      setNotice("密码已更新，请重新登录");
    } catch {
      setError("密码更新失败，请重新申请重置邮件");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard>
      <AuthHeading title={t("设置新密码")} subtitle={t("新密码至少 8 位，更新后用新密码重新登录")} />

      <form onSubmit={onSubmit} className="space-y-4">
        <AuthPassword
          label={t("新密码")}
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••"
        />

        <AuthPassword
          label={t("确认密码")}
          name="confirm"
          autoComplete="new-password"
          required
          minLength={8}
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder="••••••••"
        />

        {error && <AuthMessage tone="error">{t(error)}</AuthMessage>}
        {notice && <AuthMessage tone="success">{t(notice)}</AuthMessage>}

        <button type="submit" className={authButtonClass} disabled={loading}>
          {loading ? t("提交中…") : t("更新密码")}
        </button>
      </form>

      <p className="mt-5 text-center text-[13px] text-muted-foreground">
        <Link href="/login" className="font-medium text-accent hover:underline">
          {t("去登录")}
        </Link>
      </p>
    </AuthCard>
  );
}
