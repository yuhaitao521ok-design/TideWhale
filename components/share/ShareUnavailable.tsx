"use client";

import Link from "next/link";

import DisclaimerNotice from "@/components/DisclaimerNotice";
import { useI18n } from "@/lib/i18n";

/** Shown for invalid / revoked / expired / unavailable share links. */
export default function ShareUnavailable({
  reason,
}: {
  reason: "invalid" | "expired" | "unavailable";
}) {
  const { t } = useI18n();

  const message =
    reason === "expired"
      ? t("这个分享链接已过期")
      : reason === "unavailable"
        ? t("分享暂时不可用，请稍后再试")
        : t("这个分享链接无效或已被撤销");

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:py-16">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <p className="text-[12px] uppercase tracking-[0.08em] text-muted-foreground">
          {t("只读分享")}
        </p>
        <h1 className="mt-1 text-[19px] font-semibold text-foreground">{message}</h1>
        <Link
          href="/"
          className="mt-4 inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
        >
          {t("返回首页")}
        </Link>
      </div>
      <DisclaimerNotice variant="plain" />
    </div>
  );
}
