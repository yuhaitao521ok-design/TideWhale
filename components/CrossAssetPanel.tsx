"use client";

import { useI18n } from "@/lib/i18n";

import Sparkline from "@/components/Sparkline";
import { CROSS_ASSET_DEFINITIONS } from "@/lib/market-panels";
import { formatNumber, formatPercent } from "@/lib/format";
import type { Quote } from "@/lib/types";

interface CrossAssetPanelProps {
  quotes: Record<string, Quote>;
  loading: boolean;
  selected: string;
  onSelect: (symbol: string) => void;
}

/** 跨资产：VIX / 美债 10 年 / 美元指数 / 黄金 / 原油 / 比特币（点击切换走势） */
export default function CrossAssetPanel({
  quotes,
  loading,
  selected,
  onSelect,
}: CrossAssetPanelProps) {
  const { t } = useI18n();
  return (
    <section
      className="overflow-hidden rounded-xl border border-border bg-card"
      aria-label={t("跨资产行情")}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h2 className="text-[13px] font-medium">{t("跨资产")}</h2>
        <span className="text-[11px] text-muted-foreground">{t("风险偏好速览")} · {t("点击看走势")}</span>
      </div>

      <div className="divide-y divide-border">
        {CROSS_ASSET_DEFINITIONS.map((definition) => {
          const quote = quotes[definition.symbol];
          const percent = quote?.changePercent ?? null;
          const up = (percent ?? 0) >= 0;
          const toneClass =
            percent === null
              ? "text-muted-foreground"
              : up
                ? "text-positive-text"
                : "text-negative-text";
          const active = selected === definition.symbol;

          const value =
            quote === null || quote === undefined
              ? "--"
              : definition.unit === "yield"
                ? `${formatNumber(quote.price, 2)}%`
                : formatNumber(quote.price, quote.price >= 1000 ? 0 : 2);

          return (
            <button
              key={definition.symbol}
              type="button"
              onClick={() => onSelect(definition.symbol)}
              aria-pressed={active}
              title={`查看走势：${t(definition.label)}（${definition.symbol}）`}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors ${
                active ? "bg-muted/70" : "hover:bg-hover"
              }`}
            >
              <span
                className={`min-w-0 flex-1 truncate text-[12.5px] ${
                  active ? "font-medium text-foreground" : "text-foreground/85"
                }`}
              >
                {t(definition.label)}
              </span>
              <Sparkline
                data={quote?.sparkline ?? []}
                positive={up}
                className="h-3.5 w-8 shrink-0 opacity-70"
              />
              <span className="num w-[58px] shrink-0 text-right text-[13px] text-foreground">
                {value}
              </span>
              <span className={`num w-[52px] shrink-0 text-right text-[12px] ${toneClass}`}>
                {quote ? formatPercent(percent) : loading ? "…" : "--"}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
