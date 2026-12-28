"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import PageShell from "@/components/PageShell";
import DrawdownChart from "@/components/backtest/DrawdownChart";
import EquityChart from "@/components/backtest/EquityChart";
import BatchResults from "@/components/backtest/BatchResults";
import BacktestGuide, { CollapsibleStep, StepHeading } from "@/components/backtest/BacktestGuide";
import NumberField from "@/components/backtest/NumberField";
import StrategyPicker from "@/components/backtest/StrategyPicker";
import StrategyCorrelationMatrix from "@/components/backtest/StrategyCorrelationMatrix";
import SymbolLibrary from "@/components/backtest/SymbolLibrary";
import SymbolPicker from "@/components/backtest/SymbolPicker";
import { useI18n } from "@/lib/i18n";
import { readActiveWorkspace, withWorkspace } from "@/lib/active-workspace";
import { formatNumber, formatPercent, formatPrice } from "@/lib/format";
import {
  DEFAULT_PARAMS,
  computeSignalDuties,
  RISK_CONFIG,
  RISK_FIELDS,
  parseRisk,
  parseTuning,
  resolveStrategyParams,
  runBacktest,
  serializeTuning,
  setStrategyParam,
  stopText,
  strategyEntryText,
  strategyExitText,
  type BacktestParams,
} from "@/lib/backtest";
import { FIELD_CONFIG, STRATEGY_MAP } from "@/lib/backtest-catalog";
import { buildStrategyCorrelation } from "@/lib/backtest-corr";
import {
  addSnapshot,
  buildSnapshot,
  isLegacySnapshot,
  loadSnapshots,
  removeSnapshot,
  MAX_COMPARE,
  type BacktestSnapshot,
} from "@/lib/backtest-snapshot";
import {
  BACKTEST_RANGES,
  defaultBacktestInterval,
  estimateBars,
  intervalsForBacktest,
  barsPerYear,
} from "@/lib/backtest-frame";
import {
  ALL_SYMBOLS_ID,
  LEGACY_HISTORY_KEY,
  LEGACY_LIBRARY_KEY,
  LIBRARY_KEY,
  MAX_BACKTEST_GROUPS,
  MAX_BACKTEST_SYMBOLS,
  addSymbol,
  allocationOf,
  clearAllocation,
  clearSymbolGroups,
  clearSymbols,
  createGroup,
  deleteGroup,
  emptyLibrary,
  libraryFromHistory,
  moveGroup,
  removeSymbol,
  renameGroup,
  sanitizeLibrary,
  setSymbolWeight,
  symbolsOf,
  toggleSymbolGroup,
  type BacktestLibrary,
} from "@/lib/backtest-library";
import {
  buildBatchError,
  buildBatchRow,
  mapWithConcurrency,
  type BatchBacktestRow,
} from "@/lib/backtest-batch";
import {
  mergeSnapshots,
  normalizeSnapshotIds,
  parseSnapshotsCache,
  payloadToSnapshots,
  sameSnapshotPayload,
  serializeSnapshotsCache,
  snapshotsToPayload,
} from "@/lib/backtest-cloud";
import {
  DEFAULT_WATCHLIST,
  INTERVAL_CONFIG,
  RANGE_CONFIG,
  type ChartPoint,
  type IntervalKey,
  type RangeKey,
} from "@/lib/types";
import { libraryCacheKey, readLibraryCache, snapshotsCacheKey, writeLibraryCache, writeSnapshotsCache } from "@/lib/backtest-storage";
import { loadWatchlistSymbols } from "@/lib/watchlist-import";

const SYMBOL_RE = /^[A-Z0-9.^=-]{1,12}$/;

/** 导入自选股时用的代码规则：回测库允许 `^GSPC` / `=F`，比研究页宽松 */
function normalizeLibrarySymbol(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = value.trim().toUpperCase();
  return SYMBOL_RE.test(cleaned) ? cleaned : "";
}

const NO_POINTS: ChartPoint[] = [];

const CAPITALS = [1_000, 10_000, 100_000];

