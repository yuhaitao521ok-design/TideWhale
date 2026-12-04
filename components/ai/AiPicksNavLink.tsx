"use client";

import Link from "next/link";

import { useI18n } from "@/lib/i18n";

/**
 * 顶部导航里的「AI 选股」入口。
 *
 * 两种形态：
 *  - 已解锁（VIP 1+ / 管理员）：靛蓝→青的极淡渐变底 + 描边 + 星光图标，hover 有光泽扫过；
 *  - 未解锁：虚线琥珀描边 + 锁图标 + 「VIP」小徽标，鼠标悬停给出「VIP 1 专属」提示。
 *
 * 无论有没有权限都会跳 `/ai-picks`：没权限时落在升级引导页，而不是点了没反应。
 */
export default function AiPicksNavLink({
  active,
  unlocked,
}: {
  active: boolean;
  unlocked: boolean;
}) {
  const { t } = useI18n();
  const label = t("AI 选股");
  const title = unlocked ? label : `${label} · ${t("VIP 1 专属")}`;

  return (
    <Link
      href="/ai-picks"
      aria-label={title}
      title={title}
      aria-current={active ? "page" : undefined}
      className={`group relative ml-1 inline-flex h-8 shrink-0 items-center gap-1.5 self-center overflow-hidden rounded-lg px-2.5 text-[14px] font-medium transition-[color,border-color,box-shadow,background] duration-200 ${
        unlocked
          ? "border border-accent/35 bg-[linear-gradient(120deg,var(--accent-soft),rgba(34,211,238,0.10))] text-accent hover:border-accent/60 hover:shadow-[0_8px_20px_-12px_var(--accent)]"
          : "border border-dashed border-amber-300/60 text-muted-foreground hover:border-amber-400/70 hover:text-foreground dark:border-amber-300/35"
      } ${active ? "ring-1 ring-inset ring-accent/35" : ""}`}
    >
      {/* hover 时从左到右扫过的高光 */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.55),transparent)] transition-transform duration-700 ease-out group-hover:translate-x-full dark:bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.10),transparent)]"
      />

      {unlocked ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2.4l1.9 5.1 5.1 1.9-5.1 1.9L12 16.4l-1.9-5.1L5 9.4l5.1-1.9L12 2.4Z" />
          <path d="M18.6 14.4l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9.9-2.3Z" opacity="0.7" />
        </svg>
      ) : (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="text-amber-500 dark:text-amber-300"
        >
          <rect x="4.5" y="10" width="15" height="10" rx="2.4" />
          <path d="M8.2 10V7.6a3.8 3.8 0 0 1 7.6 0V10" />
        </svg>
      )}

      <span className="relative">{label}</span>

      {unlocked ? (
        <span
          aria-hidden="true"
          className="relative h-1.5 w-1.5 rounded-full bg-[linear-gradient(140deg,#22d3ee,#6366f1)] shadow-[0_0_6px_rgba(34,211,238,0.8)]"
        />
      ) : (
        <span className="relative rounded-[5px] bg-[linear-gradient(140deg,#fbbf24,#f59e0b)] px-1 py-px text-[9.5px] font-semibold leading-[13px] text-[#3b2600] shadow-[0_2px_6px_-3px_rgba(245,158,11,0.9)]">
          VIP
        </span>
      )}
    </Link>
  );
}
