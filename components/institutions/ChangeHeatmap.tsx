"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { HEATMAP_SIDE_LIMIT, changeIntensity, squarify, type Rect } from "@/lib/change-heatmap";
import { correlationHeatColor } from "@/lib/heat-scale";
import { signedMoney } from "@/lib/institutions-format";
import { useThemeMode } from "@/lib/theme-mode";

export interface HeatmapCell {
  key: string;
  /** 色块里的短名 */
  label: string;
  /** 选中后显示的全名 */
  name: string;
  /** 正数加仓，负数减仓 */
  amount: number;
  /** 选中后显示的补充说明 */
  detail: string;
}

const GAP = 6;
/** 窄于这个宽度时，加仓与减仓改为上下排 */
const STACK_BELOW = 640;

/** 调仓热力图：左（上）绿色加仓、右（下）红色减仓，块越大金额越多 */
export default function ChangeHeatmap({
  cells,
  loading = false,
  buyLabel,
  sellLabel,
  onOpen,
}: {
  cells: HeatmapCell[];
  loading?: boolean;
  buyLabel: string;
  sellLabel: string;
  /** 传入后，选中的块旁边会出现「查看详情」 */
  onOpen?: (key: string) => void;
}) {
  const { t } = useI18n();
  const theme = useThemeMode();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [activeKey, setActiveKey] = useState<string | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    // 先量一次：后台标签页里 ResizeObserver 要等到页面显示才触发
    setWidth(box.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const stacked = width < STACK_BELOW;
  const height = stacked ? 520 : 400;

  const model = useMemo(() => {
    const pick = (sign: 1 | -1) =>
      cells
        .filter((cell) => cell.amount * sign > 0)
        .sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount));
    const allBuys = pick(1);
    const allSells = pick(-1);
    const buys = allBuys.slice(0, HEATMAP_SIDE_LIMIT);
    const sells = allSells.slice(0, HEATMAP_SIDE_LIMIT);
    const sum = (list: HeatmapCell[]) =>
      list.reduce((total, cell) => total + Math.abs(cell.amount), 0);
    const buyTotal = sum(buys);
    const sellTotal = sum(sells);
    const max = Math.max(0, ...[...buys, ...sells].map((cell) => Math.abs(cell.amount)));

    // 两个区域按合计金额分地方，所以左右的块可以直接比大小
    const gap = buys.length > 0 && sells.length > 0 ? GAP : 0;
    const share = buyTotal + sellTotal > 0 ? buyTotal / (buyTotal + sellTotal) : 0;
    const length = (stacked ? height : width) - gap;
    const split = length * share;
    const buyArea: Rect = stacked
      ? { x: 0, y: 0, width, height: split }
      : { x: 0, y: 0, width: split, height };
    const sellArea: Rect = stacked
      ? { x: 0, y: split + gap, width, height: length - split }
      : { x: split + gap, y: 0, width: length - split, height };

    const place = (list: HeatmapCell[], area: Rect) => {
      const rects = squarify(
        list.map((cell) => Math.abs(cell.amount)),
        area,
      );
      return list.map((cell, index) => ({ cell, rect: rects[index] }));
    };
    return {
      tiles: width > 0 ? [...place(buys, buyArea), ...place(sells, sellArea)] : [],
      max,
      buyTotal,
      sellTotal,
      buysCut: allBuys.length > buys.length,
      sellsCut: allSells.length > sells.length,
      first: buys[0] ?? sells[0] ?? null,
    };
  }, [cells, height, stacked, width]);

  const active = model.tiles.find(({ cell }) => cell.key === activeKey)?.cell ?? model.first;

  return (
    <div className="px-3 pb-3 pt-2.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12px]">
        <span className="num text-positive-text">
          {buyLabel}
          {model.buysCut && ` · ${t("前 24 只")}`} {signedMoney(model.buyTotal)}
        </span>
        <span className="order-last w-full text-[11px] text-muted-foreground sm:order-none sm:w-auto">
          {t("绿色加仓，红色减仓，块越大金额越多")}
        </span>
        <span className="num text-negative-text">
          {sellLabel}
          {model.sellsCut && ` · ${t("前 24 只")}`} {signedMoney(-model.sellTotal)}
        </span>
      </div>

      <div ref={boxRef} className="relative w-full overflow-hidden rounded-md" style={{ height }}>
        {loading ? (
          <div className="skeleton absolute inset-0 rounded-md" />
        ) : model.first === null ? (
          <p className="grid h-full place-items-center text-[13px] text-muted-foreground">
            {t("暂无调仓数据")}
          </p>
        ) : (
          model.tiles.map(({ cell, rect }) => {
            const intensity = changeIntensity(cell.amount, model.max);
            const color = correlationHeatColor(cell.amount > 0 ? intensity : -intensity, theme);
            const showName = rect.width >= 44 && rect.height >= 20;
            const showAmount = rect.width >= 56 && rect.height >= 38;
            const fontSize = Math.max(10.5, Math.min(18, Math.sqrt(rect.width * rect.height) / 8));
            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => setActiveKey(cell.key)}
                onMouseEnter={() => setActiveKey(cell.key)}
                onFocus={() => setActiveKey(cell.key)}
                aria-label={`${cell.name} ${signedMoney(cell.amount)}`}
                aria-pressed={active?.key === cell.key}
                className="absolute flex flex-col items-center justify-center overflow-hidden rounded-[3px] px-1 text-center leading-tight outline-none hover:z-10 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-accent"
                style={{
                  left: rect.x,
                  top: rect.y,
                  // 留 2px 缝，相邻的块才分得开
                  width: Math.max(1, rect.width - 2),
                  height: Math.max(1, rect.height - 2),
                  backgroundColor: color.background,
                  color: color.color,
                  boxShadow: active?.key === cell.key ? "inset 0 0 0 2px currentColor" : undefined,
                }}
              >
                {showName && (
                  <span className="w-full truncate font-medium" style={{ fontSize }}>
                    {cell.label}
                  </span>
                )}
                {showAmount && (
                  <span
                    className="num w-full truncate"
                    style={{ fontSize: Math.max(10.5, fontSize * 0.8) }}
                  >
                    {signedMoney(cell.amount)}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>

      <div className="mt-2 flex min-h-[44px] items-center gap-3 rounded-md bg-muted/40 px-3 py-1.5 text-[12px]">
        {active && !loading && (
          <>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-foreground">{active.name}</p>
              <p className="num text-[11.5px] text-muted-foreground">{active.detail}</p>
            </div>
            <span
              className={`num shrink-0 text-[14px] font-medium ${
                active.amount > 0 ? "text-positive-text" : "text-negative-text"
              }`}
            >
              {signedMoney(active.amount)}
            </span>
            {onOpen && (
              <button
                type="button"
                onClick={() => onOpen(active.key)}
                className="shrink-0 text-accent hover:underline"
              >
                {t("查看详情")} →
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