export default function BacktestDashboard() {
  const { t } = useI18n();
  const [symbol, setSymbol] = useState<string>(DEFAULT_WATCHLIST[0]);
  const [draft, setDraft] = useState<string>(DEFAULT_WATCHLIST[0]);
  const [library, setLibrary] = useState<BacktestLibrary>(() => ({
    ...emptyLibrary(),
    symbols: [DEFAULT_WATCHLIST[0]],
  }));
  const [libraryReady, setLibraryReady] = useState(false);
  const [activeGroupId, setActiveGroupId] = useState<string>(ALL_SYMBOLS_ID);
  const [batch, setBatch] = useState<{
    groupName: string;
    range: RangeKey;
    interval: IntervalKey;
    rows: BatchBacktestRow[];
    running: boolean;
    done: number;
    total: number;
  } | null>(null);
  const batchRef = useRef(0);
  const resultRef = useRef<HTMLElement | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);
  const [range, setRange] = useState<RangeKey>("5Y");
  const [interval, setIntervalKey] = useState<IntervalKey>(defaultBacktestInterval("5Y"));
  const [params, setParams] = useState<BacktestParams>(DEFAULT_PARAMS);
  /** 行情连同它属于哪个「代码 + 区间 + 周期」一起存，切换后旧行情不会顶着新名字显示 */
  const [loaded, setLoaded] = useState<{ key: string; points: ChartPoint[] } | null>(null);
  const chartKey = `${symbol}|${range}|${interval}`;
  const points = loaded?.key === chartKey ? loaded.points : NO_POINTS;
  const [currency, setCurrency] = useState("USD");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const [snapshots, setSnapshots] = useState<BacktestSnapshot[]>([]);
  const [shareUrl, setShareUrl] = useState("");
  const [shareCopied, setShareCopied] = useState(false);
  const [shareBusyId, setShareBusyId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [importingWatchlist, setImportingWatchlist] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const urlSyncedRef = useRef(false);

  /* -------------------------- Phase 1c 云端同步状态 -------------------------- */
  const [cloudUserId, setCloudUserId] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const libraryRef = useRef<{
    version: number;
    ready: boolean;
    saving: boolean;
    dirty: boolean;
    skipNext: boolean;
    timer: number | null;
  }>({ version: 0, ready: false, saving: false, dirty: false, skipNext: false, timer: null });
  const librarySnapshotRef = useRef<BacktestLibrary>(library);
  const snapshotsRef = useRef<{
    ready: boolean;
    saving: boolean;
    dirty: boolean;
    skipNext: boolean;
    timer: number | null;
  }>({ ready: false, saving: false, dirty: false, skipNext: false, timer: null });
  const snapshotsSnapshotRef = useRef<BacktestSnapshot[]>([]);

  // 读取标的库（没有新键时把旧版「最近回测」迁移过来）
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LIBRARY_KEY);
      if (raw) {
        const stored = sanitizeLibrary(JSON.parse(raw));
        if (stored.symbols.length > 0) {
          setLibrary(stored);
          return;
        }
      }
      // v1 的归属是单个分组字符串，sanitizeLibrary 会统一升级成数组
      const legacyLibrary = window.localStorage.getItem(LEGACY_LIBRARY_KEY);
      if (legacyLibrary) {
        const migrated = sanitizeLibrary(JSON.parse(legacyLibrary));
        if (migrated.symbols.length > 0) {
          setLibrary(migrated);
          return;
        }
      }
      const legacyHistory = window.localStorage.getItem(LEGACY_HISTORY_KEY);
      if (legacyHistory) {
        const migrated = libraryFromHistory(JSON.parse(legacyHistory));
        if (migrated.symbols.length > 0) setLibrary(migrated);
      }
    } catch {
      // 忽略
    } finally {
      // 读完（或确认没有存档）后再允许写回，避免首帧把存档覆盖成默认值
      setLibraryReady(true);
    }
  }, []);

  useEffect(() => {
    if (!libraryReady) return;
    // 已登录时这份数据归云端（写 per-user 缓存），共享 key 只留给游客/未登录，
    // 否则换账号会互相看到对方的回测库。
    if (cloudUserId) return;
    try {
      window.localStorage.setItem(LIBRARY_KEY, JSON.stringify(library));
    } catch {
      // 忽略
    }
  }, [library, libraryReady, cloudUserId]);

  /* --------------------------- Phase 1c 云端同步 ---------------------------- */

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { authEnabled?: boolean; user?: { id: string } | null }) => {
        if (cancelled) return;
        if (data.authEnabled && data.user) setCloudUserId(data.user.id);
      })
      .catch(() => {
        // 未登录 / 接口失败：保持纯本地模式
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const flushLibrary = useCallback(async () => {
    if (libraryRef.current.saving || !libraryRef.current.ready || !cloudUserId) return;
    libraryRef.current.saving = true;

    try {
      while (libraryRef.current.dirty) {
        libraryRef.current.dirty = false;
        const snapshot = librarySnapshotRef.current;
        const response = await fetch("/api/me/backtest-library", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            data: snapshot,
            expectedVersion: libraryRef.current.version,
            workspaceId: readActiveWorkspace() || undefined,
          }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          library?: { version: number; data: unknown } | null;
          error?: string;
        };

        if (response.ok && payload.library) {
          libraryRef.current.version = payload.library.version;
          if (!readActiveWorkspace()) writeLibraryCache(cloudUserId, snapshot);
          setCloudError(null);
          continue;
        }

        if (response.status === 409 && payload.library) {
          const remote = sanitizeLibrary(payload.library.data);
          libraryRef.current.version = payload.library.version;
          libraryRef.current.skipNext = true;
          librarySnapshotRef.current = remote;
          if (!readActiveWorkspace()) writeLibraryCache(cloudUserId, remote);
          setLibrary(remote);
          setCloudError(t("回测库已在其他设备更新，已同步最新版本"));
          break;
        }

        if (response.status === 501) break;
        setCloudError(payload.error || t("回测数据同步失败"));
        break;
      }
    } catch {
      setCloudError(t("回测数据同步失败"));
    } finally {
      libraryRef.current.saving = false;
    }
  }, [cloudUserId, t]);

  // 登录后首次合并：云端有数据就用云端，云端为空则把本地（或该账号缓存）导入一次。
  useEffect(() => {
    if (!libraryReady || !cloudUserId) return;
    if (libraryRef.current.ready) return;
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(
          withWorkspace("/api/me/backtest-library", readActiveWorkspace()),
          { cache: "no-store" },
        );
        const payload = (await response.json().catch(() => ({}))) as {
          library?: { version: number; data: unknown } | null;
          error?: string;
        };
        if (cancelled) return;
        if (response.status === 501) return; // 迁移未应用：静默跳过
        if (!response.ok || !payload.library) {
          setCloudError(payload.error || t("回测数据同步失败"));
          return;
        }

        const remote = sanitizeLibrary(payload.library.data);
        libraryRef.current.version = payload.library.version;
        libraryRef.current.ready = true;

        // 团队工作区：云端为唯一事实来源（空库就是空库），不读也不写个人缓存。
        const activeWorkspace = readActiveWorkspace();
        if (activeWorkspace) {
          librarySnapshotRef.current = remote;
          libraryRef.current.skipNext = true;
          setLibrary(remote);
          return;
        }

        if (remote.symbols.length > 0) {
          librarySnapshotRef.current = remote;
          writeLibraryCache(cloudUserId, remote);
          libraryRef.current.skipNext = true;
          setLibrary(remote);
          return;
        }

        const cached = readLibraryCache(cloudUserId);
        const local = cached && cached.symbols.length > 0 ? cached : library;
        if (local.symbols.length === 0) return;

        librarySnapshotRef.current = local;
        writeLibraryCache(cloudUserId, local);
        libraryRef.current.dirty = true;
        void flushLibrary();
      } catch {
        if (!cancelled) setCloudError(t("回测数据同步失败"));
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryReady, cloudUserId]);

  // 标的库变化后 800ms 防抖写回；冲突时应用服务端最新版本。
  useEffect(() => {
    librarySnapshotRef.current = library;
    if (!libraryReady || !cloudUserId || !libraryRef.current.ready) return;
    if (!readActiveWorkspace()) writeLibraryCache(cloudUserId, library);
    if (libraryRef.current.skipNext) {
      libraryRef.current.skipNext = false;
      return;
    }

    libraryRef.current.dirty = true;
    if (libraryRef.current.timer) window.clearTimeout(libraryRef.current.timer);
    libraryRef.current.timer = window.setTimeout(() => {
      libraryRef.current.timer = null;
      void flushLibrary();
    }, 800);

    return () => {
      if (libraryRef.current.timer) {
        window.clearTimeout(libraryRef.current.timer);
        libraryRef.current.timer = null;
      }
    };
  }, [library, libraryReady, cloudUserId, flushLibrary]);

  const flushSnapshots = useCallback(async () => {
    if (snapshotsRef.current.saving || !snapshotsRef.current.ready || !cloudUserId) return;
    snapshotsRef.current.saving = true;

    try {
      while (snapshotsRef.current.dirty) {
        snapshotsRef.current.dirty = false;
        const payload = snapshotsToPayload(snapshotsSnapshotRef.current);
        const response = await fetch("/api/me/backtest-snapshots", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            snapshots: payload,
            workspaceId: readActiveWorkspace() || undefined,
          }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          snapshots?: unknown;
          error?: string;
        };

        if (response.ok) {
          if (!readActiveWorkspace()) writeSnapshotsCache(cloudUserId, snapshotsSnapshotRef.current);
          setCloudError(null);
          continue;
        }

        if (response.status === 501) break;
        setCloudError(data.error || t("回测数据同步失败"));
        break;
      }
    } catch {
      setCloudError(t("回测数据同步失败"));
    } finally {
      snapshotsRef.current.saving = false;
    }
  }, [cloudUserId, t]);

  // 登录后首次合并：同 key（symbol + label + createdAt）云端优先，本地独有的补一次上行。
  useEffect(() => {
    if (!cloudUserId) return;
    if (snapshotsRef.current.ready) return;
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(
          withWorkspace("/api/me/backtest-snapshots", readActiveWorkspace()),
          { cache: "no-store" },
        );
        const payload = (await response.json().catch(() => ({}))) as {
          snapshots?: unknown;
          error?: string;
        };
        if (cancelled) return;
        if (response.status === 501) return; // 迁移未应用：静默跳过
        if (!response.ok) {
          setCloudError(payload.error || t("回测数据同步失败"));
          return;
        }

        const cloud = payloadToSnapshots(payload.snapshots);
        // 团队工作区：云端为准，个人缓存既不读也不写。
        const activeWorkspace = readActiveWorkspace();
        if (activeWorkspace) {
          snapshotsRef.current.ready = true;
          snapshotsSnapshotRef.current = cloud;
          snapshotsRef.current.skipNext = true;
          setSnapshots(cloud);
          return;
        }

        const cached = parseSnapshotsCache(
          window.localStorage.getItem(snapshotsCacheKey(cloudUserId)),
        );
        const localSource = cached.length > 0 ? cached : snapshots;
        const merged = normalizeSnapshotIds(mergeSnapshots(localSource, cloud));

        snapshotsRef.current.ready = true;
        snapshotsSnapshotRef.current = merged;
        writeSnapshotsCache(cloudUserId, merged);
        setSnapshots(merged);
        snapshotsRef.current.skipNext = true;

        if (!sameSnapshotPayload(snapshotsToPayload(merged), snapshotsToPayload(cloud))) {
          snapshotsRef.current.dirty = true;
          void flushSnapshots();
        }
      } catch {
        if (!cancelled) setCloudError(t("回测数据同步失败"));
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudUserId]);

  // 快照增删后 800ms 防抖写回。
  useEffect(() => {
    snapshotsSnapshotRef.current = snapshots;
    if (!cloudUserId || !snapshotsRef.current.ready) return;
    if (!readActiveWorkspace()) writeSnapshotsCache(cloudUserId, snapshots);
    if (snapshotsRef.current.skipNext) {
      snapshotsRef.current.skipNext = false;
      return;
    }

    snapshotsRef.current.dirty = true;
    if (snapshotsRef.current.timer) window.clearTimeout(snapshotsRef.current.timer);
    snapshotsRef.current.timer = window.setTimeout(() => {
      snapshotsRef.current.timer = null;
      void flushSnapshots();
    }, 800);

    return () => {
      if (snapshotsRef.current.timer) {
        window.clearTimeout(snapshotsRef.current.timer);
        snapshotsRef.current.timer = null;
      }
    };
  }, [snapshots, cloudUserId, flushSnapshots]);

  // 只有合法代码才请求（避免删除输入时 404 报错）
  const load = useCallback(
    async (nextSymbol: string, nextRange: RangeKey, nextInterval: IntervalKey) => {
      if (!SYMBOL_RE.test(nextSymbol)) return;
      const requestId = ++requestRef.current;
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(
          `/api/chart?symbol=${encodeURIComponent(nextSymbol)}&range=${nextRange}&interval=${nextInterval}`,
          { cache: "no-store" },
        );
        if (requestId !== requestRef.current) return;
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || `加载失败（${response.status}）`);
        }
        const data = (await response.json()) as { points: ChartPoint[]; currency: string };
        if (requestId !== requestRef.current) return;
        setLoaded({
          key: `${nextSymbol}|${nextRange}|${nextInterval}`,
          points: data.points ?? [],
        });
        setCurrency(data.currency ?? "USD");
      } catch (err) {
        if (requestId !== requestRef.current) return;
        setLoaded(null);
        setError(err instanceof Error ? err.message : "加载失败");
      } finally {
        if (requestId === requestRef.current) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void load(symbol, range, interval);
  }, [symbol, range, interval, load]);

  const result = useMemo(
    () => (points.length > 0 ? runBacktest(points, params, interval) : null),
    [points, params, interval],
  );

  /** 各策略看多占比：让「联动」效果可见，也能看出某策略是不是几乎不触发 */
  const strategyDuties = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of computeSignalDuties(points, params)) map[item.key] = item.duty;
    return map;
  }, [points, params]);

  /**
   * 该股「各策略两两相关性」：同一份行情点跑 21 次单策略回测（+买入持有），
   * 纯本地计算，点批量结果换标的时会跟着重算。
   *
   * `useDeferredValue` 让矩阵跟着参数「稍后」重算：拖参数 / 改周期时输入框不会卡，
   * 矩阵慢一帧更新完全可以接受（5 年日线单次约 60ms）。
   */
  const deferredParams = useDeferredValue(params);
  const strategyCorr = useMemo(
    () => buildStrategyCorrelation(points, deferredParams, interval),
    [points, deferredParams, interval],
  );

  // —— 快照：读取本地保存的对比记录 ——
  useEffect(() => {
    setSnapshots(loadSnapshots());
  }, []);

  // —— URL 同步：首次用 URL 里的配置覆盖默认值，之后把配置写回 query（可分享 / 收藏）——
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const readNumber = (key: string, min: number, max: number): number | null => {
      const raw = Number.parseFloat(query.get(key) ?? "");
      return Number.isFinite(raw) ? Math.min(max, Math.max(min, raw)) : null;
    };

    const urlSymbol = (query.get("symbol") ?? "").toUpperCase();
    if (SYMBOL_RE.test(urlSymbol)) {
      setSymbol(urlSymbol);
      setDraft(urlSymbol);
      setLibrary((prev) => addSymbol(prev, urlSymbol));
    }

    const validRange = BACKTEST_RANGES.find((item) => item === query.get("range"));
    const nextRange = validRange ?? null;
    if (validRange) setRange(validRange);

    const allowed = intervalsForBacktest(validRange ?? "5Y");
    const validInterval = allowed.find((item) => item === query.get("interval"));
    if (validInterval) setIntervalKey(validInterval);

    const strategies = (query.get("strategies") ?? "")
      .split(",")
      .filter((item) => item in STRATEGY_MAP);
    const combine = query.get("combine");

    const patch: Partial<BacktestParams> = {};
    const mapping: Array<[string, keyof BacktestParams, number, number]> = [
      ["capital", "initialCapital", 100, 100_000_000],
      ["feeBps", "feeBps", 0, 50],
    ];
    for (const [queryKey, paramKey, min, max] of mapping) {
      const value = readNumber(queryKey, min, max);
      if (value !== null) (patch as Record<string, number>)[paramKey] = value;
    }
    setParams((prev) => ({
      ...prev,
      ...patch,
      risk: parseRisk(query),
      ...(strategies.length > 0 ? { strategies } : {}),
      tuning: parseTuning(query, strategies.length > 0 ? strategies : prev.strategies),
      ...(combine === "all" || combine === "any" ? { combineMode: combine } : {}),
    }));

    urlSyncedRef.current = true;
  }, []);

  // 配置变化 → 写回 URL（replaceState 不污染历史记录）
  useEffect(() => {
    if (!urlSyncedRef.current) return;
    const query = new URLSearchParams();
    query.set("symbol", symbol);
    query.set("range", range);
    query.set("interval", interval);
    query.set("strategies", params.strategies.join(","));
    query.set("combine", params.combineMode);
    query.set("capital", String(params.initialCapital));
    query.set("feeBps", String(params.feeBps));
    // 一律写上 tune（没改过就是空），以便和旧链接的共用参数区分
    query.set("tune", serializeTuning(params.tuning, params.strategies));
    for (const field of RISK_FIELDS) {
      if (params.risk[field] > 0) query.set(RISK_CONFIG[field].query, String(params.risk[field]));
    }
    window.history.replaceState(null, "", `${window.location.pathname}?${query.toString()}`);
  }, [symbol, range, interval, params]);

  /** 叠加对比的快照（最多 MAX_COMPARE 条） */
  const compareOverlays = useMemo(() => {
    const colors = ["var(--chart-series-2)", "var(--chart-series-3)", "var(--chart-series-4)"];
    return compareIds
      .map((id) => snapshots.find((item) => item.id === id))
      .filter((item): item is BacktestSnapshot => Boolean(item))
      .map((item, index) => ({
        label: item.label,
        equity: item.equity,
        color: colors[index % colors.length],
      }));
  }, [compareIds, snapshots]);

  function toggleCompare(id: string) {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id].slice(-MAX_COMPARE),
    );
  }

  function deleteSnapshot(id: string) {
    setSnapshots((prev) => removeSnapshot(prev, id));
    setCompareIds((prev) => prev.filter((item) => item !== id));
  }

  function saveCurrentSnapshot() {
    if (!result) return;
    const label = `${symbol} · ${selectedStrategies[0] ?? ""}${
      selectedStrategies.length > 1 ? ` +${selectedStrategies.length - 1}` : ""
    }${riskLabels.length > 0 ? ` · ${riskLabels.join(" · ")}` : ""}`;
    const snapshot = buildSnapshot({
      id: `${Date.now()}-${symbol}`,
      label,
      symbol,
      range,
      interval,
      params,
      equity: result.equity,
      stats: {
        initialCapital: result.stats.initialCapital,
        totalReturn: result.stats.totalReturn,
        benchmarkReturn: result.stats.benchmarkReturn,
        cagr: result.stats.cagr,
        maxDrawdown: result.stats.maxDrawdown,
        maxDrawdownDays: result.stats.maxDrawdownDays,
        sharpe: result.stats.sharpe,
        tradeCount: result.stats.tradeCount,
      },
    });
    setSnapshots((prev) => addSnapshot(prev, snapshot));
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // 剪贴板不可用时忽略
    }
  }

  /** 把一组快照冻结成只读分享链接（服务端只做校验，不重算回测）。 */
  async function shareSnapshot(item: BacktestSnapshot) {
    setShareBusyId(item.id);
    try {
      const strategy = item.label
        .replace(item.symbol, "")
        .replace(/^[\s·+-]+/, "")
        .trim();
      const response = await fetch("/api/me/share-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resourceType: "backtest",
          resourceId: item.id,
          snapshot: {
            id: item.id,
            title: item.label,
            symbols: [item.symbol],
            backtest: {
              symbol: item.symbol,
              range: item.range,
              interval: item.interval,
              strategy: strategy || item.label,
              initialCapital: item.stats.initialCapital,
              totalReturn: item.stats.totalReturn,
              benchmarkReturn: item.stats.benchmarkReturn,
              cagr: item.stats.cagr,
              maxDrawdown: item.stats.maxDrawdown,
              maxDrawdownDays: item.stats.maxDrawdownDays,
              sharpe: item.stats.sharpe,
              tradeCount: item.stats.tradeCount,
            },
            equity: item.equity,
          },
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        link?: { url?: string };
        error?: string;
      };
      if (!response.ok || !data.link?.url) {
        setCloudError(data.error || t("分享失败"));
        return;
      }
      setShareUrl(data.link.url);
      try {
        await navigator.clipboard.writeText(data.link.url);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2000);
      } catch {
        // 手动复制即可
      }
    } catch {
      setCloudError(t("分享失败"));
    } finally {
      setShareBusyId(null);
    }
  }

  async function copyShareUrl() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // 输入框可手动复制
    }
  }

  function commitSymbol(next: string) {
    if (!SYMBOL_RE.test(next)) return;
    // 新代码不在当前分组里时切回「所有标的」，否则用户会觉得刚搜的代码没进列表
    if (!symbolsOf(library, activeGroupId).includes(next)) setActiveGroupId(ALL_SYMBOLS_ID);
    setSymbol(next);
    setLibrary((prev) => addSymbol(prev, next));
  }

  /* ------------------------------- 标的库分组 ------------------------------ */

  function createLibraryGroup(name: string): string | null {
    const result = createGroup(library, name);
    if (!result) {
      return library.groups.length >= MAX_BACKTEST_GROUPS
        ? `${t("最多")} ${MAX_BACKTEST_GROUPS} ${t("个分组")}`
        : t("分组名称为空或已存在");
    }
    setLibrary(result.library);
    setActiveGroupId(result.group.id);
    return null;
  }

  function renameLibraryGroup(groupId: string, name: string): string | null {
    const next = renameGroup(library, groupId, name);
    if (!next) return t("分组名称为空或已存在");
    setLibrary(next);
    return null;
  }

  function deleteLibraryGroup(groupId: string) {
    setLibrary((prev) => deleteGroup(prev, groupId));
    setActiveGroupId((prev) => (prev === groupId ? ALL_SYMBOLS_ID : prev));
  }

  function removeLibrarySymbol(target: string) {
    setLibrary((prev) => removeSymbol(prev, target));
  }

  function toggleLibraryGroup(target: string, groupId: string) {
    setLibrary((prev) => toggleSymbolGroup(prev, target, groupId));
  }

  function clearLibraryGroups(target: string) {
    setLibrary((prev) => clearSymbolGroups(prev, target));
  }

  function moveLibraryGroup(fromId: string, toId: string) {
    setLibrary((prev) => {
      const from = prev.groups.findIndex((group) => group.id === fromId);
      const to = prev.groups.findIndex((group) => group.id === toId);
      return moveGroup(prev, from, to);
    });
  }

  function clearLibrary() {
    setLibrary((prev) => clearSymbols(prev));
    setActiveGroupId(ALL_SYMBOLS_ID);
    batchRef.current += 1;
    batchAbortRef.current?.abort();
    setBatch(null);
  }

  /** 设置当前分组（口径）里某只标的的仓位百分比，合计由数据层限制在 100% 以内 */
  function setLibraryWeight(symbol: string, percent: number) {
    setLibrary((prev) => setSymbolWeight(prev, activeGroupId, symbol, percent));
  }

  function clearLibraryWeights() {
    setLibrary((prev) => clearAllocation(prev, activeGroupId));
  }

  /* --------------------------- 从行情自选股导入 --------------------------- */

  /**
   * 把「行情」页的自选股导入标的库（按自选股原有顺序排在最前）。
   * 已有代码跳过；返回实际新增数量，用于提示。
   */
  async function importWatchlist() {
    if (importingWatchlist) return;
    setImportingWatchlist(true);
    setImportMessage(null);
    try {
      const { symbols: incoming } = await loadWatchlistSymbols(cloudUserId, {
        limit: MAX_BACKTEST_SYMBOLS,
        normalize: normalizeLibrarySymbol,
      });
      if (incoming.length === 0) {
        setImportMessage(t("行情里还没有自选股"));
        return;
      }

      const existing = new Set(library.symbols);
      const fresh = incoming.filter((item) => !existing.has(item));
      if (fresh.length === 0) {
        setImportMessage(t("自选股都已在标的库里"));
        return;
      }

      const room = Math.max(0, MAX_BACKTEST_SYMBOLS - library.symbols.length);
      if (room === 0) {
        setImportMessage(`${t("标的库已满")}（${MAX_BACKTEST_SYMBOLS}）`);
        return;
      }

      const adding = fresh.slice(0, room);
      setLibrary((prev) => {
        // addSymbol 会把代码插到最前，倒着加一遍，结果正好保持自选股原顺序
        let next = prev;
        for (const item of [...adding].reverse()) next = addSymbol(next, item);
        return next;
      });
      setActiveGroupId(ALL_SYMBOLS_ID);
      setImportMessage(`${t("已从行情导入")} ${adding.length} ${t("只")}`);
    } catch {
      setImportMessage(t("导入失败，请稍后重试"));
    } finally {
      setImportingWatchlist(false);
    }
  }

  /** 导入提示 4 秒后自动消失，避免一直占着侧栏 */
  useEffect(() => {
    if (!importMessage) return;
    const timer = window.setTimeout(() => setImportMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [importMessage]);

  /* ------------------------------- 组合回测 ------------------------------- */

  async function runBatch(groupId: string) {
    const members = symbolsOf(library, groupId);
    const groupName = library.groups.find((group) => group.id === groupId)?.name ?? groupId;
    if (members.length === 0) return;
    // 仓位快照：本次回测结果按「当前分组」的分配计算贡献（与回测参数一起冻住）
    const allocation = allocationOf(library, groupId);

    batchAbortRef.current?.abort();
    const controller = new AbortController();
    batchAbortRef.current = controller;
    const ticket = ++batchRef.current;
    const total = members.length;
    let done = 0;
    setBatch({ groupName, range, interval, rows: [], running: true, done: 0, total });

    const rows = await mapWithConcurrency(members, 3, async (member) => {
      const weight = allocation.percentOf[member] ?? 0;
      let row: BatchBacktestRow;
      if (controller.signal.aborted) return buildBatchError(member, t("已取消"), weight);
      try {
        const response = await fetch(
          `/api/chart?symbol=${encodeURIComponent(member)}&range=${range}&interval=${interval}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { points?: ChartPoint[] };
        const series = data.points ?? [];
        if (series.length === 0) throw new Error(t("数据点不足，无法回测"));
        row = buildBatchRow(member, runBacktest(series, params, interval), weight);
      } catch (err) {
        row = buildBatchError(member, err instanceof Error ? err.message : t("加载失败"), weight);
      }

      done += 1;
      if (batchRef.current === ticket) {
        setBatch((prev) => (prev ? { ...prev, done, rows: [...prev.rows, row] } : prev));
      }
      return row;
    });

    if (batchRef.current !== ticket || controller.signal.aborted) return;
    setBatch({ groupName, range, interval, rows, running: false, done: total, total });
  }

  /** 切换区间时，若当前 K 线周期在该区间不可用，自动落到默认周期 */
  function changeRange(next: RangeKey) {
    setRange(next);
    const allowed = intervalsForBacktest(next);
    setIntervalKey((prev) =>
      allowed.includes(prev) ? prev : defaultBacktestInterval(next),
    );
  }

  const update = (patch: Partial<BacktestParams>) => setParams((prev) => ({ ...prev, ...patch }));

  const allowedIntervals = useMemo(() => intervalsForBacktest(range), [range]);
  const bars = estimateBars(range, interval);
  const frameLabel = `${t(INTERVAL_CONFIG[interval].label)} · ${t(RANGE_CONFIG[range].label)}`;
  const selectedStrategies = params.strategies
    .map((key) => STRATEGY_MAP[key]?.label)
    .filter((label): label is string => Boolean(label));

  const numberInput = (
    id: string,
    label: string,
    value: number,
    limits: { min: number; max: number; step: number },
    onValue: (value: number) => void,
  ) => (
    <label key={id} className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-muted-foreground">{t(label)}</span>
      <NumberField label={t(label)} value={value} {...limits} onChange={onValue} />
    </label>
  );

  /** 每条已选策略一组参数，各用各的默认值，互不影响 */
  const strategyFields = params.strategies.flatMap((key) => {
    const meta = STRATEGY_MAP[key];
    if (!meta) return [];
    const values = resolveStrategyParams(meta, params);
    const needed = meta.minBars?.(values, barsPerYear(interval)) ?? 0;
    return [
      <div key={key} className="space-y-1.5">
        <div className="flex h-5 items-center justify-between gap-2">
          <span className="truncate text-[12px] font-medium text-foreground">{t(meta.label)}</span>
          {params.tuning[key] && (
            <button
              type="button"
              onClick={() =>
                setParams((prev) => {
                  const tuning = { ...prev.tuning };
                  delete tuning[key];
                  return { ...prev, tuning };
                })
              }
              className="shrink-0 text-[11px] text-accent hover:underline"
            >
              {t("恢复默认")}
            </button>
          )}
        </div>
        {points.length > 0 && points.length <= needed && (
          <p className="text-[11.5px] leading-4 text-negative-text">
            {t("这条策略要先积累历史数据，当前区间太短，不会触发交易。请选更长的区间")}（
            <span className="num">
              {points.length} / {needed}
            </span>{" "}
            {t("根 K 线")}）
          </p>
        )}
        {meta.fields.map((name) =>
          numberInput(
            `${key}.${name}`,
            meta.fieldLabels?.[name] ?? FIELD_CONFIG[name].label,
            values[name],
            {
              min: FIELD_CONFIG[name].min,
              max: FIELD_CONFIG[name].max,
              step: FIELD_CONFIG[name].step,
            },
            (value) =>
              setParams((prev) => ({
                ...prev,
                tuning: setStrategyParam(prev.tuning, key, name, value),
              })),
          ),
        )}
      </div>,
    ];
  });

  const riskHints = {
    stopLoss: t("比买入价跌这么多就卖出"),
    trailingStop: t("比买入后的最高价回落这么多就卖出"),
    targetVolatility: t("近期波动比目标大就少买，剩下的留现金"),
  };
  const riskFields = RISK_FIELDS.map((field) => {
    const { label, initial, min, max, step } = RISK_CONFIG[field];
    const value = params.risk[field];
    const set = (next: number) =>
      setParams((prev) => ({ ...prev, risk: { ...prev.risk, [field]: next } }));
    return (
      <div key={field}>
        <div className="flex h-7 items-center justify-between gap-2">
          <label className="flex min-w-0 cursor-pointer items-center gap-2 text-[12px] text-foreground">
            <input
              type="checkbox"
              checked={value > 0}
              onChange={(event) => set(event.target.checked ? initial : 0)}
              className="h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
            />
            {t(label)}
          </label>
          {value > 0 && (
            <NumberField label={t(label)} value={value} min={min} max={max} step={step} onChange={set} />
          )}
        </div>
        <p className="pl-[22px] text-[11px] leading-4 text-muted-foreground">{riskHints[field]}</p>
      </div>
    );
  });
  const riskLabels = RISK_FIELDS.filter((field) => params.risk[field] > 0).map(
    (field) => `${t(RISK_CONFIG[field].label)} ${params.risk[field]}`,
  );

  const moneySummary = [
    `$${params.initialCapital.toLocaleString("en-US")}`,
    `${params.feeBps} bp`,
    ...(riskLabels.length > 0 ? riskLabels : [t("止损未开")]),
  ].join(" · ");

  const fillNote = result?.dividendsIncluded
    ? t("下一根开盘成交，含手续费和分红")
    : t("下一根开盘成交，含手续费，未含分红");
  /** 图上的买卖点：还没卖出的那笔只标买入 */
  const chartTrades = useMemo(() => {
    if (!result) return [];
    if (!result.openPosition) return result.trades;
    return [...result.trades, { entryDate: result.openPosition.entryDate, exitDate: -1 }];
  }, [result]);

  return (
    <PageShell
      title={t("策略回测")}
      description={t("多策略自由组合 · 日线 / 周线 / 月线可选 · 本地回测，含手续费")}
      actions={
        <>
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-[11px] text-muted-foreground transition-colors hover:border-accent/40 hover:bg-hover hover:text-foreground"
          >
            {copied ? t("已复制") : t("复制链接")}
          </button>
          <button
            type="button"
            onClick={() => void load(symbol, range, interval)}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2.5 text-[11px] text-muted-foreground transition-colors hover:border-accent/40 hover:bg-hover hover:text-foreground"
          >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {t("刷新")}
        </button>
        </>
      }
    >
      {result && (
        <button
          type="button"
          onClick={() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
          className="mb-3 flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-[13px] lg:hidden"
        >
          <span className="num min-w-0 truncate text-muted-foreground">
            {symbol} · {t("策略收益")}{" "}
            <b
              className={
                (result.stats.totalReturn ?? 0) >= 0 ? "text-positive-text" : "text-negative-text"
              }
            >
              {formatPercent(result.stats.totalReturn)}
            </b>
          </span>
          <span className="shrink-0 font-medium text-accent">{t("查看结果")} ↓</span>
        </button>
      )}
      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-3 lg:sticky lg:top-[84px] lg:max-h-[calc(100dvh-100px)] lg:self-start lg:overflow-y-auto lg:pr-1 scroll-thin">
          <BacktestGuide />

          {/* 常用的两步（标的、策略）一直展开；资金风控和标的库收起，只显示当前设置 */}
          <section className="overflow-hidden tech-card">
            <div className="p-3">
              <StepHeading
                step={1}
                title={t("标的与区间")}
                extra={
                  <span className="num shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    {frameLabel}
                  </span>
                }
              />
              <SymbolPicker
                value={symbol}
                onChange={commitSymbol}
                onDraft={setDraft}
                invalid={draft.length > 0 && !SYMBOL_RE.test(draft)}
              />

              <div className="mt-3 space-y-2.5">
                <div>
                  <p className="mb-1 text-[12px] text-muted-foreground">{t("回测区间")}</p>
                  <div className="flex gap-1">
                    {BACKTEST_RANGES.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => changeRange(item)}
                        aria-pressed={range === item}
                        className={`num h-7 flex-1 rounded-md border text-[12px] transition-colors ${
                          range === item
                            ? "border-transparent bg-accent-soft font-medium text-accent"
                            : "border-border text-muted-foreground hover:border-accent/30 hover:bg-hover hover:text-foreground"
                        }`}
                      >
                        {t(RANGE_CONFIG[item].label)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-1 flex items-center justify-between text-[12px] text-muted-foreground">
                    {t("K 线周期")}
                    <span className="text-[11.5px] text-muted-foreground/80">
                      ≈ {bars.toLocaleString("en-US")} {t("根 K 线")}
                    </span>
                  </p>
                  <div className="flex gap-1">
                    {allowedIntervals.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setIntervalKey(item)}
                        aria-pressed={interval === item}
                        className={`h-7 flex-1 rounded-md border text-[12px] transition-colors ${
                          interval === item
                            ? "border-transparent bg-accent-soft font-medium text-accent"
                            : "border-border text-muted-foreground hover:border-accent/30 hover:bg-hover hover:text-foreground"
                        }`}
                      >
                        {t(INTERVAL_CONFIG[item].label)}
                      </button>
                    ))}
                  </div>
                  <details className="mt-1.5 text-[11.5px] text-muted-foreground">
                    <summary className="cursor-pointer hover:text-foreground">
                      {t("怎么选 K 线周期？")}
                    </summary>
            <ul className="mt-1 space-y-1 leading-[18px]">
              <li>{t("日线是最常用的回测粒度：数据完整、信号稳定，适合大多数中长线策略。")}</li>
              <li>{t("5 年以上的长线可切到周线或月线：噪音更少、交易更少，但信号更滞后。")}</li>
              <li>{t("3–6 个月的短线可用小时线：噪音和滑点更大，结论仅供参考。")}</li>
            </ul>
                  </details>
                </div>
              </div>
            </div>

            <div className="border-t border-border p-3">
              <StepHeading
                step={2}
                title={t("策略")}
                extra={
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    {params.strategies.length} {t("个已选")}
                  </span>
                }
              />
              <StrategyPicker params={params} onChange={update} duties={strategyDuties} />

              <div className="mt-3 space-y-3 border-t border-border pt-2">
                {strategyFields}
              </div>
            </div>

            <CollapsibleStep id="money" step={3} title={t("资金与风控")} summary={moneySummary}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-muted-foreground">{t("初始资金（USD）")}</span>
                <NumberField
                  label={t("初始资金（USD）")}
                  value={params.initialCapital}
                  min={100}
                  max={100_000_000}
                  step={1000}
                  onChange={(value) => update({ initialCapital: value })}
                  className="h-7 w-[120px] bg-card text-[12.5px]"
                />
              </div>
              <div className="mt-1.5 flex gap-1">
                {CAPITALS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => update({ initialCapital: value })}
                    className={`num flex-1 rounded border px-1 py-1 text-[12px] transition-colors ${
                      params.initialCapital === value
                        ? "border-transparent bg-accent-soft font-medium text-accent"
                        : "border-border text-muted-foreground hover:bg-hover hover:text-foreground"
                    }`}
                  >
                    {value >= 1000 ? `${value / 1000}k` : value}
                  </button>
                ))}
              </div>
              <div className="mt-3">
                {numberInput(
                  "feeBps",
                  "手续费 bp",
                  params.feeBps,
                  { min: 0, max: 50, step: 1 },
                  (value) => update({ feeBps: value }),
                )}
              </div>
              <div className="mt-3 space-y-1.5 border-t border-border pt-2">
                <p className="text-[12px] font-medium text-foreground">
                  {t("风险控制")}
                  <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                    {t("对所有策略生效")}
                  </span>
                </p>
                {riskFields}
                {(params.risk.stopLoss > 0 || params.risk.trailingStop > 0) && (
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    {t("止损后不会马上买回：要等策略给出新的买入信号，或股价涨过止损前的最高价")}
                  </p>
                )}
              </div>
            </CollapsibleStep>

            <CollapsibleStep
              id="library"
              step={4}
              title={t("标的库")}
              summary={`${library.symbols.length} ${t("只")} · ${t("可整组回测")}`}
            >
              <SymbolLibrary
                library={library}
                activeGroupId={activeGroupId}
                onActiveGroupChange={setActiveGroupId}
                currentSymbol={symbol}
                onSelect={commitSymbol}
                onRemove={removeLibrarySymbol}
                onCreateGroup={createLibraryGroup}
                onRenameGroup={renameLibraryGroup}
                onDeleteGroup={deleteLibraryGroup}
                onToggleGroup={toggleLibraryGroup}
                onClearGroups={clearLibraryGroups}
                onMoveGroup={moveLibraryGroup}
                onWeightChange={setLibraryWeight}
                onClearWeights={clearLibraryWeights}
                onClear={clearLibrary}
                onBatchBacktest={(groupId) => void runBatch(groupId)}
                batch={batch}
                onImportWatchlist={() => void importWatchlist()}
                importingWatchlist={importingWatchlist}
                importMessage={importMessage}
              />
            </CollapsibleStep>
          </section>
        </aside>

        <section
          ref={resultRef}
          className="min-w-0 scroll-mt-36 space-y-3 lg:scroll-mt-20"
          aria-busy={loading}
        >
          {batch && (
            <BatchResults
              groupName={batch.groupName}
              rows={batch.rows}
              running={batch.running}
              done={batch.done}
              total={batch.total}
              rangeLabel={t(RANGE_CONFIG[batch.range].label)}
              interval={batch.interval}
              intervalLabel={t(INTERVAL_CONFIG[batch.interval].label)}
              onSelect={commitSymbol}
              onClose={() => {
                batchRef.current += 1;
                batchAbortRef.current?.abort();
                setBatch(null);
              }}
            />
          )}

          {cloudError ? (
            <p className="text-[12.5px] text-negative-text">{cloudError}</p>
          ) : null}

          {error ? (
            <div className="tech-card p-5">
              <p className="text-[13px] text-negative-text">{error}</p>
              <button
                type="button"
                onClick={() => void load(symbol, range, interval)}
                className="mt-2 h-7 rounded-md border border-border px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
              >
                {t("重试")}
              </button>
            </div>
          ) : (loading || loaded?.key !== chartKey) && !result ? (
            <div className="space-y-3">
              <div className="skeleton h-[76px] rounded-xl" />
              <div className="skeleton h-[360px] rounded-xl" />
            </div>
          ) : !result ? (
            <p className="rounded-xl border border-dashed border-border bg-card px-4 py-8 text-center text-[13px] text-muted-foreground">
              {t("数据点不足，无法回测")}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 tech-card px-3 py-2 text-[12px] text-muted-foreground">
                <span className="num text-[13.5px] font-medium tracking-wide text-foreground">
                  {symbol}
                </span>
                <span className="num rounded bg-muted px-1.5 py-0.5">{frameLabel}</span>
                {selectedStrategies.map((label) => (
                  <span
                    key={label}
                    className="rounded border border-accent/25 bg-accent-soft px-1.5 py-0.5 text-accent"
                  >
                    {t(label)}
                  </span>
                ))}
                {riskLabels.map((label) => (
                  <span key={label} className="num rounded border border-border px-1.5 py-0.5">
                    {label}
                  </span>
                ))}
                <span className="num ml-auto inline-flex items-center gap-1.5">
                  {loading && (
                    <span className="h-2.5 w-2.5 animate-spin rounded-full border border-accent border-t-transparent" />
                  )}
                  {fillNote}
                </span>
              </div>

              <section className="tech-card">
                <div className="grid grid-cols-2 p-1.5 xl:grid-cols-4">
                  {[
                    {
                      label: t("策略收益"),
                      value: formatPercent(result.stats.totalReturn),
                      up: (result.stats.totalReturn ?? 0) >= 0,
                      note: `${t("年化收益")} ${formatPercent(result.stats.cagr)}`,
                    },
                    {
                      label: t("买入持有"),
                      value: formatPercent(result.stats.benchmarkReturn),
                      up: (result.stats.benchmarkReturn ?? 0) >= 0,
                      note: `${t("超额收益")} ${
                        result.stats.totalReturn === null || result.stats.benchmarkReturn === null
                          ? "--"
                          : formatPercent(result.stats.totalReturn - result.stats.benchmarkReturn)
                      }`,
                    },
                    {
                      label: t("最大回撤"),
                      value: formatPercent(result.stats.maxDrawdown),
                      up: false,
                      note: `${t("最长回撤")} ${
                        result.stats.maxDrawdownDays === null
                          ? "--"
                          : `${formatNumber(result.stats.maxDrawdownDays, 0)} ${t("天")}`
                      }`,
                    },
                    {
                      label: t("盈亏"),
                      value: result.stats.profit === null ? "--" : formatPrice(result.stats.profit, currency),
                      up: (result.stats.profit ?? 0) >= 0,
                      note: `${t("最终市值")} ${
                        result.stats.finalValue === null
                          ? "--"
                          : formatPrice(result.stats.finalValue, currency)
                      }`,
                    },
                  ].map((item) => (
                    <div key={item.label} className="min-w-0 px-3 py-2.5">
                      <p className="text-[12px] text-muted-foreground">{item.label}</p>
                      <p
                        className={`num mt-0.5 truncate text-[20px] font-semibold sm:text-[22px] ${
                          item.up ? "text-positive-text" : "text-negative-text"
                        }`}
                      >
                        {item.value}
                      </p>
                      <p className="num mt-0.5 text-[11.5px] text-muted-foreground">{item.note}</p>
                    </div>
                  ))}
                </div>
                <dl className="flex flex-wrap gap-x-6 gap-y-1.5 border-t border-border px-4 py-2.5 text-[12px]">
                  {[
                    { label: t("夏普"), value: formatNumber(result.stats.sharpe, 2) },
                    { label: t("胜率"), value: formatPercent(result.stats.winRate, 1).replace("+", "") },
                    {
                      label: result.openPosition ? t("交易次数（含持有中）") : t("交易次数"),
                      value: String(result.stats.tradeCount),
                    },
                    {
                      label: t("平均持仓"),
                      value:
                        result.stats.avgDays === null
                          ? "--"
                          : `${formatNumber(result.stats.avgDays, 0)} ${t("天")}`,
                    },
                    {
                      label: t("持仓占比"),
                      value: formatPercent(result.stats.exposure, 1).replace("+", ""),
                    },
                  ].map((item) => (
                    <div key={item.label} className="flex items-baseline gap-1.5">
                      <dt className="text-muted-foreground">{item.label}</dt>
                      <dd className="num font-medium text-foreground">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="overflow-hidden tech-card">
                <div className="flex flex-wrap items-center justify-between gap-2 tech-card-head px-4 py-2.5">
                  <h2 className="text-[15px] font-bold">{t("净值曲线")}</h2>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={saveCurrentSnapshot}
                      className="inline-flex h-6 items-center gap-1 rounded-md border border-border px-2 text-[11.5px] text-muted-foreground transition-colors hover:border-accent/40 hover:bg-hover hover:text-foreground"
                    >
                      ＋ {t("保存快照")}
                    </button>
                    <span className="num text-[11.5px] text-muted-foreground">
                      {symbol} · {frameLabel}
                    </span>
                  </div>
                </div>

                {snapshots.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-muted/30 px-4 py-2">
                    <span className="text-[11.5px] text-muted-foreground">{t("对比快照")}</span>
                    {snapshots.map((item) => {
                      const active = compareIds.includes(item.id);
                      return (
                        <span
                          key={item.id}
                          className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11.5px] transition-colors ${
                            active
                              ? "border-transparent bg-accent-soft font-medium text-accent"
                              : "border-border text-muted-foreground hover:bg-hover"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleCompare(item.id)}
                            aria-pressed={active}
                            className="num"
                          >
                            {item.label}
                            {isLegacySnapshot(item) && (
                              <span
                                className="ml-1 rounded bg-muted px-1 text-[10px] font-normal text-muted-foreground"
                                title={t("用旧的计算方法保存，和现在的结果不能直接比较，建议重新保存")}
                              >
                                {t("旧算法")}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void shareSnapshot(item)}
                            disabled={shareBusyId === item.id}
                            aria-label={t("分享")}
                            title={t("分享")}
                            className="text-muted-foreground transition-colors hover:text-accent disabled:opacity-50"
                          >
                            ↗
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteSnapshot(item.id)}
                            aria-label={t("删除")}
                            title={t("删除")}
                            className="text-muted-foreground transition-colors hover:text-negative-text"
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                    <span className="ml-auto text-[11px] text-muted-foreground/70">
                      {t("最多同时对比 3 组")}
                    </span>
                  </div>
                )}

                {shareUrl && (
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-accent-soft/40 px-4 py-2">
                    <span className="shrink-0 text-[11.5px] text-muted-foreground">
                      {t("分享链接")}
                    </span>
                    <input
                      readOnly
                      value={shareUrl}
                      onFocus={(event) => event.currentTarget.select()}
                      aria-label={t("分享链接")}
                      className="h-6 min-w-0 flex-1 rounded border border-border bg-card px-1.5 text-[12px] text-foreground outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void copyShareUrl()}
                      className="h-6 shrink-0 rounded-md bg-foreground px-1.5 text-[11.5px] font-medium text-background"
                    >
                      {shareCopied ? t("已复制") : t("复制链接")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShareUrl("")}
                      aria-label={t("收起")}
                      className="grid h-6 w-6 shrink-0 place-items-center rounded text-[13px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                    >
                      ×
                    </button>
                    <span className="w-full text-[11px] text-muted-foreground/70">
                      {t("快照内容已冻结，不会随后续分析变化")} · 30 {t("天")}
                    </span>
                  </div>
                )}

                <EquityChart
                  equity={result.equity}
                  benchmark={result.benchmark}
                  price={result.price}
                  trades={chartTrades}
                  currency={currency}
                  overlays={compareOverlays}
                  labels={{
                    strategy: t("策略净值"),
                    benchmark: t("买入持有"),
                    price: t("股价"),
                    empty: t("暂无数据"),
                    buy: t("买入"),
                    sell: t("卖出"),
                    initial: t("初始资金"),
                  }}
                />
              </section>

              <section className="overflow-hidden tech-card">
                <div className="flex flex-wrap items-center justify-between gap-2 tech-card-head px-4 py-2.5">
                  <h2 className="text-[15px] font-bold">{t("回撤水下图")}</h2>
                  <span className="num text-[11.5px] text-muted-foreground">
                    {t("最长回撤")}{" "}
                    {result.stats.maxDrawdownDays === null
                      ? "--"
                      : `${formatNumber(result.stats.maxDrawdownDays, 0)} ${t("天")}`}
                  </span>
                </div>
                <DrawdownChart
                  drawdown={result.drawdown}
                  label={t("回撤")}
                  empty={t("暂无数据")}
                />
                <details className="border-t border-border/60 px-4 py-2 text-[11.5px] leading-[18px] text-muted-foreground">
                  <summary className="cursor-pointer hover:text-foreground">
                    {t("怎么看这张图？")}
                  </summary>
                  <p>{t("回撤 = 净值距历史高点的回落幅度，0% 线即历史新高")}</p>
                  <p>{t("水下越深、停留越久，说明策略的回撤风险越大")}</p>
                  <p>
                    {t(
                      "最长回撤 = 从历史高点回落到重新创新高经历的自然日；未收复则算到今天。深度看风险承受，时长看资金占用",
                    )}
                  </p>
                </details>
              </section>

              <section className="overflow-hidden tech-card">
                <div className="flex flex-wrap items-center justify-between gap-2 tech-card-head px-4 py-2.5">
                  <h2 className="text-[15px] font-bold">
                    {t("交易明细")}
                    <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11.5px] font-normal text-muted-foreground">
                      {result.stats.tradeCount}
                    </span>
                  </h2>
                  <span className="text-[11.5px] text-muted-foreground">
                    {fillNote}
                  </span>
                </div>
                {result.stats.tradeCount === 0 ? (
                  <p className="px-4 py-4 text-[13px] text-muted-foreground">
                    {t("该参数区间内没有触发交易")}
                  </p>
                ) : (
                  <div className="max-h-[380px] overflow-auto scroll-thin">
                    <table className="w-full min-w-[680px] text-[13px]">
                      <thead className="sticky top-0 z-10 bg-card/95 backdrop-blur">
                        <tr className="text-[11.5px] text-muted-foreground">
                          <th className="px-3 py-1.5 text-left font-medium">{t("买入")}</th>
                          <th className="px-3 py-1.5 text-left font-medium">{t("卖出")}</th>
                          <th className="px-3 py-1.5 text-right font-medium">{t("股数")}</th>
                          <th className="px-3 py-1.5 text-right font-medium">{t("盈亏")}</th>
                          <th className="px-3 py-1.5 text-right font-medium">{t("收益率")}</th>
                          <th className="px-3 py-1.5 text-right font-medium">{t("持有天数")}</th>
                          <th className="px-3 py-1.5 text-left font-medium">{t("进场原因")}</th>
                          <th className="px-3 py-1.5 text-left font-medium">{t("出场原因")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.trades.map((trade) => (
                          <tr
                            key={`${trade.entryDate}-${trade.exitDate}`}
                            className="border-t border-border/60 transition-colors hover:bg-muted/40"
                          >
                            <td className="num px-3 py-1.5">
                              {formatDay(trade.entryDate)} · {formatPrice(trade.entryPrice, currency)}
                            </td>
                            <td className="num px-3 py-1.5">
                              {formatDay(trade.exitDate)} · {formatPrice(trade.exitPrice, currency)}
                            </td>
                            <td className="num px-3 py-1.5 text-right text-muted-foreground">
                              {formatNumber(trade.shares, 2)}
                              {params.risk.targetVolatility > 0 && (
                                <span className="ml-1 text-[11px]" title={t("买入时用了多少比例的资金")}>
                                  {Math.round(trade.weight)}%
                                </span>
                              )}
                            </td>
                            <td
                              className={`num px-3 py-1.5 text-right ${
                                trade.pnl >= 0 ? "text-positive-text" : "text-negative-text"
                              }`}
                            >
                              {formatPrice(trade.pnl, currency)}
                            </td>
                            <td
                              className={`num px-3 py-1.5 text-right ${
                                trade.pnlPercent >= 0 ? "text-positive-text" : "text-negative-text"
                              }`}
                            >
                              {formatPercent(trade.pnlPercent)}
                            </td>
                            <td className="num px-3 py-1.5 text-right text-muted-foreground">
                              {trade.days}
                            </td>
                            <td className="px-3 py-1.5">
                              <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11.5px] text-accent">
                                {trade.entryKeys
                                  .slice(0, 2)
                                  .map((key) => t(strategyEntryText(key)))
                                  .join(" / ")}
                                {trade.entryKeys.length > 2
                                  ? ` +${trade.entryKeys.length - 2}`
                                  : ""}
                              </span>
                            </td>
                            <td className="px-3 py-1.5">
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[11.5px] text-muted-foreground">
                                {trade.stop && t(stopText(trade.stop))}
                                {trade.exitKeys
                                  .slice(0, 2)
                                  .map((key) => t(strategyExitText(key)))
                                  .join(" / ")}
                                {trade.exitKeys.length > 2
                                  ? ` +${trade.exitKeys.length - 2}`
                                  : ""}
                              </span>
                            </td>
                          </tr>
                        ))}
                        {result.openPosition && (
                          <tr className="border-t border-border/60 bg-accent-soft/40">
                            <td className="num px-3 py-1.5">
                              {formatDay(result.openPosition.entryDate)} ·{" "}
                              {formatPrice(result.openPosition.entryPrice, currency)}
                            </td>
                            <td className="num px-3 py-1.5 text-muted-foreground">
                              {t("现价")} {formatPrice(result.openPosition.lastPrice, currency)}
                            </td>
                            <td className="num px-3 py-1.5 text-right text-muted-foreground">
                              {formatNumber(result.openPosition.shares, 2)}
                              {params.risk.targetVolatility > 0 && (
                                <span className="ml-1 text-[11px]" title={t("买入时用了多少比例的资金")}>
                                  {Math.round(result.openPosition.weight)}%
                                </span>
                              )}
                            </td>
                            <td
                              className={`num px-3 py-1.5 text-right ${
                                result.openPosition.pnl >= 0 ? "text-positive-text" : "text-negative-text"
                              }`}
                            >
                              {formatPrice(result.openPosition.pnl, currency)}
                            </td>
                            <td
                              className={`num px-3 py-1.5 text-right ${
                                result.openPosition.pnl >= 0 ? "text-positive-text" : "text-negative-text"
                              }`}
                            >
                              {formatPercent(result.openPosition.pnlPercent)}
                            </td>
                            <td className="num px-3 py-1.5 text-right text-muted-foreground">
                              {result.openPosition.days}
                            </td>
                            <td className="px-3 py-1.5">
                              <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11.5px] text-accent">
                                {result.openPosition.entryKeys
                                  .slice(0, 2)
                                  .map((key) => t(strategyEntryText(key)))
                                  .join(" / ")}
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-[11.5px] text-muted-foreground">
                              {t("持有中")}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <StrategyCorrelationMatrix
                data={strategyCorr}
                symbol={symbol}
                frameLabel={frameLabel}
              />
            </>
          )}
        </section>
      </div>
    </PageShell>
  );
}

function formatDay(timestamp: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(
    new Date(timestamp * 1000),
  );
}
