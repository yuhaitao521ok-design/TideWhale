"use client";

import { DISCLAIMER_EN, disclaimerZh } from "@/lib/disclaimer";
import { useI18n } from "@/lib/i18n";

/**
 * 页脚免责声明：中文（跟随当前语言给简体 / 繁体）+ 英文，两段同时出现。
 *
 * - `footer`（默认）：自带容器宽度，直接放到 `SiteFooter` 里；
 * - `plain`：不带容器，用于分享 / 邀请 / 退订这类窄页面，自己叠在内容下面。
 */
const CONTAINER: Record<"footer" | "plain", string> = {
  footer:
    "mx-auto w-full max-w-[1440px] px-4 pt-5 lg:px-6 xl:max-w-[1640px] 2xl:max-w-[2200px]",
  plain: "mt-5 w-full",
};

export default function DisclaimerNotice({ variant = "footer" }: { variant?: "footer" | "plain" }) {
  const { locale, t } = useI18n();

  return (
    <section aria-label={t("免责声明")} className={CONTAINER[variant]}>
      <div className="flex items-start gap-2.5 rounded-lg border border-[color:var(--tech-ring)] bg-muted/40 px-3.5 py-3">
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-muted-foreground"
        >
          <path d="M12 9v4" />
          <path d="M12 16.5h.01" />
          <path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20.2h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
        </svg>
        <div className="min-w-0">
          <p className="text-[12.5px] font-medium text-foreground/85">{t("免责声明")}</p>
          <p className="mt-1 text-[12.5px] leading-[1.7] text-foreground/75">{disclaimerZh(locale)}</p>
          <p lang="en" className="mt-1 text-[11.5px] italic leading-[1.65] text-muted-foreground">
            {DISCLAIMER_EN}
          </p>
        </div>
      </div>
    </section>
  );
}
