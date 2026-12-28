/**
 * 机构持仓「调仓热力图」的数据与布局（纯函数，便于单测）。
 *
 * 面积 = 金额；加仓与减仓分成两个区域，共用同一把尺子，
 * 所以两边的块可以直接比大小。
 */

import {
  estimatePositionTradeValue,
  findQuarterChange,
  type QuarterChange,
} from "@/lib/institutions";

/** 每一侧最多画多少块：再多就小到看不清了 */
export const HEATMAP_SIDE_LIMIT = 24;

export interface StockChangeCell {
  /** CUSIP（国会披露为代码或资产名） */
  key: string;
  issuer: string;
  titleOfClass: string;
  /** 加仓 − 减仓（USD，估算），正数为净加仓 */
  net: number;
  bought: number;
  sold: number;
  buyers: number;
  sellers: number;
}

/**
 * 按股票汇总指定季度的加仓与减仓，得到每只股票的净额。
 * 只统计该季度有披露的投资人；期权名义金额与正股不可比，不计入。
 */
export function netChangesByStock(
  entries: { investorId: string; quarters: QuarterChange[] }[],
  period: string | null,
): StockChangeCell[] {
  const merged = new Map<string, StockChangeCell>();

  for (const { quarters } of entries) {
    const quarter = findQuarterChange(quarters, period);
    if (!quarter) continue;
    for (const side of ["buys", "sells"] as const) {
      const seen = new Set<string>();
      for (const item of quarter[side]) {
        if (item.putCall) continue;
        const amount = estimatePositionTradeValue(item);
        if (!(amount > 0)) continue;
        const key = item.cusip || item.issuer;
        const cell = merged.get(key) ?? {
          key,
          issuer: item.issuer,
          titleOfClass: item.titleOfClass,
          net: 0,
          bought: 0,
          sold: 0,
          buyers: 0,
          sellers: 0,
        };
        const first = !seen.has(key);
        seen.add(key);
        if (side === "buys") {
          cell.bought += amount;
          cell.net += amount;
          if (first) cell.buyers += 1;
        } else {
          cell.sold += amount;
          cell.net -= amount;
          if (first) cell.sellers += 1;
        }
        merged.set(key, cell);
      }
    }
  }

  return [...merged.values()]
    .filter((cell) => cell.net !== 0)
    .sort((left, right) => Math.abs(right.net) - Math.abs(left.net));
}

const ISSUER_SUFFIX =
  /[\s,]+(inc|corp|corporation|co|company|cos|ltd|limited|plc|llc|lp|l p|sa|s a|nv|n v|ag|se|new|del|com|hldgs?|holdings?|group|grp|trust|tr|class [a-c]|cl [a-c])\.?$/i;

/** 13F 的公司名很长（`NVIDIA CORPORATION`），去掉公司后缀才放得进色块 */
export function shortIssuer(name: string): string {
  let result = name.trim();
  for (;;) {
    const next = result.replace(ISSUER_SUFFIX, "").trim();
    if (!next || next === result) return result;
    result = next;
  }
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Squarified treemap：按面积铺满矩形，并尽量让每块接近正方形。
 * `values` 需为正数且从大到小；返回的矩形与它一一对应。
 */
export function squarify(values: number[], area: Rect): Rect[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!(total > 0) || area.width <= 0 || area.height <= 0) {
    return values.map(() => ({ x: area.x, y: area.y, width: 0, height: 0 }));
  }
  const scale = (area.width * area.height) / total;
  const sizes = values.map((value) => value * scale);
  const rects: Rect[] = [];
  let { x, y, width, height } = area;
  let index = 0;

  while (index < sizes.length) {
    const side = Math.min(width, height);
    let end = index;
    let sum = 0;
    let worst = Number.POSITIVE_INFINITY;
    // 一直往这一排加，直到长宽比开始变差
    while (end < sizes.length) {
      const nextSum = sum + sizes[end];
      const thickness = side > 0 ? nextSum / side : 0;
      const ratio = Math.max(
        sizes[index] / thickness ** 2,
        thickness ** 2 / sizes[end],
      );
      if (end > index && ratio > worst) break;
      worst = ratio;
      sum = nextSum;
      end += 1;
    }

    const thickness = side > 0 ? sum / side : 0;
    let offset = 0;
    for (let i = index; i < end; i += 1) {
      const length = thickness > 0 ? sizes[i] / thickness : 0;
      rects.push(
        width >= height
          ? { x, y: y + offset, width: thickness, height: length }
          : { x: x + offset, y, width: length, height: thickness },
      );
      offset += length;
    }
    if (width >= height) {
      x += thickness;
      width = Math.max(0, width - thickness);
    } else {
      y += thickness;
      height = Math.max(0, height - thickness);
    }
    index = end;
  }

  return rects;
}

/** 色深 0.3 ~ 1：开平方让中等金额也有明显颜色，不会只有第一名是深色 */
export function changeIntensity(amount: number, max: number): number {
  if (!(max > 0)) return 0;
  return 0.3 + 0.7 * Math.sqrt(Math.min(1, Math.abs(amount) / max));
}
