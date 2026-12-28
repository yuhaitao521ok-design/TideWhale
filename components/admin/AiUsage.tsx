"use client";

import { ChartCard, DailyColumns, RankBars } from "@/components/admin/InsightCharts";
import type { AiUsage as Usage } from "@/lib/admin-insights";
import { useI18n } from "@/lib/i18n";
import type { FreeQuota, LlmFeature, LlmOutcome } from "@/lib/llm-usage";

const FEATURE_LABELS: Record<LlmFeature, string> = {
  insight: "AI 解读",
  picks: "AI 选股",
  quote: "报价兜底",
  translate: "新闻翻译",
};

const OUTCOME_LABELS: Record<LlmOutcome, string> = {
  ok: "成功",
  busy: "模型繁忙",
  quota: "额度用完",
  timeout: "超时",
  failed: "其他失败",
};

/** 用掉八成就提醒 */
const WARN_RATIO = 0.8;

function QuotaMeter({ quota }: { quota: FreeQuota }) {
  const { t } = useI18n();
  const ratio = Math.min(1, quota.used / quota.limit);
  const low = ratio >= WARN_RATIO;
  return (
    <div>
      <p className="text-[13px] text-muted-foreground">
        <span className="num text-[28px] font-medium text-foreground">
          {quota.remaining.toLocaleString()}
        </span>{" "}
        {t("次可用")}
      </p>
      <div
        role="meter"
        aria-label={t("今日免费额度")}
        aria-valuemin={0}
        aria-valuemax={quota.limit}
        aria-valuenow={Math.min(quota.used, quota.limit)}
        className="mt-3 h-3 overflow-hidden rounded bg-muted"
      >
        <span
          className={`block h-full rounded-r ${low ? "bg-negative" : "bg-accent"}`}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
      <p className="num mt-2 text-[12.5px] text-muted-foreground">
        {t("已用")} {quota.used.toLocaleString()} / {quota.limit.toLocaleString()}
      </p>
      {low && (
        <p className="mt-3 rounded-lg bg-negative-soft px-3 py-2 text-[12.5px] text-negative-text">
          {quota.remaining > 0
            ? t("今天的免费次数快用完了")
            : t("今天的免费次数已用完，AI 功能要等重置后才能用")}
        </p>
      )}
    </div>
  );
}

/** AI 用量：免费额度、每天请求数，以及按模型、功能、结果的分布 */
export default function AiUsage({ usage }: { usage: Usage }) {
  const { t } = useI18n();
  const times = (value: number) => `${value.toLocaleString()} ${t("次")}`;
  const total = usage.daily?.reduce((sum, point) => sum + point.count, 0);
  const failed = usage.failures?.reduce((sum, point) => sum + point.count, 0);

  return (
    <>
      {usage.quota !== "unsupported" && (
        <ChartCard title={t("今日免费额度")} hint={t("OpenRouter 实时数据，每天北京时间 8:00 重置")}>
          {usage.quota ? (
            <QuotaMeter quota={usage.quota} />
          ) : (
            <p className="text-[13px] text-negative-text">{t("读取失败")}</p>
          )}
        </ChartCard>
      )}
      <ChartCard title={t("各模型用量")} hint={t("请求次数和成功率")}>
        <RankBars
          rows={
            usage.models &&
            usage.models.map((row) => ({
              key: row.model,
              label: (row.model.split("/").pop() ?? row.model).replace(/:free$/, ""),
              value: row.calls,
              text: `${times(row.calls)} · ${Math.round((row.ok / row.calls) * 100)}%`,
            }))
          }
        />
      </ChartCard>
      <ChartCard
        title={t("AI 请求")}
        value={total?.toLocaleString()}
        hint={t("每天向模型发出的请求数，含失败；从本功能上线起记录")}
      >
        <DailyColumns label={t("AI 请求")} points={usage.daily} />
      </ChartCard>
      <ChartCard
        title={t("AI 失败")}
        value={failed?.toLocaleString()}
        hint={t("失败后会自动换备用模型，用户不一定会看到")}
      >
        <DailyColumns label={t("AI 失败")} points={usage.failures} tone="negative" />
      </ChartCard>
      <ChartCard title={t("AI 用在哪里")} hint={t("各功能的请求次数")}>
        <RankBars
          format={times}
          rows={
            usage.features &&
            usage.features.map((row) => ({
              key: row.key,
              label: t(FEATURE_LABELS[row.key]),
              value: row.calls,
            }))
          }
        />
      </ChartCard>
      <ChartCard title={t("请求结果")} hint={t("模型繁忙和额度用完是失败的常见原因")}>
        <RankBars
          format={times}
          rows={
            usage.outcomes &&
            usage.outcomes.map((row) => ({
              key: row.key,
              label: t(OUTCOME_LABELS[row.key]),
              value: row.calls,
            }))
          }
        />
      </ChartCard>
    </>
  );
}
