"use client";

import { useMemo, useState } from "react";

import type { StrategyCorrResult } from "@/lib/backtest-corr";
import { formatNumber, formatPercent } from "@/lib/format";
import { correlationHeatColor, heatLegendGradient } from "@/lib/heat-scale";
import { useI18n } from "@/lib/i18n";
import { useThemeMode } from "@/lib/theme-mode";

interface StrategyCorrelationMatrixProps {
  data: StrategyCorrResult;
  /** 当前标的代码（标题里用） */
  symbol: string;
  /** 区间 · 周期，例如「5年 · 日线」 */
  frameLabel: string;
}

/**
 * 单只股票的策略相关性矩阵：行 / 列都是「同一只股票上的某一种策略」，
 * 单元格是两者净值日收益的相关系数。
 *
 * 读法：接近 1 = 两套规则几乎同时进出（多策略叠加没有分散价值）；
 *      接近 0 或为负 = 互补（叠加后波动明显小于单打独斗）。
 */
export default function StrategyCorrelationMatrix({
  data,
  symbol,
  frameLabel,
}: StrategyCorrelationMatrixProps) {
  const { t } = useI18n();
  const theme = useThemeMode();
  const [orderBy, setOrderBy] = useState<"cluster" | "catalog">("cluster");

  const indexOrder = useMemo(() => {
    if (orderBy === "catalog") return data.entries.map((_, index) => index);
    return data.order.length > 0 ? data.order : data.entries.map((_, index) => index);
  }, [orderBy, data.order, data.entries]);

  if (data.entries.length === 0) {
    return (
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <h2 className="text-[14px] font-medium">{t("策略相关性")}</h2>
        </div>
        <p className="px-4 py-5 text-[13px] text-muted-foreground">
          {t("策略相关性需要至少 40 根 K 线")}
        </p>
      </section>
    );
  }

  const { entries, matrix, samples } = data;
  const cellTitle = (indexA: number, indexB: number): string => {
    const rowA = entries[indexA];
    const rowB = entries[indexB];
    if (indexA === indexB) return `${t(rowA.label)} · ${t("交易次数")} ${rowA.tradeCount}`;
    const value = matrix[indexA]?.[indexB] ?? null;
    return `${t(rowA.label)} / ${t(rowB.label)}：${
      value === null ? "--" : value.toFixed(3)
    } · ${t("样本")} ${samples[indexA]?.[indexB] ?? 0}`;
  };

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div>
          <h2 className="text-[14px] font-medium">{t("策略相关性")}</h2>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {t("同一区间 / 同一周期下，各策略日收益的相关系数（含买入持有）")} · {symbol} ·{" "}
            {frameLabel}
          </p>
        </div>
        <div className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
          {(
            [
              { key: "cluster", label: t("按相关聚类") },
              { key: "catalog", label: t("按策略顺序") },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setOrderBy(item.key)}
              aria-pressed={orderBy === item.key}
              className={`h-6 rounded-md px-2 text-[12px] transition-colors ${
                orderBy === item.key
                  ? "bg-card font-medium text-foreground shadow-sm dark:bg-overlay dark:shadow-none"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-b border-border px-4 py-2 text-[12px] text-muted-foreground">
        <span title={t("平均相关性用 Fisher z 计算，只统计样本达标的配对")}>
          {t("平均相关性")}{" "}
          <b
            className={`num ${
              data.average !== null && data.average > 0.7 ? "text-negative-text" : "text-foreground"
            }`}
          >
            {data.average === null ? "--" : formatNumber(data.average, 2)}
          </b>
        </span>
        <span title={t("样本 ≥ 20 个交易日的配对才计入；平均相关性用 Fisher z；悬停单元格可看共同交易日数。")}>
          {t("有效配对")}{" "}
          <b
            className={`num ${
              data.validPairs < data.totalPairs ? "text-muted-foreground" : "text-foreground"
            }`}
          >
            {data.validPairs}/{data.totalPairs}
          </b>
        </span>
        {data.best && (
          <span>
            {t("最高相关")}{" "}
            <b className="num text-foreground">
              {t(entries[data.best.a].label)}/{t(entries[data.best.b].label)}{" "}
              {formatNumber(data.best.value, 2)}
            </b>
          </span>
        )}
        {data.worst && (
          <span>
            {t("最低相关")}{" "}
            <b className="num text-foreground">
              {t(entries[data.worst.a].label)}/{t(entries[data.worst.b].label)}{" "}
              {formatNumber(data.worst.value, 2)}
            </b>
          </span>
        )}
        <span
          className="ml-auto inline-flex items-center gap-1"
          title={t("颜色越深=相关性越强；绿色=同涨同跌，红色=反向")}
        >
          <span>−1</span>
          <span
            className="h-2 w-24 rounded-full ring-1 ring-inset ring-black/10 dark:ring-white/15"
            style={{ background: heatLegendGradient(theme) }}
          />
          <span>+1</span>
        </span>
      </div>

      <div className="max-h-[70vh] overflow-auto scroll-thin">
        <table className="border-separate border-spacing-0 text-[11.5px]">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 bg-card px-2 py-1.5 text-left font-medium text-muted-foreground">
                {t("策略")}
              </th>
              {indexOrder.map((index) => (
                <th
                  key={`head-${entries[index].key}`}
                  className="sticky top-0 z-20 h-14 bg-card px-0.5 pb-1 text-center align-bottom font-medium text-muted-foreground"
                >
                  <span
                    className="inline-block max-h-[52px] overflow-hidden text-[10.5px] leading-[11px] [writing-mode:vertical-rl]"
                    title={entries[index].label}
                  >
                    {t(entries[index].label)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {indexOrder.map((indexA) => {
              const rowA = entries[indexA];
              return (
                <tr key={`row-${rowA.key}`}>
                  <td className="sticky left-0 z-10 bg-card px-2 py-1 text-left">
                    <span
                      className="inline-flex items-baseline gap-1"
                      title={`${rowA.label} · ${t("交易次数")} ${rowA.tradeCount} · ${
                        rowA.totalReturn === null ? "--" : formatPercent(rowA.totalReturn)
                      }`}
                    >
                      <span className="max-w-[76px] truncate font-medium text-foreground/90">
                        {t(rowA.label)}
                      </span>
                      {!rowA.active && (
                        <span className="shrink-0 rounded bg-muted px-1 text-[10px] text-muted-foreground">
                          {t("未触发")}
                        </span>
                      )}
                    </span>
                  </td>
                  {indexOrder.map((indexB) => {
                    const value = matrix[indexA]?.[indexB] ?? null;
                    const same = indexA === indexB;
                    const heat = correlationHeatColor(value, theme);
                    return (
                      <td key={`cell-${rowA.key}-${entries[indexB].key}`} className="p-0.5">
                        <div
                          className={`num flex h-5 min-w-[30px] items-center justify-center rounded text-[10.5px] ${
                            same ? "font-medium text-foreground/70" : "font-medium"
                          }`}
                          style={
                            same
                              ? { background: "var(--muted)" }
                              : { background: heat.background, color: heat.color }
                          }
                          title={cellTitle(indexA, indexB)}
                        >
                          {value === null ? "--" : same ? "1.00" : value.toFixed(2)}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="space-y-0.5 border-t border-border px-4 py-2 text-[11.5px] leading-4 text-muted-foreground">
        <p>
          {t(
            "接近 1 = 两套规则几乎同时进出，叠加没有分散价值；接近 0 或为负 = 互补，多策略叠加才有意义",
          )}
        </p>
        <p>
          {t(
            "每一行都用同一份行情、同一套参数单独回测，差异只来自策略本身；买入持有那一行可以直接看出策略是不是只是另一种持股",
          )}
        </p>
        {data.inactive.length > 0 && (
          <p>
            {t("该区间内没有交易，收益恒为 0，相关性无法计算")}：{data.inactive.join("、")}
          </p>
        )}
      </div>
    </section>
  );
}
