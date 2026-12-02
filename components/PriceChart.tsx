"use client";

import { useI18n } from "@/lib/i18n";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ChartMode, ChartPoint, ChartSessions, IntervalKey, RangeKey } from "@/lib/types";
import type { ChartOverlay, ChartPane } from "@/lib/indicators";
import type { CandleShape, SessionBand } from "@/lib/chart";
import {
  barChange,
  buildCandles,
  buildSessionBands,
  clampViewport,
  fullWindow,
  panViewport,
  sessionOfTime,
  zoomByScale,
  zoomViewport,
  type ZoomWindow,
} from "@/lib/chart";
import { formatIndicatorValue } from "@/lib/indicators";
import {
  formatAxisTime,
  formatCompact,
  formatFullTime,
  formatPercent,
  formatPrice,
} from "@/lib/format";
import { buildLine, formatTick, numericValues } from "@/lib/chart";

/** 主图上的提醒线（价格提醒） */
export interface ChartAlertLine {
  id: string;
  price: number;
  direction: "above" | "below";
}

interface PriceChartProps {
  points: ChartPoint[];
  range: RangeKey;
  interval: IntervalKey;
  timezone: string;
  currency: string;
  /** 上涨用绿色，下跌用红色 */
  positive: boolean;
  /** 昨收参考线（仅分时图展示） */
  reference?: number | null;
  /** 叠加在主图上的指标（BOLL） */
  overlays?: ChartOverlay[];
  /** 副图指标（MACD / RSI） */
  panes?: ChartPane[];
  /** 主图渲染模式：折线 / 蜡烛（K 线） */
  mode?: ChartMode;
  /** 当前标的价格提醒线 */
  alertLines?: ChartAlertLine[];
  /** 分时图的盘前 / 常规 / 盘后时间范围（用于时段阴影） */
  sessions?: ChartSessions;
  /** 覆盖默认高度（专注模式用，例如 [--chart-h:calc(100vh_-_240px)]） */
  heightClass?: string;
  /** 把缩放能力暴露给外部（工具栏按钮用，避免压在价格刻度上） */
  zoomApiRef?: React.MutableRefObject<{
    zoomIn: () => void;
    zoomOut: () => void;
    reset: () => void;
    canZoom: boolean;
  } | null>;
}

const PAD_TOP = 18;
const PAD_RIGHT = 62;
const PAD_BOTTOM = 22;
const PAD_LEFT = 8;
const VOLUME_GAP = 18;
const PANE_HEIGHT = 78;
const PANE_GAP = 10;

interface LineGeometry {
  key: string;
  color: string;
  dashed?: boolean;
  width: number;
  path: string;
  points: { x: number; y: number }[];
}

interface HistogramPaths {
  positive: string;
  negative: string;
  width: number;
}

interface PaneGeometry {
  id: string;
  label: string;
  top: number;
  height: number;
  min: number;
  max: number;
  yFor: (value: number) => number;
  lines: LineGeometry[];
  histograms: HistogramPaths[];
  guides: { value: number; y: number; label?: string }[];
  zeroY: number | null;
  yLabels: { y: number; label: string }[];
}

/** 蜡烛（K 线）几何：一条影线 + 一个实体 */

interface AlertMarker {
  id: string;
  y: number;
  label: string;
  direction: "above" | "below";
}

interface Geometry {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  priceBottom: number;
  volumeTop: number;
  volumeHeight: number;
  xFor: (index: number) => number;
  yFor: (price: number) => number;
  linePath: string;
  areaPath: string;
  volumePaths: HistogramPaths;
  gridLines: { y: number; label: string }[];
  xLabels: { x: number; label: string; anchor: "start" | "middle" | "end" }[];
  referenceY: number | null;
  overlayBands: { key: string; path: string; color: string }[];
  overlayLines: LineGeometry[];
  panes: PaneGeometry[];
  panesBottom: number;
  /** 蜡烛图（mode === "candle" 时非空） */
  candles: CandleShape[];
  /** 价格提醒线 */
  alertMarkers: AlertMarker[];
  /** 盘前 / 盘后阴影区间 */
  sessionBands: SessionBand[];
  /** 每个点是否属于盘前/盘后（用于淡化） */
  extendedPoints: boolean[];
}


