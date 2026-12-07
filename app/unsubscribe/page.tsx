"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import AuthCard, { AuthMessage, authButtonClass } from "@/components/auth/AuthCard";
import DisclaimerNotice from "@/components/DisclaimerNotice";
import { useI18n } from "@/lib/i18n";

export default function UnsubscribePage() {
  const { t } = useI18n();
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token") ?? "");
  }, []);

  async function confirm() {
    if (!token) return;
    setState("saving");
    setMessage("");

    try {
      const response = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };

      if (!response.ok) {
        setState("error");
        setMessage(payload.error || t("退订失败，请稍后重试。"));
        return;
      }
      setState("done");
    } catch {
      setState("error");
      setMessage(t("退订失败，请稍后重试。"));
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:py-16">
      <AuthCard>
        <h1 className="text-[19px] font-semibold text-foreground">{t("退订邮件提醒")}</h1>
        <p className="mt-2 text-[13.5px] leading-6 text-muted-foreground">
          {t("确认后，你将不再收到价格提醒邮件；站内提醒与页面通知不受影响。")}
        </p>

        <div className="mt-4 space-y-3">
          {token === "" ? (
            <AuthMessage tone="error">{t("退订链接无效或已过期。")}</AuthMessage>
          ) : null}
          {state === "error" ? <AuthMessage tone="error">{message}</AuthMessage> : null}
          {state === "done" ? (
            <AuthMessage tone="success">{t("已退订，可在账号设置里重新开启。")}</AuthMessage>
          ) : null}

          {token && state !== "done" ? (
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={state === "saving"}
              className={authButtonClass}
            >
              {state === "saving" ? t("退订中…") : t("确认退订")}
            </button>
          ) : null}

          <Link
            href="/"
            className="block text-center text-[13px] text-muted-foreground transition-colors hover:text-foreground"
          >
            {t("返回首页")}
          </Link>
        </div>
      </AuthCard>
      <DisclaimerNotice variant="plain" />
    </div>
  );
}
