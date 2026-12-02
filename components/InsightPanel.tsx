"use client";

import { useI18n } from "@/lib/i18n";

import { useState } from "react";
import type { InsightResponse, RangeKey } from "@/lib/types";
import { formatTimeInZone } from "@/lib/format";

interface InsightPanelProps {
  symbol: string;
  range: RangeKey;
  enabled: boolean;
  onRequest: () => Promise<void>;
  data: (InsightResponse & { cached?: boolean }) | null;
  loading: boolean;
  error: string | null;
}

const SENTIMENT: Record<
  InsightResponse["sentiment"],
  { label: string; className: string; dot: string }
> = {
  bullish: { label: "偏多", className: "text-positive-text bg-positive-soft border-positive/25", dot: "bg-positive" },
  bearish: { label: "偏空", className: "text-negative-text bg-negative-soft border-negative/25", dot: "bg-negative" },
  neutral: { label: "中性", className: "text-muted-foreground bg-muted border-border", dot: "bg-muted-foreground" },
};

export default function InsightPanel({
  symbol,
  range,
  enabled,
  onRequest,
  data,
  loading,
  error,
}: InsightPanelProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(true);

  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-muted text-accent">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 2v3m0 14v3M2 12h3m14 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <circle cx="12" cy="12" r="3.4" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </span>
          <div>
            <h2 className="text-[14px] font-medium">{t("AI 解读")}</h2>
            <p className="text-[12.5px] text-muted-foreground">
              {symbol} · {t("由 AI 生成，仅供参考")}
            </p>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {data && (
            <span
              className={`rounded-full border px-2 py-0.5 text-[11.5px] ${SENTIMENT[data.sentiment].className}`}
            >
              <span
                className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${SENTIMENT[data.sentiment].dot}`}
              />
              {SENTIMENT[data.sentiment].label}
            </span>
          )}
          {enabled && (
            <button
              type="button"
              onClick={() => void onRequest()}
              disabled={loading}
              className="h-7 rounded-lg bg-accent px-3 text-[12.5px] font-medium text-accent-foreground transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? "生成中…" : data ? "重新生成" : "生成解读"}
            </button>
          )}
          {data && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="h-7 rounded-lg border border-border px-2 text-[12.5px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
              aria-label={expanded ? "收起" : "展开"}
            >
              {expanded ? "收起" : "展开"}
            </button>
          )}
        </div>
      </header>

      {!enabled && (
        <p className="mt-4 rounded-lg border border-dashed border-border bg-muted/40 p-3 text-[13px] leading-relaxed text-muted-foreground">
          未检测到{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-[12.5px] text-foreground/80">
            PERPLEXITY_API_KEY
          </code>
          ，{t("AI 解读")}已关闭。在项目根目录创建{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-[12.5px] text-foreground/80">.env.local</code>
          {t("，填入密钥后重启即可启用（行情数据不受影响）")}。
        </p>
      )}

      {enabled && error && (
        <p className="mt-4 rounded-lg border border-negative/25 bg-negative-soft p-3 text-[13px] leading-relaxed text-negative-text">
          {error}
        </p>
      )}

      {enabled && loading && !data && (
        <div className="mt-4 space-y-2">
          <div className="skeleton h-3 w-full rounded" />
          <div className="skeleton h-3 w-[92%] rounded" />
          <div className="skeleton h-3 w-[70%] rounded" />
        </div>
      )}

      {enabled && !loading && !data && !error && (
        <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
          {t("点击「生成解读」，让 AI 分析")} {symbol} {t("当前")} {range}{" "}
          {t("周期的价格表现、关键观察与潜在风险。每次生成约需 5–15 秒。")}
        </p>
      )}

      {data && expanded && (
        <div className="mt-4 space-y-3 rise">
          <p className="text-[14px] leading-6 text-foreground/90">{data.summary}</p>

          {data.bullets.length > 0 && (
            <ul className="space-y-1.5">
              {data.bullets.map((bullet, index) => (
                <li key={index} className="flex gap-2 text-[13px] leading-5 text-foreground/80">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent/70" />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          )}

          {data.risks.length > 0 && (
            <div className="rounded-lg border border-negative/20 bg-negative-soft p-3">
              <p className="mb-1 text-[12.5px] font-medium text-negative-text">{t("风险提示")}</p>
              <ul className="space-y-1">
                {data.risks.map((risk, index) => (
                  <li key={index} className="text-[12.5px] leading-5 text-foreground/75">
                    · {risk}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.citations.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {data.citations.map((citation) => (
                <a
                  key={citation.url}
                  href={citation.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="max-w-[220px] truncate rounded-md border border-border bg-card px-2 py-1 text-[11.5px] text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                >
                  ↗ {citation.title}
                </a>
              ))}
            </div>
          )}

          <p className="text-[11.5px] text-muted-foreground/70">
            {data.model} · 生成于{" "}
            {formatTimeInZone(data.generatedAt, "Asia/Shanghai", {
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
            })}
            {data.cached ? " · 缓存结果" : ""} · AI 内容可能存在错误，不构成投资建议
          </p>
        </div>
      )}

    </section>
  );
}
