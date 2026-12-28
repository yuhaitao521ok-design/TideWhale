"use client";

import { useEffect, useState } from "react";

import type { AdminUserDetail } from "@/lib/admin-user-detail";
import { useI18n } from "@/lib/i18n";

/** 用户行展开后的详情。只有数量和时间，不显示具体自选股与提醒内容。 */
export default function UserDetail({ userId }: { userId: string }) {
  const { t } = useI18n();
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        setDetail((await response.json()) as AdminUserDetail);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [userId]);

  if (failed) return <p className="text-[13px] text-negative-text">{t("读取失败")}</p>;
  if (!detail) return <p className="text-[13px] text-muted-foreground">{t("加载中")}…</p>;

  const time = (value: string | null) =>
    value
      ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
      : "—";
  const count = (value: number | null) => (value === null ? "—" : value.toLocaleString());
  const { counts } = detail;
  const items = [
    { label: t("自选股"), value: count(counts.watchlist) },
    { label: t("价格提醒"), value: count(counts.alerts) },
    { label: t("活跃提醒"), value: count(counts.alertsActive) },
    { label: t("提醒触发"), value: count(counts.alertEvents) },
    { label: t("研究池"), value: count(counts.research) },
    { label: t("回测快照"), value: count(counts.backtests) },
    { label: t("分享链接"), value: count(counts.shares) },
  ];

  return (
    <div className="space-y-4 text-[13px]">
      <dl className="flex flex-wrap gap-x-8 gap-y-1">
        <div className="flex gap-2">
          <dt className="text-muted-foreground">{t("注册时间")}</dt>
          <dd className="num text-foreground">{time(detail.createdAt)}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-muted-foreground">{t("最近登录")}</dt>
          <dd className="num text-foreground">{time(detail.lastSignInAt)}</dd>
        </div>
      </dl>
      <dl className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-7">
        {items.map((item) => (
          <div key={item.label}>
            <dt className="text-[12px] text-muted-foreground">{item.label}</dt>
            <dd className="text-[18px] font-medium text-foreground">{item.value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="text-[12px] text-muted-foreground">{t("操作记录")}</p>
        {!detail.activity ? (
          <p className="mt-1 text-negative-text">{t("读取失败")}</p>
        ) : detail.activity.length === 0 ? (
          <p className="mt-1 text-muted-foreground">{t("暂无数据")}</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {detail.activity.map((row, index) => (
              <li key={`${row.createdAt}-${index}`} className="flex justify-between gap-3">
                <span className="truncate text-foreground">{row.action}</span>
                <span className="num shrink-0 text-muted-foreground">{time(row.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
