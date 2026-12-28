"use client";

import { useI18n } from "@/lib/i18n";

import { useCallback, useEffect, useState } from "react";
import type { InsightResponse, RangeKey } from "@/lib/types";
import { formatTimeInZone } from "@/lib/format";
import type { ModelInfo, ModelStatus } from "@/lib/llm-status";

interface InsightPanelProps {
  symbol: string;
  range: RangeKey;
  enabled: boolean;
  /** model 为空表示自动选择 */
  onRequest: (model: string) => Promise<void>;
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

const MODEL_KEY = "data-insider:insight-model";

const STATUS_LABEL: Record<ModelStatus, string> = {
  available: "可用",
  online: "在线",
  busy: "拥挤",
  unavailable: "不可用",
  unknown: "状态未知",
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
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [model, setModel] = useState("");

  const loadModels = useCallback(async () => {
    try {
      const response = await fetch("/api/ai/models", { cache: "no-store" });
      if (!response.ok) return;
      const body = (await response.json()) as { models?: ModelInfo[] };
      setModels(body.models ?? []);
    } catch {
      // 状态只是辅助信息，读不到时保留原有列表，不影响生成
    }
  }, []);

  useEffect(() => {
    try {
      setModel(window.localStorage.getItem(MODEL_KEY) ?? "");
    } catch {
      // localStorage 不可用时使用自动
    }
  }, []);

  // 首次进入及每次生成结束后刷新：刚才的真实调用结果会反映到状态里
  useEffect(() => {
    if (enabled && !loading) void loadModels();
  }, [enabled, loading, loadModels]);

  // 之前选的模型可能已被移除
  const selectedModel = models.some((item) => item.id === model) ? model : "";

  const chooseModel = (next: string) => {
    setModel(next);
    try {
      window.localStorage.setItem(MODEL_KEY, next);
    } catch {
      // 忽略：本次会话内仍然生效
    }
  };

  return (
    <section className="tech-card p-4 sm:p-5">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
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
            <h2 className="text-[15px] font-bold">{t("AI 解读")}</h2>
            <p className="text-[12.5px] text-muted-foreground">
              {symbol} · {t("由 AI 生成，仅供参考")}
            </p>
          </div>
        </div>

        {data && (
          <span
            className={`ml-auto shrink-0 rounded-full border px-2 sm:ml-0 py-0.5 text-[11.5px] ${SENTIMENT[data.sentiment].className}`}
          >
            <span
              className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${SENTIMENT[data.sentiment].dot}`}
            />
            {SENTIMENT[data.sentiment].label}
          </span>
        )}

        <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
          {enabled && models.length > 1 && (
            <select
              value={selectedModel}
              onChange={(event) => chooseModel(event.target.value)}
              disabled={loading}
              aria-label={t("AI 模型")}
              title={t("「可用」表示刚刚成功过；「在线」表示服务正常，但免费额度可能拥挤")}
              className="h-8 min-w-0 flex-1 rounded-lg sm:max-w-[220px] border border-border bg-card px-1.5 text-[12.5px] text-foreground outline-none disabled:opacity-50"
            >
              <option value="">{t("自动选择模型")}</option>
              {models.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {t(STATUS_LABEL[item.status])}
                </option>
              ))}
            </select>
          )}
          {enabled && (
            <button
              type="button"
              onClick={() => void onRequest(selectedModel)}
              disabled={loading}
              className="h-8 shrink-0 rounded-lg bg-accent px-3.5 text-[13px] font-medium text-accent-foreground transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? "生成中…" : data ? "重新生成" : "生成解读"}
            </button>
          )}
          {data && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="h-8 shrink-0 rounded-lg border border-border px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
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
          {t(error)}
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
          <p className="max-w-[72ch] text-[15px] leading-7 text-foreground">{data.summary}</p>

          {data.bullets.length > 0 && (
            <ul className="space-y-1.5">
              {data.bullets.map((bullet, index) => (
                <li key={index} className="flex gap-2 max-w-[72ch] text-[14px] leading-6 text-foreground/85">
                  <span className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-accent/70" />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          )}

          {data.risks.length > 0 && (
            <div className="rounded-lg bg-negative-soft p-3.5">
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
