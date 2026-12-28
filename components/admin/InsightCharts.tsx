"use client";

import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import type { DayPoint } from "@/lib/admin-insights";

/** 1 / 2 / 5 × 10ⁿ 取整的坐标上限，且为偶数，保证中间刻度是整数 */
function niceMax(value: number): number {
  if (value <= 2) return 2;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 3, 4, 6, 8, 10].find((item) => item * power >= value) ?? 10;
  const max = step * power;
  return max % 2 === 0 ? max : max + 1;
}

const shortDate = (date: string) => date.slice(5).replace("-", "/");

export function ChartCard({
  title,
  value,
  hint,
  children,
}: {
  title: string;
  value?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="tech-card min-w-0 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-bold text-foreground">{title}</h2>
        {value && <span className="text-[20px] font-medium text-foreground">{value}</span>}
      </div>
      {hint && <p className="mt-0.5 text-[12px] text-muted-foreground">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** 每天一根柱子；悬停、触摸或方向键查看某一天，下方可展开成表格 */
export function DailyColumns({
  label,
  points,
  tone = "accent",
}: {
  label: string;
  points: DayPoint[] | null;
  tone?: "accent" | "negative";
}) {
  const { t } = useI18n();
  const [active, setActive] = useState<number | null>(null);

  if (!points) return <p className="text-[13px] text-negative-text">{t("读取失败")}</p>;

  const max = niceMax(Math.max(...points.map((point) => point.count)));
  const total = points.reduce((sum, point) => sum + point.count, 0);
  const fill = tone === "accent" ? "bg-accent" : "bg-negative";
  const current = active === null ? null : points[active];
  const middle = points[Math.floor((points.length - 1) / 2)];

  function pick(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - box.left) / box.width) * points!.length);
    setActive(Math.min(points!.length - 1, Math.max(0, index)));
  }

  function step(event: React.KeyboardEvent) {
    const move = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!move) return;
    event.preventDefault();
    setActive((prev) =>
      Math.min(points!.length - 1, Math.max(0, (prev ?? points!.length - 1) + move)),
    );
  }

  return (
    <div>
      <div className="flex gap-2">
        <div
          aria-hidden
          className="num flex h-36 w-7 shrink-0 flex-col justify-between text-right text-[11px] leading-none text-muted-foreground"
        >
          <span>{max.toLocaleString()}</span>
          <span>{(max / 2).toLocaleString()}</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            role="group"
            tabIndex={0}
            aria-label={`${label}：${total}`}
            onPointerMove={pick}
            onPointerDown={pick}
            onPointerLeave={() => setActive(null)}
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible")) setActive(points.length - 1);
            }}
            onBlur={() => setActive(null)}
            onKeyDown={step}
            className="relative h-36 touch-pan-y rounded-sm"
          >
            {[0, 50, 100].map((top) => (
              <span
                key={top}
                aria-hidden
                className="absolute inset-x-0 h-px bg-border"
                style={{ top: `${top}%` }}
              />
            ))}
            <div aria-hidden className="absolute inset-0 flex items-end">
              {points.map((point, index) => (
                <span key={point.date} className="flex h-full flex-1 items-end justify-center px-px">
                  <span
                    className={`w-full max-w-6 rounded-t ${fill} ${
                      active !== null && active !== index ? "opacity-45" : ""
                    }`}
                    style={{
                      height: `${(point.count / max) * 100}%`,
                      minHeight: point.count ? 2 : 0,
                    }}
                  />
                </span>
              ))}
            </div>
            {current && active !== null && (
              <div
                role="status"
                className="pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-lg border border-border bg-card px-2.5 py-1.5 text-[12px] shadow-md"
                style={
                  active < points.length / 2
                    ? { left: `calc(${((active + 1) / points.length) * 100}% + 6px)` }
                    : { right: `calc(${(1 - active / points.length) * 100}% + 6px)` }
                }
              >
                <span className="num font-semibold text-foreground">
                  {current.count.toLocaleString()}
                </span>
                <span className="num ml-2 text-muted-foreground">{shortDate(current.date)}</span>
              </div>
            )}
          </div>
          <div
            aria-hidden
            className="num mt-1.5 flex justify-between text-[11px] text-muted-foreground"
          >
            <span>{shortDate(points[0].date)}</span>
            <span>{shortDate(middle.date)}</span>
            <span>{shortDate(points[points.length - 1].date)}</span>
          </div>
        </div>
      </div>
      <details className="mt-3 text-[12px] text-muted-foreground">
        <summary className="cursor-pointer hover:text-foreground">{t("查看表格")}</summary>
        <div className="scroll-thin mt-2 max-h-40 overflow-y-auto">
          <table className="num w-full">
            <thead className="sr-only">
              <tr>
                <th>{t("日期")}</th>
                <th>{label}</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((point) => (
                <tr key={point.date} className="border-t border-border">
                  <td className="py-1">{point.date}</td>
                  <td className="py-1 text-right text-foreground">{point.count.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** 横向条形：名称和数值直接写在旁边，不需要悬停 */
export function RankBars({
  rows,
  max,
  format,
}: {
  /** text：代替默认的数值文字 */
  rows: Array<{ key: string; label: string; value: number | null; text?: string }> | null;
  /** 满格代表多少；不传则以最大值为满格 */
  max?: number | null;
  format?: (value: number) => string;
}) {
  const { t } = useI18n();
  if (!rows) return <p className="text-[13px] text-negative-text">{t("读取失败")}</p>;
  if (rows.length === 0) return <p className="text-[13px] text-muted-foreground">{t("暂无数据")}</p>;

  const full = Math.max(1, max ?? 0, ...rows.map((row) => row.value ?? 0));
  return (
    <ul className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 text-[13px]">
      {rows.map((row) => (
        <li key={row.key} className="contents">
          <span className="text-foreground">{row.label}</span>
          <span aria-hidden className="h-3">
            <span
              className="block h-full rounded-r bg-accent"
              style={{ width: `${((row.value ?? 0) / full) * 100}%` }}
            />
          </span>
          <span className="num text-right text-[12.5px] text-muted-foreground">
            {row.value === null ? t("读取失败") : row.text ? row.text : format ? format(row.value) : row.value}
          </span>
        </li>
      ))}
    </ul>
  );
}