export default function PriceChart({
  points: allPoints,
  range,
  interval,
  timezone,
  currency,
  positive,
  reference,
  overlays: allOverlays = [],
  panes: allPanes = [],
  mode = "line",
  alertLines = [],
  sessions,
  heightClass,
  zoomApiRef,
}: PriceChartProps) {
  const { t } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<number | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [tooltipHeight, setTooltipHeight] = useState(0);
  /** 缩放视窗（null = 展示全部数据） */
  const [viewport, setViewport] = useState<ZoomWindow | null>(null);
  const [panning, setPanning] = useState(false);
  /** 双指手势中：临时禁用浏览器手势，保证捏合缩放稳定 */
  const [multiTouch, setMultiTouch] = useState(false);
  /** 当前按下的指针（双指 = 捏合） */
  const pointersRef = useRef<Map<number, { x: number; y: number; type: string }>>(new Map());
  const panRef = useRef<{ pointerId: number; startX: number; startY: number; startView: ZoomWindow; moved: boolean; touch: boolean } | null>(null);
  const pinchRef = useRef<{ distance: number; ratio: number; midX: number } | null>(null);
  /** 长按计时器（单指长按后进入「看单根」模式） */
  const longPressRef = useRef<number | null>(null);
  /** 正在「看单根」：十字线跟随手指，不平移 */
  const inspectRef = useRef<number | null>(null);
  /** 本次手势里发生过捏合 → 手指全部抬起前不再接管平移（避免松一指后瞬间跳动） */
  const pinchLockRef = useRef(false);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const gradientId = useId().replace(/[:]/g, "");

  /* ------------------------------ 缩放视窗 ------------------------------ */

  const totalPoints = allPoints.length;
  const view = useMemo(
    () => (viewport ? clampViewport(viewport, totalPoints) : fullWindow(totalPoints)),
    [viewport, totalPoints],
  );
  const isZoomed = view.end - view.start < totalPoints - 1;

  /** 只把可视区间喂给几何计算，缩放后依然清晰（不用 viewBox 缩放） */
  const points = useMemo(
    () => allPoints.slice(view.start, view.end + 1),
    [allPoints, view.start, view.end],
  );
  const overlays = useMemo(
    () =>
      allOverlays.map((overlay) => ({
        ...overlay,
        series: overlay.series.map((series) => ({
          ...series,
          values: series.values.slice(view.start, view.end + 1),
        })),
        band: overlay.band
          ? {
              ...overlay.band,
              upper: overlay.band.upper.slice(view.start, view.end + 1),
              lower: overlay.band.lower.slice(view.start, view.end + 1),
            }
          : undefined,
      })),
    [allOverlays, view.start, view.end],
  );
  const panes = useMemo(
    () =>
      allPanes.map((pane) => ({
        ...pane,
        series: pane.series.map((series) => ({
          ...series,
          values: series.values.slice(view.start, view.end + 1),
        })),
      })),
    [allPanes, view.start, view.end],
  );

  // 换周期 / 换间隔 / 换标的（首根时间变化）时复位缩放
  const seriesKey = `${range}|${interval}|${allPoints[0]?.t ?? 0}`;
  useEffect(() => {
    setViewport(null);
  }, [seriesKey]);

  // 视窗变化后旧的 hover 下标已失效，直接清掉（下一次 pointermove 会重新定位）
  useEffect(() => {
    setHover(null);
  }, [view.start, view.end]);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = tooltipRef.current;
    if (element) setTooltipHeight(element.offsetHeight);
  }, [hover, panes.length, overlays.length]);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;

    function handleWheel(event: WheelEvent) {
      if (allPoints.length < 24) return;
      // 阻止页面滚动，改为缩放图表
      event.preventDefault();

      const rect = element!.getBoundingClientRect();
      const innerWidth = Math.max(rect.width - PAD_LEFT - PAD_RIGHT, 1);
      const ratio = (event.clientX - rect.left - PAD_LEFT) / innerWidth;

      setViewport((previous) => {
        const current = previous
          ? clampViewport(previous, allPoints.length)
          : fullWindow(allPoints.length);
        const next = event.shiftKey
          ? panViewport(current, allPoints.length, (event.deltaY > 0 ? 1 : -1) * 0.18)
          : zoomViewport(current, allPoints.length, ratio, event.deltaY);

        // 已经缩回全量时清空状态，避免显示「重置」按钮
        return next.end - next.start >= allPoints.length - 1 ? null : next;
      });
    }

    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [allPoints.length]);

  // 指针在图表外松开（或浏览器取消手势）时同样要清理状态，否则残留指针会让下一次拖拽被误判为双指
  useEffect(() => {
    function handleGlobalEnd(event: PointerEvent) {
      pointersRef.current.delete(event.pointerId);
      if (pointersRef.current.size < 2) pinchRef.current = null;
      if (panRef.current?.pointerId === event.pointerId) {
        panRef.current = null;
        setPanning(false);
      }
    }

    window.addEventListener("pointerup", handleGlobalEnd);
    window.addEventListener("pointercancel", handleGlobalEnd);
    return () => {
      window.removeEventListener("pointerup", handleGlobalEnd);
      window.removeEventListener("pointercancel", handleGlobalEnd);
    };
  }, []);

  /** 指针横坐标 → 绘图区比例（0 = 最左，1 = 最右） */
  function ratioFromClientX(clientX: number): number {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return 0.5;
    const innerWidth = Math.max(rect.width - PAD_LEFT - PAD_RIGHT, 1);
    return (clientX - rect.left - PAD_LEFT) / innerWidth;
  }

  /** 拖拽平移 / 双指捏合缩放 */
  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    // 鼠标只可能有一个指针：清掉历史残留（例如上次在图表外松手没收到 pointerup）
    if (event.pointerType !== "touch") {
      for (const [id, pointer] of pointersRef.current) {
        if (pointer.type === "mouse" || pointer.type === "pen") {
          pointersRef.current.delete(id);
        }
      }
    }

    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      type: event.pointerType || "mouse",
    });

    // 只有「两个触摸/笔指针」才算捏合，避免鼠标 + 残留指针被误判
    const touchPointers = Array.from(pointersRef.current.entries()).filter(
      ([, pointer]) => pointer.type === "touch" || pointer.type === "pen",
    );

    if (touchPointers.length >= 2) {
      pinchLockRef.current = true;
      setMultiTouch(true);
      // 双指：只做缩放 + 平移，不显示单根 K 线信息
      if (longPressRef.current !== null) {
        window.clearTimeout(longPressRef.current);
        longPressRef.current = null;
      }
      inspectRef.current = null;
      setHover(null);
      setPointer(null);

      const [a, b] = touchPointers.map(([, pointer]) => pointer);
      pinchRef.current = {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        ratio: ratioFromClientX((a.x + b.x) / 2),
        midX: (a.x + b.x) / 2,
      };
      panRef.current = null;
      setPanning(false);
      return;
    }

    // 鼠标按下时阻止文本选择 / 原生拖拽，否则第二次拖拽会变成「拖动选中的文字」
    if (event.pointerType !== "touch") event.preventDefault();

    if (event.pointerType === "touch") {
      // 单指长按 260ms 后进入「看单根」模式（十字线跟随，不平移）
      if (longPressRef.current !== null) window.clearTimeout(longPressRef.current);
      const pointerId = event.pointerId;
      const clientX = event.clientX;
      longPressRef.current = window.setTimeout(() => {
        longPressRef.current = null;
        inspectRef.current = pointerId;
        const rect = wrapRef.current?.getBoundingClientRect();
        if (!rect || points.length === 0) return;
        const innerWidth = Math.max(rect.width - PAD_LEFT - PAD_RIGHT, 1);
        const x = Math.min(Math.max(clientX - rect.left - PAD_LEFT, 0), innerWidth);
        const index = Math.round((x / innerWidth) * (points.length - 1));
        setHover(index);
        setPointer({ x: PAD_LEFT + x, y: 0 });
      }, 260);
    }

    if (allPoints.length > 1 && !pinchLockRef.current) {
      panRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startView: view,
        moved: false,
        touch: event.pointerType === "touch",
      };
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const tracked = pointersRef.current.get(event.pointerId);
    if (tracked) {
      pointersRef.current.set(event.pointerId, {
        ...tracked,
        x: event.clientX,
        y: event.clientY,
      });
    }

    const pinch = pinchRef.current;
    const touchPointers = Array.from(pointersRef.current.values()).filter(
      (pointer) => pointer.type === "touch" || pointer.type === "pen",
    );
    if (pinch && touchPointers.length >= 2) {
      const [a, b] = touchPointers;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const midX = (a.x + b.x) / 2;

      if (distance > 0 && pinch.distance > 0) {
        const scale = distance / pinch.distance;
        const rect = wrapRef.current?.getBoundingClientRect();
        const innerWidth = Math.max((rect?.width ?? 320) - PAD_LEFT - PAD_RIGHT, 1);
        // 双指中点的水平位移 → 平移（等于「双指左右滑」）
        const panRatio = (midX - pinch.midX) / innerWidth;
        pinchRef.current = { distance, ratio: pinch.ratio, midX };

        if (Math.abs(scale - 1) > 0.01 || Math.abs(panRatio) > 0.002) {
          setViewport((previous) => {
            const current = previous
              ? clampViewport(previous, allPoints.length)
              : fullWindow(allPoints.length);
            const zoomed = zoomByScale(current, allPoints.length, pinch.ratio, scale);
            const next = panViewport(zoomed, allPoints.length, -panRatio);
            return next.end - next.start >= allPoints.length - 1 ? null : next;
          });
        }
      }
      return;
    }

    // 长按进入「看单根」后：只移动十字线，不改变视窗
    if (inspectRef.current === event.pointerId) {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect || points.length === 0) return;
      const innerWidth = Math.max(rect.width - PAD_LEFT - PAD_RIGHT, 1);
      const x = Math.min(Math.max(event.clientX - rect.left - PAD_LEFT, 0), innerWidth);
      const index = Math.round((x / innerWidth) * (points.length - 1));
      setHover(index);
      setPointer({ x: PAD_LEFT + x, y: 0 });
      event.preventDefault();
      return;
    }

    // 移动超过阈值 → 取消长按，转为平移
    if (longPressRef.current !== null) {
      const dx0 = event.clientX - (panRef.current?.startX ?? event.clientX);
      const dy0 = event.clientY - (panRef.current?.startY ?? event.clientY);
      if (Math.abs(dx0) > 8 || Math.abs(dy0) > 8) {
        window.clearTimeout(longPressRef.current);
        longPressRef.current = null;
      }
    }

    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;

    const dx = event.clientX - pan.startX;
    const dy = event.clientY - pan.startY;

    if (!pan.moved) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      // 触摸：纵向手势优先交给页面滚动（touch-action: pan-y），只有横向为主才平移图表
      if (pan.touch && Math.abs(dy) > Math.abs(dx) * 1.2) {
        panRef.current = null;
        return;
      }
      pan.moved = true;
      setPanning(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    // 触摸平移时阻止页面跟随滚动
    if (pan.touch) event.preventDefault();

    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const innerWidth = Math.max(rect.width - PAD_LEFT - PAD_RIGHT, 1);
    const span = pan.startView.end - pan.startView.start;
    if (span <= 0) return;

    // 向右拖 = 看更早的数据
    const delta = (-dx / innerWidth) * span;
    const maxStart = Math.max(0, allPoints.length - 1 - span);
    const start = Math.min(Math.max(pan.startView.start + delta, 0), maxStart);
    setViewport({ start: Math.round(start), end: Math.round(start + span) });
    setHover(null);
  }

  function handlePointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
    if (inspectRef.current === event.pointerId) {
      inspectRef.current = null;
      setHover(null);
      setPointer(null);
    }

    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size === 0) {
      pinchLockRef.current = false;
      setMultiTouch(false);
    }
    if (pointersRef.current.size < 2) pinchRef.current = null;

    if (panRef.current?.pointerId === event.pointerId) {
      panRef.current = null;
      setPanning(false);
    }

    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  }

  /** 把缩放能力暴露给外部按钮（避免浮层遮挡价格刻度） */
  useEffect(() => {
    if (!zoomApiRef) return;
    zoomApiRef.current = {
      zoomIn: () => zoomStep(1.3),
      zoomOut: () => zoomStep(0.77),
      reset: () => setViewport(null),
      canZoom: allPoints.length >= 24,
    };
  }, [zoomApiRef, allPoints.length]);

  const geometry = useMemo<Geometry | null>(() => {
    const width = size.width;
    const height = size.height;
    if (width < 120 || height < 140 || points.length < 2) return null;

    const paneCount = panes.length;
    const volumeHeight = Math.min(38, Math.max(18, height * 0.08));
    const priceHeight =
      height -
      PAD_TOP -
      PAD_BOTTOM -
      volumeHeight -
      VOLUME_GAP -
      paneCount * (PANE_HEIGHT + PANE_GAP);
    if (priceHeight < 70) return null;

    const innerWidth = width - PAD_LEFT - PAD_RIGHT;
    const priceBottom = PAD_TOP + priceHeight;

    const closes = points.map((point) => point.close);
    let min = Math.min(...closes);
    let max = Math.max(...closes);

    // 蜡烛图需要把当根的最高/最低价也纳入价格区间，否则影线会被裁掉
    if (mode === "candle") {
      for (const point of points) {
        const open = point.open ?? point.close;
        const high = Math.max(point.high ?? Math.max(open, point.close), open, point.close);
        const low = Math.min(point.low ?? Math.min(open, point.close), open, point.close);
        min = Math.min(min, low);
        max = Math.max(max, high);
      }
    }

    if (reference && reference > 0 && reference > min * 0.85 && reference < max * 1.15) {
      min = Math.min(min, reference);
      max = Math.max(max, reference);
    }

    // 把 BOLL 上下轨也纳入主图价格区间，避免叠加线被裁掉
    for (const overlay of overlays) {
      for (const series of overlay.series) {
        for (const value of numericValues(series.values)) {
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
      }
    }

    const priceSpan = max - min || Math.max(max * 0.01, 0.01);
    min -= priceSpan * 0.08;
    max += priceSpan * 0.08;

    const xFor = (index: number) =>
      PAD_LEFT + (index / Math.max(points.length - 1, 1)) * innerWidth;
    const yFor = (price: number) => PAD_TOP + ((max - price) / (max - min)) * priceHeight;

    const linePath = points
      .map(
        (point, index) =>
          `${index === 0 ? "M" : "L"}${xFor(index).toFixed(2)} ${yFor(point.close).toFixed(2)}`,
      )
      .join(" ");
    const areaPath = `${linePath} L${xFor(points.length - 1).toFixed(2)} ${priceBottom} L${PAD_LEFT} ${priceBottom} Z`;

    /* ------------------------------ 蜡烛（K 线） ----------------------------- */

    const candleStep = innerWidth / Math.max(points.length, 1);
    const candles: CandleShape[] =
      mode === "candle" ? buildCandles(points, { xFor, yFor, step: candleStep }) : [];

    /* --------------------------- 盘前 / 盘后时段 --------------------------- */

    const sessionBands = buildSessionBands(sessions, points, xFor, candleStep / 2);
    const extendedPoints = points.map((point) => sessionOfTime(point.t, sessions) !== "regular");

    const maxVolume = Math.max(...points.map((point) => point.volume ?? 0), 1);
    const volumeTop = priceBottom + VOLUME_GAP;
    const barWidth = Math.max(1, innerWidth / points.length - 0.8);
    const volumeBase = volumeTop + volumeHeight;
    let volumePositive = "";
    let volumeNegative = "";

    points.forEach((point, index) => {
      const value = point.volume ?? 0;
      if (value <= 0) return;
      const barHeight = Math.max(1, (value / maxVolume) * volumeHeight);
      const x = xFor(index).toFixed(2);
      const segment = `M${x} ${(volumeBase - barHeight).toFixed(2)}V${volumeBase.toFixed(2)}`;
      if (point.close >= (point.open ?? point.close)) volumePositive += segment;
      else volumeNegative += segment;
    });

    const volumePaths = { positive: volumePositive, negative: volumeNegative, width: barWidth };

    const gridLines = Array.from({ length: 4 }, (_, index) => {
      const ratio = index / 3;
      const value = max - ratio * (max - min);
      return { y: PAD_TOP + ratio * priceHeight, label: formatTick(value) };
    });

    const labelCount = points.length >= 6 ? 6 : points.length;
    const xLabels = Array.from({ length: labelCount }, (_, index) => {
      const pointIndex =
        labelCount === 1 ? 0 : Math.round((index / (labelCount - 1)) * (points.length - 1));
      return {
        x: xFor(pointIndex),
        label: formatAxisTime(points[pointIndex].t, range, timezone, interval),
        anchor: (index === 0 ? "start" : index === labelCount - 1 ? "end" : "middle") as
          | "start"
          | "middle"
          | "end",
      };
    });

    const referenceY =
      reference && reference > 0 && reference >= min && reference <= max ? yFor(reference) : null;

    // 提醒线只在当前可视价格区间内绘制
    const alertMarkers: AlertMarker[] = alertLines
      .filter((line) => Number.isFinite(line.price) && line.price >= min && line.price <= max)
      .map((line) => ({
        id: line.id,
        y: yFor(line.price),
        label: `${t("提醒")} ${formatTick(line.price)}`,
        direction: line.direction,
      }));

    /* ---------------------------- 主图叠加指标 ---------------------------- */

    const overlayLines: LineGeometry[] = [];
    const overlayBands: { key: string; path: string; color: string }[] = [];

    for (const overlay of overlays) {
      if (overlay.band) {
        const band = overlay.band;
        let segment: { index: number; upper: number; lower: number }[] = [];

        const flush = () => {
          if (segment.length > 1) {
            const top = segment.map(
              (item) => `${xFor(item.index).toFixed(2)} ${yFor(item.upper).toFixed(2)}`,
            );
            const bottom = segment
              .slice()
              .reverse()
              .map((item) => `${xFor(item.index).toFixed(2)} ${yFor(item.lower).toFixed(2)}`);
            overlayBands.push({
              key: `${overlay.id}-band-${overlayBands.length}`,
              path: `M${top.join(" L")} L${bottom.join(" L")} Z`,
              color: band.color,
            });
          }
          segment = [];
        };

        band.upper.forEach((upper, index) => {
          const lower = band.lower[index];
          if (
            upper === null ||
            lower === null ||
            !Number.isFinite(upper) ||
            !Number.isFinite(lower)
          ) {
            flush();
            return;
          }
          segment.push({ index, upper, lower });
        });
        flush();
      }

      overlay.series.forEach((series, seriesIndex) => {
        const line = buildLine(series.values, xFor, yFor);
        if (!line.path) return;
        overlayLines.push({
          key: `${overlay.id}-${seriesIndex}`,
          color: series.color,
          dashed: series.dashed,
          width: 1.2,
          path: line.path,
          points: line.points,
        });
      });
    }

    /* ------------------------------ 副图指标 ------------------------------ */

    const panesTop = priceBottom + VOLUME_GAP + volumeHeight + (paneCount > 0 ? PANE_GAP : 0);
    const formatPaneTick = (value: number) =>
      value.toLocaleString("en-US", { maximumFractionDigits: 2 });

    const paneGeometries: PaneGeometry[] = panes.map((pane, paneIndex) => {
      const top = panesTop + paneIndex * (PANE_HEIGHT + PANE_GAP);
      const allValues = pane.series.flatMap((series) => numericValues(series.values));
      const hasHistogram = pane.series.some((series) => series.type === "histogram");

      let paneMin: number;
      let paneMax: number;
      if (pane.domain) {
        [paneMin, paneMax] = pane.domain;
      } else {
        paneMin = allValues.length > 0 ? Math.min(...allValues) : -1;
        paneMax = allValues.length > 0 ? Math.max(...allValues) : 1;
        if (pane.zeroLine || hasHistogram) {
          paneMin = Math.min(paneMin, 0);
          paneMax = Math.max(paneMax, 0);
        }
        const padding = (paneMax - paneMin || Math.max(Math.abs(paneMax) * 0.01, 0.01)) * 0.12;
        paneMin -= padding;
        paneMax += padding;
      }

      const paneSpan = paneMax - paneMin || 1;
      const paneYFor = (value: number) => top + ((paneMax - value) / paneSpan) * PANE_HEIGHT;
      const paneLines: LineGeometry[] = [];
      const paneHistograms: HistogramPaths[] = [];
      const histogramWidth = Math.max(1, innerWidth / points.length - 0.8);

      pane.series.forEach((series, seriesIndex) => {
        if (series.type === "histogram") {
          const zero = paneYFor(0);
          let positive = "";
          let negative = "";
          series.values.forEach((value, index) => {
            if (value === null || !Number.isFinite(value)) return;
            const y = paneYFor(value);
            const segment = `M${xFor(index).toFixed(2)} ${Math.min(y, zero).toFixed(2)}V${Math.max(y, zero).toFixed(2)}`;
            if (value >= 0) positive += segment;
            else negative += segment;
          });
          paneHistograms.push({ positive, negative, width: histogramWidth });
          return;
        }

        const line = buildLine(series.values, xFor, paneYFor);
        if (!line.path) return;
        paneLines.push({
          key: `${pane.id}-${seriesIndex}`,
          color: series.color,
          dashed: series.dashed,
          width: 1.2,
          path: line.path,
          points: line.points,
        });
      });

      const guides = (pane.guides ?? [])
        .filter((guide) => guide.value >= paneMin && guide.value <= paneMax)
        .map((guide) => ({ ...guide, y: paneYFor(guide.value) }));

      return {
        id: pane.id,
        label: pane.label,
        top,
        height: PANE_HEIGHT,
        min: paneMin,
        max: paneMax,
        yFor: paneYFor,
        lines: paneLines,
        histograms: paneHistograms,
        guides,
        zeroY: pane.zeroLine || hasHistogram ? paneYFor(0) : null,
        yLabels: [
          { y: top + 10, label: formatPaneTick(paneMax) },
          { y: top + PANE_HEIGHT - 1, label: formatPaneTick(paneMin) },
        ],
      };
    });

    const panesBottom =
      paneGeometries.length > 0
        ? paneGeometries[paneGeometries.length - 1].top + PANE_HEIGHT
        : priceBottom;

    return {
      width,
      height,
      padLeft: PAD_LEFT,
      padRight: PAD_RIGHT,
      padTop: PAD_TOP,
      priceBottom,
      volumeTop,
      volumeHeight,
      xFor,
      yFor,
      linePath,
      areaPath,
      volumePaths,
      gridLines,
      xLabels,
      referenceY,
      overlayBands,
      overlayLines,
      panes: paneGeometries,
      panesBottom,
      candles,
      alertMarkers,
      sessionBands,
      extendedPoints,
    };
  }, [
    points,
    range,
    interval,
    timezone,
    reference,
    overlays,
    panes,
    mode,
    alertLines,
    sessions,
    size,
  ]);


  if (!geometry) {
    return (
      <div
        ref={wrapRef}
        className={`relative flex w-full items-center justify-center text-[13px] text-muted-foreground ${heightClass ?? "[--chart-h:260px] sm:[--chart-h:340px] lg:[--chart-h:440px] 2xl:[--chart-h:480px]"}`}
        style={{ height: `calc(var(--chart-h) + ${panes.length * (PANE_HEIGHT + PANE_GAP)}px)` }}
      >
        {t("暂无走势数据")}
      </div>
    );
  }

  const stroke = positive ? "var(--positive)" : "var(--negative)";
  // 缩放后可视点数会变少，hover 可能是旧下标 → 先夹到有效范围再取点，避免 undefined 崩溃
  const safeHover = hover !== null ? Math.min(hover, points.length - 1) : null;
  const hovered = safeHover !== null ? points[safeHover] ?? null : null;
  const hoverIndex = safeHover ?? 0;
  const hoverGeom =
    safeHover !== null && points[safeHover]
      ? { x: geometry.xFor(safeHover), y: geometry.yFor(points[safeHover].close) }
      : null;
  /** Zoom buttons: anchor at the plot center; step > 1 zooms in, step < 1 zooms out. */
  function zoomStep(step: number) {
    if (allPoints.length < 24) return;
    setViewport((previous) => {
      const current = previous
        ? clampViewport(previous, allPoints.length)
        : fullWindow(allPoints.length);
      const next = zoomByScale(current, allPoints.length, 0.5, step);
      return next.end - next.start >= allPoints.length - 1 ? null : next;
    });
  }

  const zoomRangeLabel =
    points.length > 1
      ? `${formatAxisTime(points[0].t, range, timezone, interval)} ~ ${formatAxisTime(
          points[points.length - 1].t,
          range,
          timezone,
          interval,
        )}`
      : "";

  const TOOLTIP_WIDTH = 228;
  const TOOLTIP_OFFSET = 14;
  // 鼠标还没进入图表时（例如键盘打开）用一个兜底锚点
  const anchor = pointer ?? (hoverGeom ? { x: hoverGeom.x, y: geometry.padTop + 24 } : null);
  const estimatedHeight =
    tooltipHeight || Math.min(330, 138 + panes.length * 58 + overlays.length * 42);

  // 当根 K 线的涨跌：以上一根收盘价为基准，首根分时点用昨收
  const hoverChange =
    safeHover !== null
      ? barChange(allPoints, view.start + safeHover, reference ?? null)
      : { change: null, changePercent: null, base: null };
  const changeUp = (hoverChange.changePercent ?? 0) >= 0;
  const changeToneClass =
    hoverChange.changePercent === null
      ? "bg-muted text-muted-foreground"
      : changeUp
        ? "bg-positive-soft text-positive-text"
        : "bg-negative-soft text-negative-text";
  const changeTextClass =
    hoverChange.changePercent === null
      ? "text-muted-foreground"
      : changeUp
        ? "text-positive-text"
        : "text-negative-text";
  const hoverSession =
    safeHover !== null && points[safeHover]
      ? sessionOfTime(points[safeHover].t, sessions)
      : "regular";
  const changeAmountLabel =
    hoverChange.change === null
      ? "--"
      : `${hoverChange.change > 0 ? "+" : ""}${formatPrice(hoverChange.change, currency)}`;

  let tooltipLeft = 0;
  let tooltipTop = 0;
  if (anchor) {
    tooltipLeft = anchor.x + TOOLTIP_OFFSET;
    if (tooltipLeft + TOOLTIP_WIDTH > geometry.width - 8) {
      tooltipLeft = anchor.x - TOOLTIP_WIDTH - TOOLTIP_OFFSET;
    }
    tooltipLeft = Math.min(
      Math.max(tooltipLeft, 8),
      Math.max(geometry.width - TOOLTIP_WIDTH - 8, 8),
    );

    tooltipTop = anchor.y + TOOLTIP_OFFSET;
    if (tooltipTop + estimatedHeight > geometry.height - 8) {
      tooltipTop = anchor.y - estimatedHeight - TOOLTIP_OFFSET;
    }
    tooltipTop = Math.min(
      Math.max(tooltipTop, 8),
      Math.max(geometry.height - estimatedHeight - 8, 8),
    );
  }
  const legendStyle = {
    fill: "var(--chart-label)",
    paintOrder: "stroke" as const,
    stroke: "var(--card)",
    strokeWidth: 3,
  };

  return (
    <div
      ref={wrapRef}
      onDoubleClick={() => setViewport(null)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      title={isZoomed ? t("拖动平移 · 双击复位") : t("滚轮缩放 · 拖动平移 · 双击复位")}
      className={`relative w-full select-none ${heightClass ?? "[--chart-h:260px] sm:[--chart-h:340px] lg:[--chart-h:440px] 2xl:[--chart-h:480px]"} ${
        panning ? "cursor-grabbing" : isZoomed ? "cursor-grab" : ""
      }`}
      style={{
        height: `calc(var(--chart-h) + ${panes.length * (PANE_HEIGHT + PANE_GAP)}px)`,
        touchAction: multiTouch ? "none" : "pan-y",
      }}
    >
      <svg width={geometry.width} height={geometry.height} className="block overflow-visible">
        <defs>
          <linearGradient id={`grad-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: stroke }} stopOpacity="0.18" />
            <stop offset="100%" style={{ stopColor: stroke }} stopOpacity="0" />
          </linearGradient>
        </defs>

        {geometry.sessionBands.map((band) => (
          <g key={`session-${band.key}`}>
            <rect
              x={band.x0}
              y={geometry.padTop}
              width={Math.max(band.x1 - band.x0, 0)}
              height={Math.max(geometry.priceBottom - geometry.padTop, 0)}
              style={{ fill: "var(--chart-extended)" }}
            />
            <line
              x1={band.x0}
              x2={band.x0}
              y1={geometry.padTop}
              y2={geometry.priceBottom}
              strokeWidth="1"
              strokeDasharray="3 3"
              style={{ stroke: "var(--chart-reference)" }}
            />
            <line
              x1={band.x1}
              x2={band.x1}
              y1={geometry.padTop}
              y2={geometry.priceBottom}
              strokeWidth="1"
              strokeDasharray="3 3"
              style={{ stroke: "var(--chart-reference)" }}
            />
            <text
              x={band.x0 + 4}
              y={geometry.padTop + 9}
              fontSize="8.5"
              style={{ fill: "var(--chart-label)" }}
            >
              {band.label}
            </text>
          </g>
        ))}

        {geometry.gridLines.map((line) => (
          <g key={line.y}>
            <line
              x1={geometry.padLeft}
              x2={geometry.width - geometry.padRight}
              y1={line.y}
              y2={line.y}
              strokeWidth="1"
              style={{ stroke: "var(--chart-grid)" }}
            />
            <text
              x={geometry.width - geometry.padRight + 8}
              y={line.y + 3.5}
              fontSize="10"
              className="num"
              style={{ fill: "var(--chart-label)" }}
            >
              {line.label}
            </text>
          </g>
        ))}

        {geometry.overlayBands.map((band) => (
          <path key={band.key} d={band.path} style={{ fill: band.color }} />
        ))}

        {geometry.referenceY !== null && (
          <g>
            <line
              x1={geometry.padLeft}
              x2={geometry.width - geometry.padRight}
              y1={geometry.referenceY}
              y2={geometry.referenceY}
              strokeWidth="1"
              strokeDasharray="4 4"
              style={{ stroke: "var(--chart-reference)" }}
            />
            <text
              x={geometry.padLeft + 2}
              y={geometry.referenceY - 5}
              fontSize="9"
              style={{ fill: "var(--chart-label)" }}
            >
              {t("昨收")}
            </text>
          </g>
        )}

        {geometry.overlayLines.map((line) => (
          <path
            key={line.key}
            d={line.path}
            fill="none"
            strokeWidth={line.width}
            strokeDasharray={line.dashed ? "4 3" : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
            style={{ stroke: line.color }}
          />
        ))}

        {geometry.volumePaths.positive && (
          <path
            d={geometry.volumePaths.positive}
            fill="none"
            strokeWidth={geometry.volumePaths.width}
            opacity="0.24"
            style={{ stroke: "var(--positive)" }}
          />
        )}
        {geometry.volumePaths.negative && (
          <path
            d={geometry.volumePaths.negative}
            fill="none"
            strokeWidth={geometry.volumePaths.width}
            opacity="0.24"
            style={{ stroke: "var(--negative)" }}
          />
        )}

        {mode === "candle" ? (
          <g>
            {geometry.candles.map((candle, index) => {
              const color = candle.up ? "var(--positive)" : "var(--negative)";
              // 盘前 / 盘后的蜡烛淡化，突出常规交易时段
              const opacity = geometry.extendedPoints[index] ? 0.45 : 1;
              return (
                <g key={`candle-${points[index]?.t ?? index}`} opacity={opacity}>
                  <line
                    x1={candle.x}
                    x2={candle.x}
                    y1={candle.wickTop}
                    y2={candle.wickBottom}
                    strokeWidth="1"
                    style={{ stroke: color }}
                  />
                  <rect
                    x={candle.x - candle.width / 2}
                    y={candle.bodyTop}
                    width={candle.width}
                    height={candle.bodyHeight}
                    style={{ fill: color }}
                  />
                </g>
              );
            })}
          </g>
        ) : (
          <>
            <path d={geometry.areaPath} fill={`url(#grad-${gradientId})`} />
            <path
              key={`${range}-${points.length}-${points[0]?.t ?? 0}`}
              d={geometry.linePath}
              fill="none"
              strokeWidth="1.6"
              style={{ stroke }}
              strokeLinejoin="round"
              strokeLinecap="round"
              pathLength={1}
              className="chart-line"
            />
          </>
        )}

        {geometry.alertMarkers.map((marker) => (
          <g key={`alert-${marker.id}`}>
            <line
              x1={geometry.padLeft}
              x2={geometry.width - geometry.padRight}
              y1={marker.y}
              y2={marker.y}
              strokeWidth="1"
              strokeDasharray="2 3"
              style={{ stroke: "var(--accent)" }}
            />
            <text
              x={geometry.padLeft + 2}
              y={marker.y - 4}
              fontSize="9"
              className="num"
              style={{ fill: "var(--accent)" }}
            >
              {marker.label}
            </text>
          </g>
        ))}

        {geometry.panes.map((pane) => (
          <g key={pane.id}>
            <line
              x1={geometry.padLeft}
              x2={geometry.width - geometry.padRight}
              y1={pane.top}
              y2={pane.top}
              strokeWidth="1"
              style={{ stroke: "var(--chart-grid)" }}
            />

            {pane.zeroY !== null && (
              <line
                x1={geometry.padLeft}
                x2={geometry.width - geometry.padRight}
                y1={pane.zeroY}
                y2={pane.zeroY}
                strokeWidth="1"
                strokeDasharray="2 3"
                style={{ stroke: "var(--chart-reference)" }}
              />
            )}

            {pane.guides.map((guide) => (
              <g key={`${pane.id}-guide-${guide.value}`}>
                <line
                  x1={geometry.padLeft}
                  x2={geometry.width - geometry.padRight}
                  y1={guide.y}
                  y2={guide.y}
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  style={{ stroke: "var(--chart-reference)" }}
                />
                <text
                  x={geometry.width - geometry.padRight + 8}
                  y={guide.y + 3}
                  fontSize="9"
                  className="num"
                  style={{ fill: "var(--chart-label)" }}
                >
                  {guide.label ?? guide.value}
                </text>
              </g>
            ))}

            {pane.histograms.map((histogram, index) => (
              <g key={`${pane.id}-histogram-${index}`}>
                {histogram.positive && (
                  <path
                    d={histogram.positive}
                    fill="none"
                    strokeWidth={histogram.width}
                    opacity="0.5"
                    style={{ stroke: "var(--positive)" }}
                  />
                )}
                {histogram.negative && (
                  <path
                    d={histogram.negative}
                    fill="none"
                    strokeWidth={histogram.width}
                    opacity="0.5"
                    style={{ stroke: "var(--negative)" }}
                  />
                )}
              </g>
            ))}

            {pane.lines.map((line) => (
              <path
                key={line.key}
                d={line.path}
                fill="none"
                strokeWidth={line.width}
                strokeDasharray={line.dashed ? "4 3" : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
                style={{ stroke: line.color }}
              />
            ))}

            <text
              x={geometry.padLeft + 2}
              y={pane.top + 11}
              fontSize="9.5"
              className="num"
              style={legendStyle}
            >
              {pane.label}
            </text>

            {pane.yLabels.map((label, index) => (
              <text
                key={`${pane.id}-y-${index}`}
                x={geometry.width - geometry.padRight + 8}
                y={label.y}
                fontSize="9"
                className="num"
                style={{ fill: "var(--chart-label)" }}
              >
                {label.label}
              </text>
            ))}
          </g>
        ))}

        {hover !== null &&
          geometry.panes.map((pane, index) => {
            const series = panes[index]?.series.find((item) => item.type === "line");
            const value = series?.values[hover];
            if (value === null || value === undefined || !Number.isFinite(value)) return null;
            return (
              <circle
                key={`dot-${pane.id}`}
                cx={geometry.xFor(hover)}
                cy={pane.yFor(value)}
                r="3"
                strokeWidth="1.5"
                style={{ fill: series?.color, stroke: "var(--card)" }}
              />
            );
          })}


        {hoverGeom && (
          <g>
            <line
              x1={hoverGeom.x}
              x2={hoverGeom.x}
              y1={geometry.padTop}
              y2={geometry.panesBottom}
              strokeWidth="1"
              strokeDasharray="3 3"
              style={{ stroke: "var(--chart-crosshair)" }}
            />
            <circle
              cx={hoverGeom.x}
              cy={hoverGeom.y}
              r="4"
              strokeWidth="2"
              style={{ fill: stroke, stroke: "var(--card)" }}
            />
          </g>
        )}

        {geometry.xLabels.map((label, index) => (
          <text
            key={`${label.label}-${index}`}
            x={label.x}
            y={geometry.height - 6}
            textAnchor={label.anchor}
            fontSize="10"
            className="num"
            style={{ fill: "var(--chart-label)" }}
          >
            {label.label}
          </text>
        ))}

        <rect
          x={geometry.padLeft}
          y={0}
          width={Math.max(geometry.width - geometry.padLeft - geometry.padRight, 1)}
          height={geometry.height}
          fill="transparent"
          onPointerMove={(event) => {
            if (panning) return;
            // 双指缩放/平移时不显示单根 K 线信息
            if (multiTouch || pointersRef.current.size >= 2) return;
            // 单指「看单根」模式由容器统一处理
            if (inspectRef.current !== null) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const offsetX = event.clientX - rect.left;
            const offsetY = event.clientY - rect.top;
            const ratio = offsetX / Math.max(rect.width, 1);
            const index = Math.round(ratio * (points.length - 1));
            setHover(Math.min(points.length - 1, Math.max(0, index)));
            setPointer({ x: geometry.padLeft + offsetX, y: offsetY });
          }}
          onPointerLeave={() => {
            setHover(null);
            setPointer(null);
          }}
        />
      </svg>

      {isZoomed && (
        <div className="absolute bottom-[26px] left-2 z-10 hidden items-center gap-1.5 sm:flex rounded-md border border-border bg-card/90 px-1.5 py-0.5 text-[11.5px] text-muted-foreground shadow-sm backdrop-blur">
          <span className="num text-foreground/80">{zoomRangeLabel}</span>
          <span className="num opacity-60">
            {points.length}/{totalPoints}
          </span>
          <button
            type="button"
            onClick={() => setViewport(null)}
            className="rounded px-1 text-[11.5px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
            aria-label={t("重置缩放")}
            title={t("重置缩放（也可以双击图表）")}
          >
            {t("重置")}
          </button>
        </div>
      )}

      {hovered && (
        <div
          ref={tooltipRef}
          className="pointer-events-none absolute z-10 w-[228px] overflow-hidden rounded-xl border border-border bg-popover/95 text-[12px] shadow-[var(--shadow-pop)] backdrop-blur-md"
          style={{ left: tooltipLeft, top: tooltipTop }}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-2.5 py-1.5">
            <span className="flex min-w-0 items-center gap-1 text-[11.5px] leading-4 text-muted-foreground">
              {hoverSession !== "regular" && (
                <span className="shrink-0 rounded-sm bg-muted px-1 text-[11px] leading-[14px] text-foreground/70">
                  {hoverSession === "pre" ? t("盘前") : t("盘后")}
                </span>
              )}
              <span className="truncate">{formatFullTime(hovered.t, timezone)}</span>
            </span>
            <span
              className={`num inline-flex items-center gap-0.5 rounded-full px-1.5 py-[1px] text-[11.5px] font-medium leading-4 ${changeToneClass}`}
            >
              {hoverChange.changePercent !== null && (
                <svg width="8" height="8" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d={changeUp ? "M7 17 17 7M17 7H8M17 7v9" : "M7 7l10 10M17 17H8M17 17V8"}
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              {formatPercent(hoverChange.changePercent)}
            </span>
          </div>

          <div className="px-2.5 pb-2 pt-2">
            <div className="flex items-baseline justify-between gap-2">
              <span
                className="num text-[18px] font-medium leading-none tracking-tight"
                style={{ color: stroke }}
              >
                {formatPrice(hovered.close, currency)}
              </span>
              <span className={`num text-[12px] leading-4 ${changeTextClass}`}>
                {changeAmountLabel}
              </span>
            </div>

            <div className="mt-2 grid grid-cols-[auto_1fr_auto_1fr] items-center gap-x-2 gap-y-1 text-[11.5px] leading-4">
              <span className="text-muted-foreground">{t("开")}</span>
              <span className="num text-right text-foreground/85">
                {formatPrice(hovered.open, currency)}
              </span>
              <span className="pl-1 text-muted-foreground">{t("高")}</span>
              <span className="num text-right text-foreground/85">
                {formatPrice(hovered.high, currency)}
              </span>
              <span className="text-muted-foreground">{t("低")}</span>
              <span className="num text-right text-foreground/85">
                {formatPrice(hovered.low, currency)}
              </span>
              <span className="pl-1 text-muted-foreground">{t("量")}</span>
              <span className="num text-right text-foreground/85">
                {formatCompact(hovered.volume)}
              </span>
            </div>
          </div>

          {overlays.map((overlay) => (
            <div key={overlay.id} className="border-t border-border px-2.5 py-1.5">
              <div className="mb-0.5 text-[11px] tracking-wide text-muted-foreground">
                {overlay.label}
              </div>
              {overlay.series.map((series) => (
                <div
                  key={series.label}
                  className="flex items-center justify-between gap-2 leading-4"
                >
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: series.color }}
                    />
                    {series.label}
                  </span>
                  <span className="num text-foreground/85">
                    {formatIndicatorValue(series.values[hoverIndex])}
                  </span>
                </div>
              ))}
            </div>
          ))}

          {panes.map((pane) => (
            <div key={pane.id} className="border-t border-border px-2.5 py-1.5">
              <div className="mb-0.5 text-[11px] tracking-wide text-muted-foreground">
                {pane.label}
              </div>
              {pane.series.map((series) => (
                <div
                  key={series.label}
                  className="flex items-center justify-between gap-2 leading-4"
                >
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: series.color }}
                    />
                    {series.label}
                  </span>
                  <span className="num text-foreground/85">
                    {formatIndicatorValue(series.values[hoverIndex])}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

    </div>
  );
}


