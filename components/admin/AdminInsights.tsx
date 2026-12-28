"use client";

import { useEffect, useState } from "react";

import AiUsage from "@/components/admin/AiUsage";
import { ChartCard, DailyColumns, RankBars } from "@/components/admin/InsightCharts";
import SegmentedControl from "@/components/SegmentedControl";
import type { AdminInsights as Insights, DayPoint, FeatureKey } from "@/lib/admin-insights";
import { useI18n } from "@/lib/i18n";

const FEATURE_LABELS: Record<FeatureKey, string> = {
  watchlist: "自选股",
  alerts: "价格提醒",
  research: "研究池",
  backtest: "回测",
  share: "分享",
};

const sum = (points: DayPoint[] | null) =>
  points ? points.reduce((total, point) => total + point.count, 0).toLocaleString() : undefined;

/** 数据分析：走势、功能使用、热门股票。只有汇总数字，看不到谁关注了什么。 */
export default function AdminInsights({ refreshKey }: { refreshKey: string }) {
  const { t } = useI18n();
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [data, setData] = useState<Insights | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    fetch(`/api/admin/insights?days=${days}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        setData((await response.json()) as Insights);
        setLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setFailed(true);
        setLoading(false);
      });
    return () => controller.abort();
  }, [days, refreshKey]);

  const people = (value: number) => `${value.toLocaleString()} ${t("人")}`;
  const share = (value: number) =>
    data?.totalUsers
      ? `${people(value)} · ${Math.round((value / data.totalUsers) * 100)}%`
      : people(value);
  const symbols = (rows: Insights["topWatched"]) =>
    rows && rows.map((row) => ({ key: row.symbol, label: row.symbol, value: row.users }));

  return (
    <div>
      <div className="mb-4 w-full max-w-[280px]">
        <SegmentedControl
          label={t("时间范围")}
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: `7 ${t("天")}` },
            { value: "30", label: `30 ${t("天")}` },
            { value: "90", label: `90 ${t("天")}` },
          ]}
        />
      </div>

      {failed && (
        <p className="mb-4 rounded-lg bg-negative-soft px-4 py-2.5 text-[13px] text-negative-text">
          {t("读取失败")}
        </p>
      )}
      {data?.truncated && (
        <p className="mb-4 text-[12.5px] text-muted-foreground">
          {t("数据较多，只统计了前 5000 条")}
        </p>
      )}

      {!data ? (
        loading && <p className="text-[13px] text-muted-foreground">{t("加载中")}…</p>
      ) : (
        <div
          aria-busy={loading}
          className={`grid items-start gap-4 transition-opacity lg:grid-cols-2 ${loading ? "opacity-60" : ""}`}
        >
          <ChartCard
            title={t("新注册")}
            value={sum(data.signups)}
            hint={t("每天新注册的用户数")}
          >
            <DailyColumns label={t("新注册")} points={data.signups} />
          </ChartCard>
          <ChartCard
            title={t("功能使用")}
            hint={t("用过该功能的人数；只有默认自选的不算")}
          >
            <RankBars
              max={data.totalUsers}
              format={share}
              rows={data.features.map((item) => ({
                key: item.key,
                label: t(FEATURE_LABELS[item.key]),
                value: item.users,
              }))}
            />
          </ChartCard>
          <ChartCard
            title={t("提醒触发")}
            value={sum(data.alertEvents)}
            hint={t("每天触发的价格提醒次数")}
          >
            <DailyColumns label={t("提醒触发")} points={data.alertEvents} />
          </ChartCard>
          <ChartCard
            title={t("任务失败")}
            value={sum(data.jobFailures)}
            hint={t("定时任务记录只保留 7 天，这里固定显示最近 7 天")}
          >
            <DailyColumns label={t("任务失败")} points={data.jobFailures} tone="negative" />
          </ChartCard>
          <ChartCard
            title={t("自选最多的股票")}
            hint={t("按人数排名；新用户默认自带 8 只，会排得靠前")}
          >
            <RankBars rows={symbols(data.topWatched)} format={people} />
          </ChartCard>
          <ChartCard title={t("提醒最多的股票")} hint={t("按设置了提醒的人数排名")}>
            <RankBars rows={symbols(data.topAlerted)} format={people} />
          </ChartCard>
          <h2 className="mt-3 text-[17px] font-bold text-foreground lg:col-span-2">{t("AI 用量")}</h2>
          <AiUsage usage={data.ai} />
        </div>
      )}
    </div>
  );
}
