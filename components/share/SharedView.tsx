"use client";

import Link from "next/link";

import { useI18n } from "@/lib/i18n";
import DisclaimerNotice from "@/components/DisclaimerNotice";
import { formatNumber, formatPercent } from "@/lib/format";
import type { ShareSnapshot } from "@/lib/share";

function SymbolChips({ symbols }: { symbols: string[] }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {symbols.map((symbol) => (
        <Link
          key={symbol}
          href={`/?symbol=${encodeURIComponent(symbol)}`}
          className="num rounded-md border border-border bg-muted/50 px-2 py-1 text-[13px] text-foreground/85 transition-colors hover:border-accent/40 hover:text-accent"
        >
          {symbol}
        </Link>
      ))}
    </div>
  );
}

/** Frozen equity curve: no axes, just the shape (details live in the metrics grid). */
function EquitySparkline({ points }: { points: { t: number; v: number }[] }) {
  const width = 560;
  const height = 110;
  const pad = 6;
  const values = points.map((point) => point.v);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = points.length > 1 ? (width - pad * 2) / (points.length - 1) : 0;
  const path = points
    .map((point, index) => {
      const x = pad + index * step;
      const y = pad + (1 - (point.v - min) / span) * (height - pad * 2);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  const up = points[points.length - 1].v >= points[0].v;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="equity"
      className={`mt-3 h-[110px] w-full ${up ? "text-positive" : "text-negative"}`}
    >
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 px-2.5 py-1.5">
      <p className="text-[11.5px] text-muted-foreground">{label}</p>
      <p className="num text-[14px] font-medium text-foreground">{value}</p>
    </div>
  );
}

/** Read-only rendering of a frozen share snapshot. */
export default function SharedView({ snapshot }: { snapshot: ShareSnapshot }) {
  const { t } = useI18n();
  const backtest = snapshot.backtest ?? null;
  const report = snapshot.report ?? null;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:py-14">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <p className="text-[12px] uppercase tracking-[0.08em] text-muted-foreground">
          {t("只读分享")}
        </p>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight text-foreground">
          {snapshot.title}
        </h1>
        <p className="num mt-1 text-[13px] text-muted-foreground">
          {backtest ? (
            <>
              {backtest.symbol} · {backtest.range} / {backtest.interval}
              {backtest.strategy ? ` · ${backtest.strategy}` : ""} ·{" "}
              {snapshot.createdAt.slice(0, 10)}
            </>
          ) : (
            <>
              {t("共")} {snapshot.symbols.length} {t("只")} · {snapshot.createdAt.slice(0, 10)}
            </>
          )}
        </p>

        {report ? (
          <div className="mt-3 space-y-3">
            {report.note && (
              <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-[13.5px] leading-5 text-foreground/85">
                {report.note}
              </p>
            )}

            {report.breadth && (
              <p className="num text-[13px] text-muted-foreground">
                {t("自选")} {report.breadth.count} · {t("上涨")} {report.breadth.advancers} ·{" "}
                {t("下跌")} {report.breadth.decliners} · {t("平均")}{" "}
                {formatPercent(report.breadth.averageChangePercent)}
              </p>
            )}

            {report.indices.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-border">
                <table className="w-full text-[13px]">
                  <tbody className="divide-y divide-border">
                    {report.indices.map((row) => (
                      <tr key={row.symbol}>
                        <td className="px-2.5 py-1.5 text-foreground/85">{row.name}</td>
                        <td className="num px-2.5 py-1.5 text-right text-foreground/85">
                          {row.price === null ? "--" : formatNumber(row.price, 2)}
                        </td>
                        <td
                          className={`num px-2.5 py-1.5 text-right ${
                            (row.changePercent ?? 0) >= 0
                              ? "text-positive-text"
                              : "text-negative-text"
                          }`}
                        >
                          {formatPercent(row.changePercent)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {report.movers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {report.movers.map((mover, index) => (
                  <span
                    key={`${mover.symbol}-${index}`}
                    className="num rounded-md border border-border px-2 py-1 text-[12.5px] text-foreground/85"
                  >
                    {mover.symbol}{" "}
                    <span
                      className={
                        (mover.changePercent ?? 0) >= 0 ? "text-positive-text" : "text-negative-text"
                      }
                    >
                      {formatPercent(mover.changePercent)}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : backtest ? (
          <div className="mt-3">
            {snapshot.equity && snapshot.equity.length > 1 && (
              <EquitySparkline points={snapshot.equity} />
            )}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Stat label={t("总收益")} value={formatPercent(backtest.totalReturn)} />
              <Stat label={t("买入持有")} value={formatPercent(backtest.benchmarkReturn)} />
              <Stat label={t("年化收益")} value={formatPercent(backtest.cagr)} />
              <Stat label={t("最大回撤")} value={formatPercent(backtest.maxDrawdown)} />
              <Stat label={t("夏普比率")} value={formatNumber(backtest.sharpe)} />
              <Stat label={t("交易次数")} value={String(backtest.tradeCount)} />
            </div>
          </div>
        ) : (
          <div className="mt-4">
            {snapshot.groups.length > 0 ? (
              <div className="space-y-3">
                {snapshot.groups.map((group) => (
                  <div key={group.name}>
                    <p className="text-[12.5px] font-medium text-muted-foreground">{group.name}</p>
                    <SymbolChips symbols={group.symbols} />
                  </div>
                ))}
              </div>
            ) : (
              <SymbolChips symbols={snapshot.symbols} />
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Link
            href="/"
            className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
          >
            {t("打开 TideWhale")}
          </Link>
          <span className="text-[12px] text-muted-foreground">
            {t("快照内容不会随原列表变化")}
          </span>
        </div>
      </div>

      {/* 分享页是公开页面，免责声明必须跟着走 */}
      <DisclaimerNotice variant="plain" />
    </div>
  );
}
