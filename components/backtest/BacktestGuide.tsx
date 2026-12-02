"use client";

import { useId, useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

/**
 * 左侧栏的四个步骤。编号与侧栏每个小节标题前的圆角数字一一对应，
 * 用户悬停「使用教程」就能看到「第几步做什么」，不用猜这个页面怎么用。
 *
 * `title` 直接用小节标题的原文，保证教程与侧栏文案永远一致（同一个 i18n key）。
 */
export const BACKTEST_STEPS: { title: string; hint: string }[] = [
  {
    title: "标的与区间",
    hint: "输入代码，或用下面的标的库点一只；再选回测区间和 K 线周期。",
  },
  {
    title: "标的库",
    hint: "回测过的代码会自动进库；可分组、设仓位、整组批量回测，也能从行情自选股导入。",
  },
  {
    title: "初始资金（USD）",
    hint: "决定金额口径：最终资金和每笔股数都按它算，收益率与百分比指标不受影响。",
  },
  {
    title: "策略",
    hint: "可多选并选联动方式（任一信号 / 全部共振）；单个策略还有参数和手续费。",
  },
];

/** 小节标题：圆角数字 + 标题（数字与教程步骤一致） */
export function StepHeading({
  step,
  title,
  extra,
}: {
  step: number;
  title: string;
  extra?: ReactNode;
}) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <p className="flex min-w-0 items-center gap-1.5">
        <span className="num grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
          {step}
        </span>
        <span className="truncate text-[13px] font-medium text-foreground">{title}</span>
      </p>
      {extra}
    </div>
  );
}

/** 使用教程：悬停（或点击 / 聚焦）展开四步说明 */
export default function BacktestGuide() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-left transition-colors hover:border-accent/50"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-[11.5px] font-semibold text-accent-foreground">
            ?
          </span>
          <span className="text-[13px] font-medium text-foreground">{t("使用教程")}</span>
          <span className="truncate text-[11.5px] text-muted-foreground">
            {t("4 步看懂这个回测")}
          </span>
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 text-muted-foreground transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        >
          <path
            d="m6 9.5 6 6 6-6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={t("使用教程")}
          className="absolute left-0 right-0 top-full z-40 mt-1.5 rounded-xl border border-border bg-popover p-3 shadow-[var(--shadow-pop)]"
        >
          <p className="mb-2 text-[11.5px] text-muted-foreground">{t("悬停查看步骤，数字与下面每一节对应")}</p>
          <ol className="space-y-2">
            {BACKTEST_STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-2">
                <span className="num mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-semibold text-accent">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-foreground">
                    {t(step.title)}
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-4 text-muted-foreground">
                    {t(step.hint)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-2 border-t border-border pt-2 text-[11.5px] leading-4 text-muted-foreground">
            {t("改任何一项都会自动重新回测，不用点按钮；结果在右侧，含净值、指标与逐笔交易。")}
          </p>
        </div>
      )}
    </div>
  );
}
