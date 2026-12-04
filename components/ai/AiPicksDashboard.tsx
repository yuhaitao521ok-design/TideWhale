"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import PageShell from "@/components/PageShell";
import type { AiPick, AiPicksResponse } from "@/lib/ai-picks";
import { formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/**
 * AI 选股（会员页）。
 *
 * 数据来自 `/api/ai/picks`：服务端拉候选池日线 → 算因子 → 让模型横向比较 → 校验后返回。
 * 页面只做呈现，所有判断都在服务端，避免「前端能造假数据」的印象。
 */

/** 接口错误码 → 中文源文案（渲染时再 t()，切换语言时已显示的错误也会跟着变） */
const ERROR_TEXT: Record<string, string> = {
  unauthorized: "请先登录",
  auth_disabled: "认证未启用",
  vip_required: "AI 选股是 VIP 1 专属功能",
  llm_unavailable: "未配置 AI 服务密钥，AI 选股暂不可用",
  rate_limited: "请求过于频繁，请稍后再试",
  invalid_model_output: "模型返回格式异常，请重新生成",
  insufficient_market_data: "行情数据不足，暂时无法生成榜单",
  ai_picks_failed: "AI 选股生成失败，请稍后重试",
};

const SYMBOL_RE = /^[A-Za-z][A-Za-z0-9.-]{0,11}$/;
const MAX_EXTRA = 8;

function parseSymbols(raw: string): string[] {
  const output: string[] = [];
  for (const token of raw.split(/[\s,，、]+/)) {
    const symbol = token.trim().toUpperCase();
    if (!symbol || !SYMBOL_RE.test(symbol) || output.includes(symbol)) continue;
    output.push(symbol);
    if (output.length >= MAX_EXTRA) break;
  }
  return output;
}

function timeLabel(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--";
  return date.toLocaleString(locale === "en" ? "en-US" : "zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toneClass(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "text-muted-foreground";
  return value >= 0 ? "text-positive-text" : "text-negative-text";
}

const percent = (value: number | null, digits = 1): string =>
  value === null || !Number.isFinite(value)
    ? "--"
    : `${value > 0 ? "+" : ""}${value.toFixed(digits)}%`;

export default function AiPicksDashboard() {
  const { t, locale } = useI18n();
  const [data, setData] = useState<AiPicksResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [extra, setExtra] = useState<string[]>([]);
  const [showFactors, setShowFactors] = useState(false);

  const load = useCallback(async (symbols: string[]) => {
    setLoading(true);
    setError(null);
    try {
      const query = symbols.length > 0 ? `?symbols=${encodeURIComponent(symbols.join(","))}` : "";
      const response = await fetch(`/api/ai/picks${query}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as { code?: string };
      if (!response.ok) {
        setData(null);
        setError(ERROR_TEXT[payload.code ?? ""] ?? ERROR_TEXT.ai_picks_failed);
        return;
      }
      setData(payload as unknown as AiPicksResponse);
    } catch {
      setData(null);
      setError("网络异常，请稍后重试");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(extra);
  }, [load, extra]);

  function addSymbols() {
    const next = parseSymbols(input);
    if (next.length === 0) return;
    setExtra((prev) => [...new Set([...prev, ...next])].slice(0, MAX_EXTRA));
    setInput("");
  }

  const picks = data?.picks ?? [];
  const avoid = data?.avoid ?? [];

  return (
    <PageShell
      title={t("AI 选股")}
      description={t("会员专享 · 因子表 + 模型横向比较，每日榜单与回避清单")}
      actions={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowFactors((prev) => !prev)}
            className="h-7 rounded-md border border-border px-2 text-[12px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
          >
            {showFactors ? t("隐藏因子表") : t("查看因子表")}
          </button>
          <button
            type="button"
            onClick={() => void load(extra)}
            disabled={loading}
            className="h-7 rounded-md border border-border px-2 text-[12px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:opacity-40"
          >
            {loading ? t("生成中…") : t("重新生成")}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <section className="rounded-xl border border-border bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] text-muted-foreground">{t("追加候选标的")}</span>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addSymbols();
                }
              }}
              placeholder={t("例如 SMCI, ARM（最多 8 个）")}
              className="h-8 w-[220px] rounded-lg border border-border bg-background px-2.5 text-[13px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/60 focus:border-accent focus:ring-4 focus:ring-accent/10"
            />
            <button
              type="button"
              onClick={addSymbols}
              className="h-8 rounded-lg bg-accent px-3 text-[12.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
            >
              {t("加入并重新生成")}
            </button>
            {extra.map((symbol) => (
              <button
                key={symbol}
                type="button"
                onClick={() => setExtra((prev) => prev.filter((item) => item !== symbol))}
                title={t("移除")}
                className="inline-flex h-6 items-center gap-1 rounded-md bg-accent-soft px-1.5 text-[12px] text-accent"
              >
                {symbol}
                <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11.5px] leading-4 text-muted-foreground">
            {t("默认从 24 只高流动性标的中挑选；同一候选池 10 分钟内复用一次模型调用。")}
          </p>
        </section>

        {loading && !data ? (
          <div className="space-y-3">
            <div className="skeleton h-[92px] rounded-xl" />
            <div className="grid gap-3 md:grid-cols-2">
              <div className="skeleton h-[220px] rounded-xl" />
              <div className="skeleton h-[220px] rounded-xl" />
            </div>
          </div>
        ) : error ? (
          <section className="rounded-xl border border-border bg-card p-4">
            <p role="alert" className="text-[13px] text-negative-text">
              {t(error)}
            </p>
            <Link
              href="/"
              className="mt-2 inline-flex h-7 items-center rounded-md border border-border px-2 text-[12px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
            >
              {t("返回行情")}
            </Link>
          </section>
        ) : data ? (
          <>
            <section className="rounded-xl border border-accent/25 bg-accent-soft px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12.5px] font-medium text-accent">{t("AI 综述")}</p>
                <span className="num text-[11.5px] text-muted-foreground">
                  {data.model} · {timeLabel(data.generatedAt, locale)}
                  {data.cached ? ` · ${t("缓存")}` : ""}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] leading-6 text-foreground/90">
                {data.marketView || t("模型没有给出整体判断。")}
              </p>
            </section>

            <section className="grid gap-3 md:grid-cols-2">
              {picks.map((pick, index) => (
                <PickCard key={pick.symbol} pick={pick} rank={index + 1} />
              ))}
            </section>

            {avoid.length > 0 && (
              <section className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                  <h2 className="text-[13.5px] font-medium">{t("建议回避")}</h2>
                  <span className="text-[11.5px] text-muted-foreground">
                    {t("模型认为当下风险收益不占优")}
                  </span>
                </div>
                <ul className="divide-y divide-border">
                  {avoid.map((item) => (
                    <li key={item.symbol} className="flex items-baseline gap-2 px-4 py-2">
                      <Link
                        href={`/?symbol=${encodeURIComponent(item.symbol)}`}
                        className="num w-[64px] shrink-0 text-[13px] font-medium text-foreground hover:text-accent"
                      >
                        {item.symbol}
                      </Link>
                      <span className="text-[12.5px] leading-5 text-muted-foreground">
                        {item.reason}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {showFactors && <FactorTable factors={data.factors} />}

            {data.citations.length > 0 && (
              <section className="rounded-xl border border-border bg-card px-4 py-3">
                <p className="text-[12.5px] font-medium text-foreground">{t("引用来源")}</p>
                <ul className="mt-1.5 space-y-1">
                  {data.citations.map((item) => (
                    <li key={item.url} className="truncate text-[12px]">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-accent hover:underline"
                      >
                        {item.title || item.url}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : null}

        <p className="text-[11.5px] leading-5 text-muted-foreground">
          {t(
            "AI 结论由模型基于因子表生成，可能出错；只作研究参考，不构成投资建议。因子口径：6 个月日线，动量为区间涨幅，波动按 252 交易日年化。",
          )}
        </p>

      </div>
    </PageShell>
  );
}

/* ------------------------------- 推荐卡片 -------------------------------- */

function PickCard({ pick, rank }: { pick: AiPick; rank: number }) {
  const { t } = useI18n();
  const score = Math.max(0, Math.min(100, pick.score));

  return (
    <article className="relative overflow-hidden rounded-xl border border-border bg-card p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-[12px] font-semibold text-accent">
            {rank}
          </span>
          <Link
            href={`/?symbol=${encodeURIComponent(pick.symbol)}`}
            className="num truncate text-[16px] font-medium tracking-wide text-foreground transition-colors hover:text-accent"
          >
            {pick.symbol}
          </Link>
          {pick.horizon ? (
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {pick.horizon}
            </span>
          ) : null}
        </div>
        <span className="num shrink-0 text-[15px] font-semibold text-accent">{score}</span>
      </div>

      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${pick.symbol} ${t("评分")} ${score}`}
      >
        <span
          className="block h-full rounded-full bg-[linear-gradient(90deg,var(--accent),#22d3ee)]"
          style={{ width: `${Math.max(4, score)}%` }}
        />
      </div>

      <p className="mt-2.5 text-[12.5px] leading-5 text-foreground/85">{pick.thesis}</p>

      {pick.catalysts.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {pick.catalysts.map((item) => (
            <li key={item} className="flex gap-1.5 text-[11.5px] leading-4">
              <span aria-hidden="true" className="text-positive-text">
                ▲
              </span>
              <span className="text-foreground/75">{item}</span>
            </li>
          ))}
        </ul>
      )}

      {pick.risks.length > 0 && (
        <ul className="mt-1.5 space-y-0.5">
          {pick.risks.map((item) => (
            <li key={item} className="flex gap-1.5 text-[11.5px] leading-4">
              <span aria-hidden="true" className="text-negative-text">
                ▼
              </span>
              <span className="text-muted-foreground">{item}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/* ------------------------------- 因子表 ---------------------------------- */

function FactorTable({ factors }: { factors: AiPicksResponse["factors"] }) {
  const { t } = useI18n();

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 className="text-[13.5px] font-medium">{t("模型看到的因子表")}</h2>
        <span className="text-[11.5px] text-muted-foreground">
          {factors.length} {t("只")} · {t("6 个月日线")}
        </span>
      </div>
      <div className="max-h-[420px] overflow-auto scroll-thin">
        <table className="w-full min-w-[560px] text-[12.5px]">
          <thead className="sticky top-0 bg-card/95 backdrop-blur">
            <tr className="text-[11.5px] text-muted-foreground">
              <th className="px-3 py-1.5 text-left font-medium">{t("代码")}</th>
              <th className="px-2 py-1.5 text-right font-medium">{t("最新价")}</th>
              <th className="px-2 py-1.5 text-right font-medium">{t("20 日")}</th>
              <th className="px-2 py-1.5 text-right font-medium">{t("60 日")}</th>
              <th className="px-2 py-1.5 text-right font-medium">{t("年化波动")}</th>
              <th className="px-2 py-1.5 text-right font-medium">{t("最大回撤")}</th>
              <th className="px-3 py-1.5 text-right font-medium">{t("区间位置")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {factors.map((row) => (
              <tr key={row.symbol} className="transition-colors hover:bg-muted/40">
                <td className="px-3 py-1.5">
                  <Link
                    href={`/?symbol=${encodeURIComponent(row.symbol)}`}
                    className="num font-medium text-foreground hover:text-accent"
                  >
                    {row.symbol}
                  </Link>
                </td>
                <td className="num px-2 py-1.5 text-right text-foreground/80">
                  {row.last === null ? "--" : formatNumber(row.last, 2)}
                </td>
                <td className={`num px-2 py-1.5 text-right ${toneClass(row.ret20)}`}>
                  {percent(row.ret20)}
                </td>
                <td className={`num px-2 py-1.5 text-right ${toneClass(row.ret60)}`}>
                  {percent(row.ret60)}
                </td>
                <td className="num px-2 py-1.5 text-right text-foreground/80">
                  {percent(row.volatility)}
                </td>
                <td className="num px-2 py-1.5 text-right text-negative-text">
                  {percent(row.maxDrawdown)}
                </td>
                <td className="num px-3 py-1.5 text-right text-foreground/80">
                  {row.position === null ? "--" : `${formatNumber(row.position, 0)}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-2 text-[11.5px] leading-4 text-muted-foreground">
        {t("区间位置 = 现价在这半年最低与最高之间的位置：100% 表示就在区间高点。")}
      </p>
    </section>
  );
}

