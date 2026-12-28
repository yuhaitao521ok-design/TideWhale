"use client";

import { useEffect, useMemo, useState } from "react";

import type { ResearchRow } from "@/components/research/types";
import { formatPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { placeLabels, type LabelBox } from "@/lib/scatter-labels";

interface RiskReturnScatterProps {
  rows: ResearchRow[];
  focusSymbol: string | null;
  onFocus: (symbol: string) => void;
}

type ScatterPoint = {
  symbol: string;
  /** 年化波动（%） */
  x: number;
  /** 年化收益（%）；整个区间都不足半年时改用区间收益 */
  y: number;
  sharpe: number | null;
  maxDrawdown: number | null;
};

/** 让刻度落在 1 / 2 / 2.5 / 5 × 10^k 上，读数才是整数 */
function niceStep(span: number, target = 4): number {
  if (!Number.isFinite(span) || span <= 0) return 1;
  const raw = span / target;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const factor =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  return factor * magnitude;
}

function ticksFor(min: number, max: number, step: number): number[] {
  const start = Math.ceil(min / step) * step;
  const out: number[] = [];
  for (let value = start; value <= max + step * 1e-6; value += step) {
    out.push(Number(value.toFixed(6)));
  }
  return out;
}

function tickLabel(value: number, step: number): string {
  const decimals = step < 0.5 ? 1 : 0;
  return `${value.toFixed(decimals)}%`;
}

/**
 * 收益-风险象限：横轴年化波动，纵轴年化收益（区间不足半年时用区间收益），越靠左上性价比越高。
 *
 * 这次的升级点：
 *  1. 两轴都有刻度 + 网格线，能读出具体数值（原来只有轴标题）；
 *  2. 四个象限写了名字，「最优 / 最差」一眼可辨；
 *  3. 画出池内**有效边界**（没有被别人「更低波动还更高收益」压住的点连成的线）；
 *  4. 点的颜色深浅随 |夏普| 变化，差距大小能看出来；
 *  5. 卡片只在「指针停在点上 / 手指按住点 / 键盘聚焦」时出现，移开或抬手立刻消失（不再一直挂一张）；
 *  6. 每个点都尽量带标签，自动换方向避开别的标签（lib/scatter-labels.ts），实在放不下才省略。
 */
export default function RiskReturnScatter({ rows, focusSymbol, onFocus }: RiskReturnScatterProps) {
  const { t } = useI18n();
  const [hovered, setHovered] = useState<string | null>(null);

  /**
   * 触屏没有 hover：手指抬起后浏览器不一定再补 pointerleave，最后按下的那只就会一直挂着。
   * 这里在 window 上兜一层——非鼠标指针的抬起 / 取消、以及窗口失焦都清掉；
   * 鼠标交给 onPointerEnter / onPointerLeave，避免误伤「鼠标还停在点上」的悬停态。
   */
  useEffect(() => {
    const clearForTouch = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") setHovered(null);
    };
    const clearAll = () => setHovered(null);
    window.addEventListener("pointerup", clearForTouch);
    window.addEventListener("pointercancel", clearForTouch);
    window.addEventListener("blur", clearAll);
    return () => {
      window.removeEventListener("pointerup", clearForTouch);
      window.removeEventListener("pointercancel", clearForTouch);
      window.removeEventListener("blur", clearAll);
    };
  }, []);

  // 年化和区间收益不能混在同一根轴上：有标的能年化就全用年化，否则全用区间收益
  const annualized = rows.some((row) => row.metrics.annualReturn !== null);
  const returnLabel = annualized ? t("年化收益") : t("区间收益");

  const points = useMemo<ScatterPoint[]>(
    () =>
      rows
        .map((row) => ({
          symbol: row.symbol,
          x: row.metrics.volatility,
          y: annualized ? row.metrics.annualReturn : row.metrics.totalReturn,
          sharpe: row.metrics.sharpe,
          maxDrawdown: row.metrics.maxDrawdown,
        }))
        .filter((point): point is ScatterPoint => point.x !== null && point.y !== null),
    [rows, annualized],
  );
  const skipped = rows.filter((row) => !points.some((point) => point.symbol === row.symbol));

  if (points.length < 2) {
    return (
      <p className="px-4 py-6 text-[13px] text-muted-foreground">
        {rows.length === 0 ? t("暂无数据") : t("样本不足，至少 2 只标的才有象限图")}
      </p>
    );
  }

  const width = 560;
  const height = 300;
  const pad = { top: 18, right: 16, bottom: 30, left: 44 };

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);

  // 波动不会为负，横轴仍从 0 起，避免「低波动」被裁到轴上
  const xStep = niceStep(Math.max(...xs) * 1.12 || 1);
  const xMin = 0;
  const xMax = Math.max(xStep, Math.ceil((Math.max(...xs) * 1.08) / xStep) * xStep);

  const yRawMin = Math.min(0, ...ys);
  const yRawMax = Math.max(0, ...ys);
  const ySpanRaw = (yRawMax - yRawMin) * 1.15 || 1;
  const yStep = niceStep(ySpanRaw);
  const yMin = Math.min(0, Math.floor((yRawMin - ySpanRaw * 0.06) / yStep) * yStep);
  const yMax = Math.max(yStep, Math.ceil((yRawMax + ySpanRaw * 0.06) / yStep) * yStep);

  const xSpan = xMax - xMin || 1;
  const ySpan = yMax - yMin || 1;

  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle];
  };
  const xMid = median(xs);
  const yMid = median(ys);

  const px = (value: number) => pad.left + ((value - xMin) / xSpan) * (width - pad.left - pad.right);
  const py = (value: number) => height - pad.bottom - ((value - yMin) / ySpan) * (height - pad.top - pad.bottom);
  /** 象限文字夹在画布内，避免中位数贴近边缘时跑出去 */
  const clampY = (value: number) => Math.min(height - pad.bottom - 4, Math.max(pad.top + 11, value));

  // 有效边界：按波动升序保留「收益创出新高」的点（没有被别人同时压住）
  const frontier: ScatterPoint[] = [];
  {
    let bestY = Number.NEGATIVE_INFINITY;
    for (const point of [...points].sort((a, b) => a.x - b.x || b.y - a.y)) {
      if (point.y > bestY) {
        frontier.push(point);
        bestY = point.y;
      }
    }
  }

  const quadrantTop = clampY(py(yMid) - 8);
  const quadrantBottom = clampY(py(yMid) + 15);
  // 象限名称占的位置（中文约 11px 一个字，其它约 6px），标签不压在上面
  const textWidth = (text: string) =>
    [...text].reduce((sum, char) => sum + (char > "\u2e7f" ? 11 : 6), 0);
  const quadrantBox = (text: string, y: number, side: "left" | "right"): LabelBox => {
    const left =
      side === "left" ? pad.left + 8 : width - pad.right - 8 - textWidth(text);
    return { left, right: left + textWidth(text), top: y - 10, bottom: y + 3 };
  };
  const quadrantBoxes = [
    quadrantBox(t("低波高收 · 最优"), quadrantTop, "left"),
    quadrantBox(t("高波高收"), quadrantTop, "right"),
    quadrantBox(t("低波低收"), quadrantBottom, "left"),
    quadrantBox(t("高波低收 · 最差"), quadrantBottom, "right"),
  ];
  const labels = placeLabels(
    [...points]
      .sort((a, b) => {
        if (a.symbol === focusSymbol) return -1;
        if (b.symbol === focusSymbol) return 1;
        return (b.sharpe ?? -99) - (a.sharpe ?? -99);
      })
      .map((point) => ({ id: point.symbol, x: px(point.x), y: py(point.y) })),
    { left: pad.left, right: width - pad.right, top: pad.top, bottom: height - pad.bottom },
    quadrantBoxes,
  );
  // 信息卡片只跟「当前真正停留在上面的那一只」走：没有悬停 / 没有按住就没有卡片。
  // focusSymbol 只用来把表格选中的那只标出来（点更大、有描边、带标签），不再顺带弹出卡片。
  const activePoint = hovered ? (points.find((point) => point.symbol === hovered) ?? null) : null;

  return (
    <div className="p-3">
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="block w-full"
          role="img"
          aria-label={`${t("收益-风险象限")}：${t("年化波动")} / ${returnLabel}`}
        >
          <rect
            x={pad.left}
            y={pad.top}
            width={width - pad.left - pad.right}
            height={height - pad.top - pad.bottom}
            fill="var(--muted)"
            fillOpacity="0.22"
            rx="6"
          />

          {/* 刻度 + 网格线：能读出具体数值 */}
          {ticksFor(xMin, xMax, xStep).map((value) => (
            <g key={`x-${value}`}>
              <line
                x1={px(value)}
                x2={px(value)}
                y1={pad.top}
                y2={height - pad.bottom}
                stroke="var(--border)"
                strokeOpacity="0.55"
              />
              <text
                x={px(value)}
                y={height - pad.bottom + 13}
                fontSize="10.5"
                fill="var(--muted-foreground)"
                textAnchor="middle"
              >
                {tickLabel(value, xStep)}
              </text>
            </g>
          ))}
          {ticksFor(yMin, yMax, yStep).map((value) => (
            <g key={`y-${value}`}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={py(value)}
                y2={py(value)}
                stroke="var(--border)"
                strokeOpacity="0.55"
              />
              <text
                x={pad.left - 6}
                y={py(value) + 3.5}
                fontSize="10.5"
                fill="var(--muted-foreground)"
                textAnchor="end"
              >
                {tickLabel(value, yStep)}
              </text>
            </g>
          ))}

        {/* 中位数十字线 */}
        <line
          x1={px(xMid)}
          x2={px(xMid)}
          y1={pad.top}
          y2={height - pad.bottom}
          stroke="var(--border-strong)"
          strokeDasharray="4 4"
          strokeOpacity="0.8"
        />
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={py(yMid)}
          y2={py(yMid)}
          stroke="var(--border-strong)"
          strokeDasharray="4 4"
          strokeOpacity="0.8"
        />
        {/* 零轴：收益的正负分界 */}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={py(Math.min(Math.max(0, yMin), yMax))}
          y2={py(Math.min(Math.max(0, yMin), yMax))}
          stroke="var(--border-strong)"
          strokeWidth="1.2"
        />

        {/* 四象限命名：贴着中位数十字线放，保证永远落在自己的格子里 */}
        <text x={pad.left + 8} y={quadrantTop} fontSize="11" fill="var(--positive-text)" fillOpacity="0.85">
          {t("低波高收 · 最优")}
        </text>
        <text
          x={width - pad.right - 8}
          y={quadrantTop}
          fontSize="11"
          fill="var(--muted-foreground)"
          textAnchor="end"
        >
          {t("高波高收")}
        </text>
        <text x={pad.left + 8} y={quadrantBottom} fontSize="11" fill="var(--muted-foreground)">
          {t("低波低收")}
        </text>
        <text
          x={width - pad.right - 8}
          y={quadrantBottom}
          fontSize="11"
          fill="var(--negative-text)"
          fillOpacity="0.85"
          textAnchor="end"
        >
          {t("高波低收 · 最差")}
        </text>

        {/* 有效边界：没有被别人「更低波动还更高收益」压住的点 */}
        {frontier.length >= 2 && (
          <polyline
            points={frontier.map((point) => `${px(point.x)},${py(point.y)}`).join(" ")}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.6"
            strokeDasharray="5 3"
            strokeOpacity="0.9"
          />
        )}

        {points.map((point) => {
          const isHovered = hovered === point.symbol;
          const isFocused = focusSymbol === point.symbol;
          const isActive = isHovered || isFocused;
          const positive = (point.sharpe ?? 0) >= 0;
          // 颜色深浅跟着 |夏普| 走：0 → 0.45，1.5 以上 → 0.85
          const strength = Math.min(1, Math.abs(point.sharpe ?? 0) / 1.5);
          // 放不下的标签只在选中 / 悬停时出现，靠右的点放左边避免出界
          const labelRight = px(point.x) < pad.left + (width - pad.left - pad.right) * 0.72;
          const label =
            labels.get(point.symbol) ??
            (isActive
              ? {
                  x: px(point.x) + (labelRight ? 8 : -8),
                  y: py(point.y) + 4,
                  anchor: labelRight ? ("start" as const) : ("end" as const),
                }
              : null);
          return (
            <g
              key={point.symbol}
              role="button"
              tabIndex={0}
              aria-label={`${point.symbol} ${returnLabel} ${formatPercent(point.y, 1)} ${t(
                "年化波动",
              )} ${formatPercent(point.x, 1).replace("+", "")}`}
              onClick={() => onFocus(point.symbol)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onFocus(point.symbol);
                }
              }}
              onPointerEnter={(event) => {
                // 触屏会在按下前先来一发 pointerenter，交给 pointerdown 处理即可
                if (event.pointerType !== "touch") setHovered(point.symbol);
              }}
              onPointerDown={() => setHovered(point.symbol)}
              onPointerUp={(event) => {
                // 手指抬起就收起卡片；鼠标抬起后仍然在点上，保持悬停态
                if (event.pointerType !== "mouse") {
                  setHovered((prev) => (prev === point.symbol ? null : prev));
                }
              }}
              onPointerLeave={() => setHovered((prev) => (prev === point.symbol ? null : prev))}
              onPointerCancel={() => setHovered((prev) => (prev === point.symbol ? null : prev))}
              onFocus={() => setHovered(point.symbol)}
              onBlur={() => setHovered((prev) => (prev === point.symbol ? null : prev))}
              className="cursor-pointer outline-none [&:focus-visible>circle]:stroke-foreground [&:focus-visible>circle]:stroke-[1.6]"
            >
              <circle
                cx={px(point.x)}
                cy={py(point.y)}
                r={isActive ? 6 : 4}
                fill={positive ? "var(--positive)" : "var(--negative)"}
                fillOpacity={isActive ? 0.95 : 0.45 + strength * 0.4}
                stroke={isActive ? "var(--foreground)" : "transparent"}
                strokeWidth="1.4"
              />
              {label && (
                <text
                  x={label.x}
                  y={label.y}
                  fontSize="11"
                  fill="var(--foreground)"
                  textAnchor={label.anchor}
                  opacity={isActive ? 1 : 0.75}
                >
                  {point.symbol}
                </text>
              )}
            </g>
          );
        })}

          <text
            x={width - pad.right}
            y={height - 6}
            fontSize="11.5"
            fill="var(--muted-foreground)"
            textAnchor="end"
          >
            {t("年化波动 →")}
          </text>
          <text
            x={12}
            y={pad.top + 4}
            fontSize="11.5"
            fill="var(--muted-foreground)"
            transform={`rotate(-90 12 ${pad.top + 4})`}
            textAnchor="end"
          >
            {annualized ? t("年化收益 →") : t("区间收益 →")}
          </text>
        </svg>

        {activePoint && (
          <div
            className="pointer-events-none absolute z-10 min-w-[160px] rounded-lg border border-border bg-popover px-2.5 py-2 shadow-[var(--shadow-pop)]"
            style={{
              left: `${Math.min(74, Math.max(0, (px(activePoint.x) / width) * 100))}%`,
              top: `${Math.min(70, Math.max(0, (py(activePoint.y) / height) * 100))}%`,
            }}
          >
            <p className="num text-[13px] font-medium text-foreground">{activePoint.symbol}</p>
            <dl className="mt-1 space-y-0.5 text-[11.5px] leading-4 text-muted-foreground">
              <div className="flex justify-between gap-3">
                <dt>{returnLabel}</dt>
                <dd className="num text-foreground">{formatPercent(activePoint.y, 1)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>{t("年化波动")}</dt>
                <dd className="num text-foreground">
                  {formatPercent(activePoint.x, 1).replace("+", "")}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>{t("夏普")}</dt>
                <dd className="num text-foreground">
                  {activePoint.sharpe === null ? "--" : activePoint.sharpe.toFixed(2)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>{t("最大回撤")}</dt>
                <dd className="num text-foreground">
                  {activePoint.maxDrawdown === null
                    ? "--"
                    : formatPercent(activePoint.maxDrawdown, 1)}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-positive" />
          {t("夏普为正")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-negative" />
          {t("夏普为负")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[2px] w-4 rounded bg-accent" />
          {t("有效边界")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[2px] w-4 rounded bg-border-strong" />
          {t("池内中位数")}
        </span>
      </div>
      <p className="mt-1 text-[11.5px] leading-4 text-muted-foreground">
        {t("左上=高收益低波动（最优），右下=高波动低收益；颜色越实=夏普绝对值越大，虚线串起的是没有被别人「更低波动还更高收益」压住的标的。")}
      </p>
      {skipped.length > 0 && (
        <p className="mt-1 text-[11.5px] leading-4 text-muted-foreground">
          {t("样本不足半年，没有画出：")}
          {skipped.map((row) => row.symbol).join("、")}
        </p>
      )}
    </div>
  );
}
