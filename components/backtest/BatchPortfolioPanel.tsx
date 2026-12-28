"use client";

import { useMemo } from "react";

import type { BatchPortfolio } from "@/lib/backtest-portfolio";
import { formatNumber, formatPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

interface BatchPortfolioPanelProps {
  portfolio: BatchPortfolio;
  /** 日线时按「交易日」描述，其它周期按「根 K 线」 */
  daily: boolean;
  intervalLabel: string;
}

const CHART = { width: 760, height: 200, pad: { top: 12, right: 12, bottom: 20, left: 12 } };

function toneClass(value: number | null): string {
  if (value === null) return "text-foreground";
  return value >= 0 ? "text-positive-text" : "text-negative-text";
}

/** 组合净值的几何计算（拆出来，渲染部分单独写） */
function useGeometry(points: BatchPortfolio["points"]) {
  return useMemo(() => {
    const { width, height, pad } = CHART;
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const values = points.flatMap((point) => [point.equity, point.benchmark]);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 0.1;
    const lo = min - span * 0.08;
    const hi = max + span * 0.08;

    const x = (index: number) => pad.left + (index / Math.max(1, points.length - 1)) * innerW;
    const y = (value: number) => pad.top + (1 - (value - lo) / (hi - lo)) * innerH;
    const line = (pick: (point: BatchPortfolio["points"][number]) => number) =>
      points
        .map(
          (point, index) =>
            `${index === 0 ? "M" : "L"}${x(index).toFixed(1)} ${y(pick(point)).toFixed(1)}`,
        )
        .join(" ");
    const area = `${line((point) => point.equity)} L${x(points.length - 1).toFixed(1)} ${(
      height - pad.bottom
    ).toFixed(1)} L${x(0).toFixed(1)} ${(height - pad.bottom).toFixed(1)} Z`;

    // 回撤水下图（独立小图）
    const ddW = 320;
    const ddH = 92;
    const ddPad = { top: 8, right: 6, bottom: 14, left: 6 };
    const worst = Math.min(-1, ...points.map((point) => point.drawdown));
    const ddX = (index: number) =>
      ddPad.left + (index / Math.max(1, points.length - 1)) * (ddW - ddPad.left - ddPad.right);
    const ddY = (value: number) =>
      ddPad.top + (value / worst) * (ddH - ddPad.top - ddPad.bottom);
    const ddLine = points
      .map(
        (point, index) =>
          `${index === 0 ? "M" : "L"}${ddX(index).toFixed(1)} ${ddY(point.drawdown).toFixed(1)}`,
      )
      .join(" ");
    const ddArea = `${ddLine} L${ddX(points.length - 1).toFixed(1)} ${ddPad.top} L${ddX(0).toFixed(
      1,
    )} ${ddPad.top} Z`;

    return { x, line, area, ddW, ddH, ddLine, ddArea };
  }, [points]);
}

export default function BatchPortfolioPanel({ portfolio, daily, intervalLabel }: BatchPortfolioPanelProps) {
  const { t, locale } = useI18n();
  const { metrics, points, contributions, diversification } = portfolio;
  const geometry = useGeometry(points);

  const dateLabel = (t: number) => {
    const date = new Date(t);
    const spanDays = (points[points.length - 1].t - points[0].t) / 86_400_000;
    // 跨年区间显示「年 月」，短区间才显示「月 日」，否则三个刻度看着像同一天
    return date.toLocaleDateString(locale === "en" ? "en-US" : "zh-CN",
      spanDays > 200
        ? { year: "2-digit", month: "short" }
        : { month: "short", day: "numeric" },
    );
  };

  /** 数值兜底：异常巨大的数字不往界面上放（宁可 -- 也不要一串 0） */
  const safePercent = (value: number | null): string => {
    if (value === null || !Number.isFinite(value) || Math.abs(value) > 100_000) return "--";
    return formatPercent(value);
  };

  const maxContribution = Math.max(1, ...contributions.map((item) => Math.abs(item.contribution ?? 0)));

  const tiles = [
    { label: t("组合收益"), value: safePercent(metrics.totalReturn), tone: toneClass(metrics.totalReturn) },
    {
      label: t("相比买入持有"),
      value: safePercent(metrics.excessReturn),
      tone: toneClass(metrics.excessReturn),
    },
    {
      label: t("年化"),
      value: metrics.cagr === null ? "--" : safePercent(metrics.cagr),
      tone: "text-foreground",
    },
    { label: t("最大回撤"), value: safePercent(metrics.maxDrawdown), tone: "text-negative-text" },
    {
      label: t("夏普"),
      value:
        metrics.sharpe === null || !Number.isFinite(metrics.sharpe)
          ? "--"
          : formatNumber(metrics.sharpe, 2),
      tone: "text-foreground",
    },
    {
      label: daily ? t("波动 / 日胜率") : t("波动 / 上涨 K 线占比"),
      value: `${safePercent(metrics.volatility).replace("+", "")} · ${
        metrics.winRate === null ? "--" : `${formatNumber(metrics.winRate, 0)}%`
      }`,
      tone: "text-foreground",
    },
  ];

  return (
    <div className="border-b border-border px-4 py-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-medium text-foreground">{t("组合整体")}</p>
        <p className="num text-[11.5px] text-muted-foreground">
          {portfolio.symbols} {t("只")} · {t("仓位")} {formatNumber(portfolio.invested, 1)}%
          {portfolio.cash > 0 && ` · ${t("现金")} ${formatNumber(portfolio.cash, 1)}%`} ·{" "}
          {metrics.days} {daily ? t("个交易日") : t("根 K 线")} · {intervalLabel}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map((item) => (
          <div key={item.label} className="min-w-0">
            <p className="text-[11.5px] text-muted-foreground">{item.label}</p>
            <p
              className={`num truncate text-[14px] font-medium leading-5 ${item.tone}`}
              title={item.value}
            >
              {item.value}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-3">
        <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-4 rounded bg-accent" />
            {t("组合净值")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-[2px] w-4 rounded bg-border-strong" />
            {t("同仓位买入持有")}
          </span>
          <span className="num ml-auto">{t("起点 = 1")}</span>
        </div>
        <svg
          viewBox={`0 0 ${CHART.width} ${CHART.height}`}
          className="block w-full"
          role="img"
          aria-label={`${t("组合净值")} ${formatPercent(metrics.totalReturn)}，${t(
            "同仓位买入持有",
          )} ${formatPercent(metrics.benchmarkReturn)}`}
        >
          <path d={geometry.area} fill="var(--accent)" fillOpacity="0.12" />
          <path
            d={geometry.line((point) => point.benchmark)}
            fill="none"
            stroke="var(--border-strong)"
            strokeWidth="1.5"
            strokeDasharray="5 3"
          />
          <path d={geometry.line((point) => point.equity)} fill="none" stroke="var(--accent)" strokeWidth="2" />
          {[0, 0.5, 1].map((fraction) => {
            const index = Math.round(fraction * (points.length - 1));
            return (
              <text
                key={fraction}
                x={geometry.x(index)}
                y={CHART.height - 5}
                fontSize="10.5"
                fill="var(--muted-foreground)"
                textAnchor={fraction === 0 ? "start" : fraction === 1 ? "end" : "middle"}
              >
                {dateLabel(points[index].t)}
              </text>
            );
          })}
        </svg>
      </div>

      <div className="mt-3 grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div>
          <p className="mb-1 text-[11.5px] text-muted-foreground">
            {t("回撤（水下）")} · {t("最深")} {formatPercent(metrics.maxDrawdown)}
          </p>
          <svg
            viewBox={`0 0 ${geometry.ddW} ${geometry.ddH}`}
            className="block w-full"
            role="img"
            aria-label={`${t("回撤（水下）")} ${formatPercent(metrics.maxDrawdown)}`}
          >
            <path d={geometry.ddArea} fill="var(--negative)" fillOpacity="0.22" />
            <path d={geometry.ddLine} fill="none" stroke="var(--negative)" strokeWidth="1.4" />
          </svg>
        </div>

        <div className="min-w-0">
          <p className="mb-1 text-[11.5px] text-muted-foreground">
            {t("贡献分解")} · {t("仓位 × 单只收益（百分点）")}
          </p>
          <ul className="space-y-1">
            {contributions.slice(0, 10).map((item) => {
              const value = item.contribution ?? 0;
              const width = (Math.abs(value) / maxContribution) * 50;
              return (
                <li key={item.symbol} className="flex items-center gap-2 text-[12px]">
                  <span className="num w-[54px] shrink-0 truncate font-medium text-foreground/90">
                    {item.symbol}
                  </span>
                  <span className="num w-[46px] shrink-0 text-right text-[11.5px] text-muted-foreground">
                    {formatNumber(item.weight, 1)}%
                  </span>
                  <span className="relative h-2.5 flex-1 overflow-hidden rounded bg-muted">
                    <span
                      className={`absolute top-0 h-full ${value >= 0 ? "bg-positive" : "bg-negative"}`}
                      style={
                        value >= 0
                          ? { left: "50%", width: `${width}%` }
                          : { right: "50%", width: `${width}%` }
                      }
                    />
                    <span className="absolute inset-y-0 left-1/2 w-px bg-border-strong" />
                  </span>
                  <span className={`num w-[60px] shrink-0 text-right ${toneClass(value)}`}>
                    {formatPercent(value)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="mt-2 space-y-1 text-[11.5px] leading-4 text-muted-foreground">
        {diversification && (
          <p>
            {t("分散化效果")}：{t("组合波动")}{" "}
            {formatPercent(diversification.portfolioVolatility).replace("+", "")}
            {diversification.reduction >= 0
              ? `，${t("比按仓位加权的单只波动低")} ${formatNumber(diversification.reduction, 0)}%`
              : `，${t("比按仓位加权的单只波动高")} ${formatNumber(Math.abs(diversification.reduction), 0)}%`}
            {diversification.averageCorrelation !== null &&
              `（${t("池内平均相关性")} ${formatNumber(diversification.averageCorrelation, 2)}）`}
          </p>
        )}
        <p>
          {t("组合曲线按每日再平衡到目标仓位合成，未分配仓位按现金（收益 0%）计；与同仓位买入持有对照，可直接看出策略与配置各自的贡献。")}
        </p>
      </div>
    </div>
  );
}
