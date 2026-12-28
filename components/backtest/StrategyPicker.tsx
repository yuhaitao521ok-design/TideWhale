"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { STRATEGIES } from "@/lib/backtest";
import { STRATEGY_GROUPS, STRATEGY_MAP, type StrategyGroup } from "@/lib/backtest-catalog";
import type { BacktestParams, CombineMode, StrategyKey } from "@/lib/backtest";

interface StrategyPickerProps {
  params: BacktestParams;
  onChange: (next: Partial<BacktestParams>) => void;
  /** 各策略在当前数据上的看多占比（0~1），让联动效果可见 */
  duties?: Record<string, number>;
}

/**
 * 多策略选择：上面是已选的策略，下面按类型分页签挑选。
 * 说明区高度固定，悬停或勾选时下面的内容不会跳动；没有悬停时显示最后选中的策略。
 */
export default function StrategyPicker({ params, onChange, duties }: StrategyPickerProps) {
  const { t } = useI18n();
  const [peek, setPeek] = useState<string | null>(null);
  /** 用户点过页签才固定；否则跟着第一个已选策略走 */
  const [picked, setPicked] = useState<StrategyGroup | null>(null);
  const group = picked ?? STRATEGY_MAP[params.strategies[0]]?.group ?? "trend";

  function toggle(key: StrategyKey) {
    setPicked(group);
    const active = params.strategies.includes(key);
    const next = active
      ? params.strategies.filter((item) => item !== key)
      : [...params.strategies, key];
    onChange({ strategies: next.length > 0 ? next : [key] });
  }

  const peeked = STRATEGY_MAP[peek ?? params.strategies[params.strategies.length - 1]] ?? null;
  const multi = params.strategies.length > 1;

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1">
        {params.strategies.map((key) => {
          const label = t(STRATEGY_MAP[key]?.label ?? key);
          return (
            <span
              key={key}
              className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-[12px] font-medium text-accent"
            >
              {label}
              {multi && (
                <button
                  type="button"
                  onClick={() => toggle(key)}
                  aria-label={`${t("移除")} ${label}`}
                  className="leading-none opacity-70 hover:opacity-100"
                >
                  ×
                </button>
              )}
            </span>
          );
        })}
      </div>

      <div className="mb-1.5 flex gap-0.5 rounded-lg bg-muted p-0.5">
        {STRATEGY_GROUPS.map((item) => {
          const count = params.strategies.filter(
            (key) => STRATEGY_MAP[key]?.group === item.key,
          ).length;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setPicked(item.key)}
              aria-pressed={group === item.key}
              className={`h-7 min-w-0 flex-1 truncate rounded-md px-1 text-[12px] transition-colors ${
                group === item.key
                  ? "bg-card font-medium text-foreground shadow-sm dark:bg-overlay dark:shadow-none"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t(item.label)}
              {count > 0 && <span className="num ml-1 text-accent">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="space-y-0.5" onMouseLeave={() => setPeek(null)}>
        {STRATEGIES.filter((meta) => meta.group === group).map((meta) => {
          const active = params.strategies.includes(meta.key);
          return (
            <label
              key={meta.key}
              onMouseEnter={() => setPeek(meta.key)}
              onFocus={() => setPeek(meta.key)}
              className={`flex h-7 cursor-pointer items-center gap-2 rounded-md px-1.5 text-[13px] transition-colors ${
                active
                  ? "bg-accent-soft text-accent"
                  : "text-muted-foreground hover:bg-hover hover:text-foreground"
              }`}
            >
              <input
                type="checkbox"
                checked={active}
                onChange={() => toggle(meta.key)}
                className="h-3 w-3 shrink-0 accent-[var(--accent)]"
                aria-label={t(meta.label)}
              />
              <span className="min-w-0 flex-1 truncate leading-6">{t(meta.label)}</span>
              {duties && duties[meta.key] !== undefined && (
                <span
                  className="num shrink-0 text-[11px] text-muted-foreground/80"
                  title={t("该策略在当前数据上看多的时间占比")}
                >
                  {Math.round(duties[meta.key] * 100)}%
                </span>
              )}
            </label>
          );
        })}
      </div>

      {/* 固定高度：悬停内容长短不会推动下方列表 */}
      <div className="mt-2 h-[132px] overflow-y-auto rounded-lg border border-border bg-muted/40 p-2 scroll-thin">
        {peeked && (
          <div key={peeked.key} className="rise">
            <p className="text-[12.5px] font-medium text-foreground">{t(peeked.label)}</p>
            <p className="mt-0.5 text-[12.5px] leading-4 text-muted-foreground">
              {t(peeked.summary)}
            </p>
            <p className="mt-1 text-[12.5px] leading-4 text-positive-text">
              <span className="font-medium">{t("优点")}：</span>
              {t(peeked.pros)}
            </p>
            <p className="mt-0.5 text-[12.5px] leading-4 text-negative-text">
              <span className="font-medium">{t("缺点")}：</span>
              {t(peeked.cons)}
            </p>
          </div>
        )}
      </div>

      {multi && (
        <>
        <div className="mt-2 flex h-8 items-center gap-1.5 rounded-md border border-border px-2">
          <span className="text-[12.5px] text-muted-foreground">{t("联动")}</span>
          <div className="inline-flex items-center gap-0.5 rounded bg-muted p-0.5">
            {([
              { key: "any", label: t("任一信号") },
              { key: "all", label: t("全部共振") },
            ] as { key: CombineMode; label: string }[]).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onChange({ combineMode: item.key })}
                aria-pressed={params.combineMode === item.key}
                className={`h-5 rounded px-1.5 text-[11.5px] transition-colors ${
                  params.combineMode === item.key
                    ? "bg-card font-medium text-foreground shadow-sm dark:bg-overlay dark:shadow-none"
                    : "text-muted-foreground hover:bg-hover hover:text-foreground"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1 px-1 text-[11px] leading-4 text-muted-foreground">
          {params.combineMode === "any"
            ? t("任一策略看多就持有")
            : t("所有策略同时看多才持有")}
        </p>
        </>
      )}
    </div>
  );
}
