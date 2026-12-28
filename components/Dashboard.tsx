"use client";

import { useI18n } from "@/lib/i18n";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SearchBox from "@/components/SearchBox";
import Sparkline from "@/components/Sparkline";
import PriceChart from "@/components/PriceChart";
import InsightPanel from "@/components/InsightPanel";
import ThemeToggle from "@/components/ThemeToggle";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import IndicatorControls from "@/components/IndicatorControls";
import IntervalSelect from "@/components/IntervalSelect";
import IndexOverview from "@/components/IndexOverview";
import PriceAlerts from "@/components/PriceAlerts";
import AlertToasts, { type AlertToastItem } from "@/components/AlertToasts";
import FundamentalsCard from "@/components/FundamentalsCard";
import SessionBadge from "@/components/SessionBadge";
import GroupPicker from "@/components/GroupPicker";
import CrossAssetPanel from "@/components/CrossAssetPanel";
import SectorHeatmap from "@/components/SectorHeatmap";
import FearGreedCard from "@/components/FearGreedCard";
import TechnicalSummaryCard from "@/components/TechnicalSummaryCard";
import GroupSummary from "@/components/GroupSummary";
import { chartToCsv } from "@/lib/csv";
import { isExtendedSession } from "@/lib/session";
import { buildTechnicalSummary } from "@/lib/technical";
import { scrollToSectionWithRetry } from "@/lib/scroll";
import { matchLocalSuggestions, mergeSuggestions } from "@/lib/local-suggest";
import { CROSS_ASSET_DEFINITIONS } from "@/lib/market-panels";
import {
  MAX_WATCHLISTS,
  MAX_WATCHLIST_NAME,
  cloudToLocalState,
  localStateToPayload,
  normalizeGroupIds,
  parseWatchlistSummaries,
  pickActiveListId,
  sanitizeWatchlistName,
  type CloudWatchlistPayload,
  type CloudWatchlistSummary,
} from "@/lib/watchlist-cloud";
import { shareLinkStatus, buildReportShareSnapshot, type ShareLinkMeta } from "@/lib/share";
import { readActiveWorkspace, withWorkspace, writeActiveWorkspace } from "@/lib/active-workspace";
import {
  chartSection,
  parseSettingsCache,
  pickNewerSection,
  sanitizeSettingsData,
  serializeSettingsCache,
  type ChartSettings,
  type CloudSettingsPayload,
  type SettingsData,
} from "@/lib/user-settings";
import {
  cloudToLocalAlerts,
  isUuid,
  localAlertsToPayload,
  mergeAlerts,
  normalizeAlertIds,
  parseAlertsCache,
  sameAlertPayload,
  serializeAlertsCache,
} from "@/lib/alerts-cloud";
import {
  ALERTS_KEY,
  MAX_ALERTS,
  createAlert,
  describeAlert,
  evaluateAlerts,
  sanitizeAlerts,
  type AlertDirection,
  type PriceAlert,
} from "@/lib/alerts";
import {
  addToWatchlist,
  createGroup,
  dropIndexAt,
  groupSections,
  isWatchlistSort,
  moveItem,
  nextWatchlistSort,
  sanitizeAssignment,
  sanitizeGroups,
  sortWatchlist,
  sortWatchlistLabel,
  UNGROUPED_ID,
  MAX_GROUP_NAME,
  MAX_GROUPS,
  type WatchlistGroup,
  type WatchlistSort,
} from "@/lib/watchlist";
import {
  DEFAULT_WATCHLIST,
  MAX_WATCHLIST,
  QUOTE_CHUNK_SIZE,
  RANGE_CONFIG,
  RANGE_KEYS,
  isIntervalAllowed,
  isIntervalKey,
  isIntradayInterval,
  isRangeKey,
  resolveInterval,
  type ChartMode,
  type ChartResponse,
  type Fundamentals,
  type IntervalKey,
  type InsightResponse,
  type Quote,
  type RangeKey,
  type SearchResult,
} from "@/lib/types";
import {
  buildIndicatorRenderData,
  requiredIndicatorPoints,
  sanitizeIndicatorConfigs,
  type IndicatorConfig,
} from "@/lib/indicators";
import {
  formatCompact,
  formatPercent,
  formatPrice,
  formatTimeInZone,
} from "@/lib/format";
import { alertsCacheKey, cacheAlerts, cacheChartSettings, scopedStorageKey, settingsCacheKey, watchlistActiveKey, writeScopedRaw } from "@/lib/dashboard-storage";

const WATCHLIST_KEY = "data-insider:watchlist:v1";
const RANGE_KEY = "data-insider:range:v1";
const AUTO_KEY = "data-insider:auto:v1";
const INDICATORS_KEY = "data-insider:indicators:v1";
const INTERVALS_KEY = "data-insider:intervals:v1";
const CHART_MODE_KEY = "data-insider:chart-mode:v1";
const WATCHLIST_SORT_KEY = "data-insider:watchlist-sort:v1";
const WATCHLIST_LAYOUT_KEY = "data-insider:watchlist-layout:v1";
const GROUPS_KEY = "data-insider:watchlist-groups:v1";
const GROUP_MAP_KEY = "data-insider:watchlist-group-map:v1";
const GROUP_COLLAPSED_KEY = "data-insider:watchlist-groups-collapsed:v1";
const WATCHLIST_IMPORTED_PREFIX = "data-insider:watchlist-imported:";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
const POLL_MS = 30_000;
const INTRADAY_POLL_MS = 60_000;

const CHART_MODES: { key: ChartMode; label: string; title: string }[] = [
  { key: "line", label: "折线", title: "折线图" },
  { key: "candle", label: "K线", title: "蜡烛图（K 线）" },
];

const SOURCE_LABEL: Record<Quote["source"], string> = {
  yahoo: "Yahoo Finance",
  nasdaq: "Nasdaq",
  perplexity: "Perplexity 估算",
  llm: "AI 估算",
  sina: "Sina",
};

type InsightData = (InsightResponse & { cached?: boolean }) | null;

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const data = (await response.json()) as { error?: string };
    return data.error || fallback;
  } catch {
    return fallback;
  }
}

export default function Dashboard() {
  const { t } = useI18n();
  const [hydrated, setHydrated] = useState(false);
  const [watchlist, setWatchlist] = useState<string[]>([...DEFAULT_WATCHLIST]);
  const [selected, setSelected] = useState<string>(() => {
    if (typeof window === "undefined") return DEFAULT_WATCHLIST[0];
    const fromUrl = new URLSearchParams(window.location.search).get("symbol");
    return fromUrl && /^[A-Za-z0-9.^=-]{1,12}$/.test(fromUrl)
      ? fromUrl.toUpperCase()
      : DEFAULT_WATCHLIST[0];
  });
  const [range, setRange] = useState<RangeKey>("1M");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [indicators, setIndicators] = useState<IndicatorConfig[]>([]);
  const [intervalByRange, setIntervalByRange] = useState<
    Partial<Record<RangeKey, IntervalKey>>
  >({});

  const interval = resolveInterval(range, intervalByRange[range]);

  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [indices, setIndices] = useState<Record<string, Quote>>({});
  const [sectorQuotes, setSectorQuotes] = useState<Record<string, Quote>>({});
  const [crossQuotes, setCrossQuotes] = useState<Record<string, Quote>>({});
  const [marketsLoading, setMarketsLoading] = useState(true);
  const [marketsError, setMarketsError] = useState<string | null>(null);
  const [indicesLoading, setIndicesLoading] = useState(true);
  const [indicesError, setIndicesError] = useState<string | null>(null);
  const [indicesUpdatedAt, setIndicesUpdatedAt] = useState<string | null>(null);
  const [quotesLoading, setQuotesLoading] = useState(true);
  const [quotesError, setQuotesError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  const [chartMode, setChartMode] = useState<ChartMode>("line");
  const [sortMode, setSortMode] = useState<WatchlistSort>("manual");
  const [groups, setGroups] = useState<WatchlistGroup[]>([]);
  /** 标的 → 分组 id；没有记录即「未分组」 */
  const [groupMap, setGroupMap] = useState<Record<string, string>>({});
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [groupPicker, setGroupPicker] = useState<string | null>(null);
  /** 分组弹层的锚点（视口坐标），避免被横向滚动容器裁切 */
  const [groupAnchor, setGroupAnchor] = useState<{ left: number; right: number; top: number; bottom: number } | null>(null);
  /** 分组「⋯」菜单的锚点 */
  const [menuAnchor, setMenuAnchor] = useState<{ left: number; right: number; top: number; bottom: number } | null>(null);
  const [groupMenu, setGroupMenu] = useState<string | null>(null);
  /** 专注模式：图表铺满视口 */
  const [focusMode, setFocusMode] = useState(false);
  /** 手机端自选股：横向滑动 / 竖向列表 */
  const [watchlistStacked, setWatchlistStacked] = useState(false);
  /** guest = 浏览器本地；cloud = 当前登录用户的 Supabase watchlist */
  const [storageMode, setStorageMode] = useState<"guest" | "cloud">("guest");
  const [cloudUserId, setCloudUserId] = useState<string | null>(null);
  /**
   * 自增后重新跑一次云同步。
   *
   * 用于「本地记住的列表 id 已经不可见」这种自愈：例如你曾被邀请进团队工作区、后来被移出，
   * 浏览器里缓存的 active list 指向别人工作区的列表 —— GET 404 / PUT 报 `watchlist_not_found`，
   * 面板就一直显示「同步失败」。检测到 404 时清掉指针、回到默认列表。
   */
  const [cloudReloadToken, setCloudReloadToken] = useState(0);
  const [cloudListId, setCloudListId] = useState<string | null>(null);
  const [cloudWorkspaces, setCloudWorkspaces] = useState<
    { id: string; name: string; role: string; personal: boolean }[]
  >([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState("");
  /** viewer 只能看：隐藏列表增删改与加标的入口（服务端 RLS 也会拒绝）。 */
  const workspaceReadOnly =
    cloudWorkspaces.find((workspace) => workspace.id === activeWorkspaceId)?.role === "viewer";
  const [cloudError, setCloudError] = useState<string | null>(null);
  const cloudRef = useRef<{ listId: string | null; version: number; skipNext: boolean }>({
    listId: null,
    version: 0,
    skipNext: false,
  });
  const cloudStateRef = useRef({ watchlist, groups, groupMap });
  const cloudDirtyRef = useRef(false);
  const cloudSavingRef = useRef(false);
  const cloudTimerRef = useRef<number | null>(null);

  /** 多自选列表（Phase 1c）：元数据；当前列表内容仍在 watchlist / groups / groupMap */
  const [cloudLists, setCloudLists] = useState<CloudWatchlistSummary[]>([]);
  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [renamingListId, setRenamingListId] = useState<string | null>(null);
  const [renameListName, setRenameListName] = useState("");
  const [listBusy, setListBusy] = useState(false);
  const activeListRef = useRef<string | null>(null);

  /* ------------------------------- 分享链接 ------------------------------- */
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareId, setShareId] = useState("");
  const [shareLinks, setShareLinks] = useState<ShareLinkMeta[]>([]);
  const [shareLinksLoading, setShareLinksLoading] = useState(false);
  const [shareLinksError, setShareLinksError] = useState<string | null>(null);
  const [shareBusyId, setShareBusyId] = useState<string | null>(null);

  /** 把某个列表的云端内容切换到当前工作区（切换 / 新建 / 删除后都走这里） */
  const applyListDetail = useCallback((detail: CloudWatchlistPayload) => {
    const local = cloudToLocalState(detail);
    cloudRef.current = {
      listId: detail.watchlist.id,
      version: detail.watchlist.version,
      skipNext: true,
    };
    activeListRef.current = detail.watchlist.id;
    setCloudListId(detail.watchlist.id);
    setWatchlist(local.watchlist);
    setGroups(local.groups);
    setGroupMap(local.groupMap);
    setCloudLists((prev) =>
      prev.map((list) =>
        list.id === detail.watchlist.id
          ? {
              ...list,
              version: detail.watchlist.version,
              itemCount: detail.watchlist.items.length,
              groupCount: detail.watchlist.groups.length,
            }
          : list,
      ),
    );
    setSelected((prev) =>
      local.watchlist.includes(prev) ? prev : local.watchlist[0] ?? prev,
    );
  }, []);
  /** 云端图表设置（Phase 1c）：version 做乐观锁，ready 表示已完成初次合并 */
  const settingsRef = useRef({ version: 0, ready: false, skipNext: false });
  const settingsSavingRef = useRef(false);
  const settingsDirtyRef = useRef(false);
  const settingsTimerRef = useRef<number | null>(null);
  const chartSettingsRef = useRef<ChartSettings>({
    range: "1M",
    mode: "line",
    intervals: {},
    indicators: [],
  });
  /** 云端价格提醒（Phase 1c）：ready 表示已完成首次合并 */
  const alertsSyncRef = useRef<{
    ready: boolean;
    saving: boolean;
    skipNext: boolean;
    timer: number | null;
  }>({ ready: false, saving: false, skipNext: false, timer: null });
  const alertsDirtyRef = useRef(false);
  const alertsSnapshotRef = useRef<PriceAlert[]>([]);
  const groupMenuRef = useRef<HTMLDivElement>(null);
  const newGroupRef = useRef<HTMLDivElement>(null);
  const addBoxRef = useRef<HTMLDivElement>(null);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  /** 行内快速添加（代码 + 目标分组） */
  const [addBoxOpen, setAddBoxOpen] = useState(false);
  const [addSymbolInput, setAddSymbolInput] = useState("");
  const [addSymbolGroup, setAddSymbolGroup] = useState<string | null>(null);
  const [addSymbolError, setAddSymbolError] = useState<string | null>(null);
  /** 行内添加框的搜索建议（与顶部搜索走同一个 /api/search） */
  const [addResults, setAddResults] = useState<SearchResult[]>([]);
  const [addSearchLoading, setAddSearchLoading] = useState(false);
  const [addActiveIndex, setAddActiveIndex] = useState(-1);
  const [addSearchError, setAddSearchError] = useState<string | null>(null);
  const addSearchAbortRef = useRef<AbortController | null>(null);
  const [drag, setDrag] = useState<{
    symbol: string;
    from: number;
    to: number;
    order: string[];
    targetSymbol?: string | null;
    headerGroupId?: string | null;
  } | null>(null);
  const dragRef = useRef<{
    symbol: string;
    from: number;
    to: number;
    order: string[];
    targetSymbol?: string | null;
    headerGroupId?: string | null;
    startX: number;
    startY: number;
    pointerId: number;
    active: boolean;
  } | null>(null);
  const watchlistListRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef(false);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [toasts, setToasts] = useState<AlertToastItem[]>([]);
  const [notificationState, setNotificationState] = useState<
    NotificationPermission | "unsupported"
  >("unsupported");

  const [fundamentals, setFundamentals] = useState<Fundamentals | null>(null);
  const [fundamentalsLoading, setFundamentalsLoading] = useState(false);
  const [fundamentalsError, setFundamentalsError] = useState<string | null>(null);

  const [chart, setChart] = useState<ChartResponse | null>(null);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartError, setChartError] = useState<string | null>(null);

  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiModel, setAiModel] = useState<string | null>(null);
  const [insight, setInsight] = useState<InsightData>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);

  const quoteRequestRef = useRef(0);
  const indicesRequestRef = useRef(0);
  const marketsRequestRef = useRef(0);
  const chartRequestRef = useRef(0);
  /** 图表的缩放能力（工具栏按钮用） */
  const chartZoomRef = useRef<{
    zoomIn: () => void;
    zoomOut: () => void;
    reset: () => void;
    canZoom: boolean;
  } | null>(null);
  /** 每条提醒上一次观察到的满足状态（识别价格穿越，避免误报） */
  const alertSeenRef = useRef<Record<string, boolean>>({});

  /* ------------------------------ 本地持久化 ------------------------------ */

  useEffect(() => {
    try {
      const rawList = window.localStorage.getItem(WATCHLIST_KEY);
      if (rawList) {
        const parsed: unknown = JSON.parse(rawList);
        if (Array.isArray(parsed)) {
          const cleaned = parsed
            .filter(
              (item): item is string =>
                typeof item === "string" && /^[A-Z0-9.^=-]{1,12}$/.test(item),
            )
            .slice(0, MAX_WATCHLIST);
          if (cleaned.length > 0) {
            setWatchlist(cleaned);
            setSelected(cleaned[0]);
          }
        }
      }
      const savedRange = window.localStorage.getItem(RANGE_KEY);
      if (isRangeKey(savedRange)) setRange(savedRange.toUpperCase() as RangeKey);
      const savedAuto = window.localStorage.getItem(AUTO_KEY);
      if (savedAuto !== null) setAutoRefresh(savedAuto === "1");
      const savedIndicators = window.localStorage.getItem(INDICATORS_KEY);
      if (savedIndicators) setIndicators(sanitizeIndicatorConfigs(JSON.parse(savedIndicators)));
      const savedIntervals = window.localStorage.getItem(INTERVALS_KEY);
      if (savedIntervals) {
        const parsed = JSON.parse(savedIntervals) as Record<string, unknown>;
        const next: Partial<Record<RangeKey, IntervalKey>> = {};
        for (const key of RANGE_KEYS) {
          const candidate = parsed?.[key];
          if (
            typeof candidate === "string" &&
            isIntervalKey(candidate) &&
            isIntervalAllowed(key, candidate)
          ) {
            next[key] = candidate;
          }
        }
        setIntervalByRange(next);
      }
      const savedMode = window.localStorage.getItem(CHART_MODE_KEY);
      if (savedMode === "line" || savedMode === "candle") setChartMode(savedMode);
      const savedSort = window.localStorage.getItem(WATCHLIST_SORT_KEY);
      if (isWatchlistSort(savedSort)) setSortMode(savedSort);
      const savedLayout = window.localStorage.getItem(WATCHLIST_LAYOUT_KEY);
      if (savedLayout === "stack" || savedLayout === "scroll") setWatchlistStacked(savedLayout === "stack");
      const savedGroups = window.localStorage.getItem(GROUPS_KEY);
      const restoredGroups = savedGroups ? sanitizeGroups(JSON.parse(savedGroups)) : [];
      if (restoredGroups.length > 0) setGroups(restoredGroups);
      const savedGroupMap = window.localStorage.getItem(GROUP_MAP_KEY);
      if (savedGroupMap) {
        setGroupMap(sanitizeAssignment(JSON.parse(savedGroupMap), restoredGroups));
      }
      const savedCollapsed = window.localStorage.getItem(GROUP_COLLAPSED_KEY);
      if (savedCollapsed) {
        const parsed = JSON.parse(savedCollapsed) as Record<string, unknown>;
        const next: Record<string, boolean> = {};
        for (const [key, value] of Object.entries(parsed ?? {})) {
          if (value === true) next[key] = true;
        }
        setCollapsedGroups(next);
      }
      const savedAlerts = window.localStorage.getItem(ALERTS_KEY);
      if (savedAlerts) {
        const parsed = sanitizeAlerts(JSON.parse(savedAlerts));
        // 历史污染清理：共享 key 里可能混进其它账号同步下来的提醒（带服务端 uuid）。
        // 这些属于某个账号，不该出现在"游客 / 未登录"的列表里，直接丢掉。
        const anonymousOnly = parsed.filter((item) => !isUuid(item.id));
        if (anonymousOnly.length !== parsed.length) {
          window.localStorage.setItem(ALERTS_KEY, JSON.stringify(anonymousOnly));
        }
        setAlerts(anonymousOnly);
      }
      if (typeof Notification !== "undefined") {
        setNotificationState(Notification.permission);
      }
    } catch {
      // localStorage 不可用（隐私模式等），忽略即可
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const scope = storageMode === "cloud" && cloudUserId ? cloudUserId : null;
      const key = (base: string) => scopedStorageKey(base, scope);
      // 已同步到云端的数据（自选股 / 分组 / 图表偏好 / 提醒）一律按用户隔离：
      // 同一个浏览器换账号时不会再互相覆盖，游客模式仍然写共享 key。
      window.localStorage.setItem(key(WATCHLIST_KEY), JSON.stringify(watchlist));
      writeScopedRaw(RANGE_KEY, range, scope);
      window.localStorage.setItem(AUTO_KEY, autoRefresh ? "1" : "0");
      writeScopedRaw(INDICATORS_KEY, JSON.stringify(indicators), scope);
      writeScopedRaw(INTERVALS_KEY, JSON.stringify(intervalByRange), scope);
      writeScopedRaw(CHART_MODE_KEY, chartMode, scope);
      window.localStorage.setItem(WATCHLIST_SORT_KEY, sortMode);
      window.localStorage.setItem(WATCHLIST_LAYOUT_KEY, watchlistStacked ? "stack" : "scroll");
      window.localStorage.setItem(key(GROUPS_KEY), JSON.stringify(groups));
      window.localStorage.setItem(key(GROUP_MAP_KEY), JSON.stringify(groupMap));
      window.localStorage.setItem(GROUP_COLLAPSED_KEY, JSON.stringify(collapsedGroups));
      // 提醒：云端模式下由 cacheAlerts() 写 per-user 缓存；共享 key 只在游客模式写，
      // 否则会把某个账号的提醒（带服务端 uuid）泄漏给下一个登录的账号。
      if (!scope) window.localStorage.setItem(ALERTS_KEY, JSON.stringify(alerts));
    } catch {
      // 忽略写入失败
    }
  }, [
    watchlist,
    range,
    autoRefresh,
    indicators,
    intervalByRange,
    chartMode,
    sortMode,
    watchlistStacked,
    groups,
    groupMap,
    collapsedGroups,
    alerts,
    hydrated,
    storageMode,
    cloudUserId,
  ]);

  /* ------------------------------ 云端自选股同步 ---------------------------- */

  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;

    /** 读取某个列表的完整内容；失败返回 null 并写入 cloudError */
    async function fetchListDetail(
      listId: string,
      owner: { userId: string; workspace: string } = { userId: "", workspace: "" },
    ): Promise<CloudWatchlistPayload | null> {
      const response = await fetch(
        `/api/me/watchlist?listId=${encodeURIComponent(listId)}`,
        { cache: "no-store" },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        watchlist?: CloudWatchlistPayload | null;
        error?: string;
      };
      if (!response.ok || !payload.watchlist) {
        if (response.status === 404) {
          // 指向的列表已不可见（被移出团队 / 列表被删）：清掉本地指针，交给调用方回落到默认列表
          if (owner.userId) {
            window.localStorage.removeItem(watchlistActiveKey(owner.userId, owner.workspace));
          }
          if (!cancelled) setCloudError(null);
          return null;
        }
        if (!cancelled) setCloudError(payload.error || t("自选股同步失败"));
        return null;
      }
      return payload.watchlist;
    }

    async function loadCloudWatchlist() {
      try {
        const sessionRes = await fetch("/api/auth/session", { cache: "no-store" });
        const session = (await sessionRes.json().catch(() => ({}))) as {
          authEnabled?: boolean;
          user?: { id: string } | null;
        };
        if (cancelled) return;
        if (!session.authEnabled || !session.user) return;

        const userId = session.user.id;

        // 工作区（Phase 3）：选中团队工作区时，自选股读写都走 ?workspaceId=。
        const activeWorkspace = readActiveWorkspace();
        setActiveWorkspaceId(activeWorkspace);
        void fetch("/api/me/workspaces", { cache: "no-store" })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (cancelled || !data) return;
            const raw = (data as { workspaces?: unknown }).workspaces;
            const list = Array.isArray(raw)
              ? raw
                  .map((item) => {
                    const row = (item ?? {}) as Record<string, unknown>;
                    return {
                      id: typeof row.id === "string" ? row.id : "",
                      name: typeof row.name === "string" ? row.name : "",
                      role: typeof row.role === "string" ? row.role : "member",
                      personal: row.personal === true,
                    };
                  })
                  .filter((item) => item.id !== "")
              : [];
            setCloudWorkspaces(list);
            // 已被移出团队时清掉本地选择，回到个人工作区。
            if (activeWorkspace && !list.some((item) => item.id === activeWorkspace)) {
              writeActiveWorkspace("");
            }
          })
          .catch(() => undefined);

        // 多列表（Phase 1c）：先取元数据；迁移未应用或元数据为空时退回单列表路径。
        const listsRes = await fetch(withWorkspace("/api/me/watchlists", activeWorkspace), {
          cache: "no-store",
        });
        const listsPayload = (await listsRes.json().catch(() => ({}))) as { lists?: unknown };
        if (cancelled) return;

        let summaries = listsRes.ok ? parseWatchlistSummaries(listsPayload.lists) : [];
        if (summaries.length > 0) {
          const storedActive = window.localStorage.getItem(
            watchlistActiveKey(userId, activeWorkspace),
          );
          const activeId = pickActiveListId(summaries, storedActive);
          if (!activeId) return;

          let activeDetail = await fetchListDetail(activeId, { userId, workspace: activeWorkspace });
          if (!activeDetail && !cancelled) {
            // 记住的列表已经不可见（典型：曾被移出团队工作区）→ 回落到默认列表
            const fallback = summaries.find((list) => list.isDefault) ?? summaries[0];
            if (fallback && fallback.id !== activeId) {
              activeDetail = await fetchListDetail(fallback.id, { userId, workspace: activeWorkspace });
              if (activeDetail) {
                window.localStorage.setItem(
                  watchlistActiveKey(userId, activeWorkspace),
                  activeDetail.watchlist.id,
                );
                setCloudError(null);
              }
            }
          }
          if (cancelled || !activeDetail) return;

          // 首次登录：默认列表还是空的，就把浏览器里的列表导入一次。
          const defaultSummary = summaries.find((list) => list.isDefault) ?? summaries[0];
          const importedKey = `${WATCHLIST_IMPORTED_PREFIX}${userId}`;
          if (
            !activeWorkspace &&
            defaultSummary &&
            defaultSummary.itemCount === 0 &&
            defaultSummary.groupCount === 0 &&
            (watchlist.length > 0 || groups.length > 0) &&
            !window.localStorage.getItem(importedKey)
          ) {
            const target =
              activeDetail.watchlist.id === defaultSummary.id
                ? activeDetail
                : await fetchListDetail(defaultSummary.id, { userId, workspace: activeWorkspace });
            if (cancelled) return;

            if (
              target &&
              target.watchlist.items.length === 0 &&
              target.watchlist.groups.length === 0
            ) {
              const normalized = normalizeGroupIds(groups, groupMap);
              const putResponse = await fetch("/api/me/watchlist", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  listId: target.watchlist.id,
                  expectedVersion: target.watchlist.version,
                  ...localStateToPayload({
                    watchlist,
                    groups: normalized.groups,
                    groupMap: normalized.groupMap,
                  }),
                }),
              });
              const putPayload = (await putResponse.json().catch(() => ({}))) as {
                watchlist?: CloudWatchlistPayload | null;
                error?: string;
              };
              if (cancelled) return;
              if (putResponse.ok && putPayload.watchlist) {
                window.localStorage.setItem(importedKey, "1");
                if (putPayload.watchlist.watchlist.id === activeDetail.watchlist.id) {
                  activeDetail = putPayload.watchlist;
                }
                // 导入后刷新默认列表 tab 上的数量
                summaries = summaries.map((list) =>
                  list.id === target.watchlist.id
                    ? { ...list, itemCount: watchlist.length, groupCount: groups.length }
                    : list,
                );
              } else {
                setCloudError(putPayload.error || t("自选股同步失败"));
              }
            }
          }

          if (cancelled) return;
          setCloudLists(summaries);
          setCloudUserId(userId);
          setStorageMode("cloud");
          applyListDetail(activeDetail);
          window.localStorage.setItem(
            watchlistActiveKey(userId, activeWorkspace),
            activeDetail.watchlist.id,
          );
          setCloudError(null);
          return;
        }

        const response = await fetch(withWorkspace("/api/me/watchlist", activeWorkspace), {
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => ({}))) as {
          watchlist?: CloudWatchlistPayload | null;
          error?: string;
        };
        if (cancelled) return;

        if (!response.ok || !payload.watchlist) {
          setCloudError(payload.error || t("自选股同步失败"));
          return;
        }

        let remote = payload.watchlist;
        const importedKey = `${WATCHLIST_IMPORTED_PREFIX}${session.user.id}`;
        const hasRemote = remote.watchlist.items.length > 0 || remote.watchlist.groups.length > 0;
        const hasLocal = watchlist.length > 0 || groups.length > 0;

        // First login: copy the current browser list into the new personal workspace once.
        if (!activeWorkspace && !hasRemote && hasLocal && !window.localStorage.getItem(importedKey)) {
          const normalized = normalizeGroupIds(groups, groupMap);
          const putResponse = await fetch("/api/me/watchlist", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              listId: remote.watchlist.id,
              expectedVersion: remote.watchlist.version,
              ...localStateToPayload({
                watchlist,
                groups: normalized.groups,
                groupMap: normalized.groupMap,
              }),
            }),
          });
          const putPayload = (await putResponse.json().catch(() => ({}))) as {
            watchlist?: CloudWatchlistPayload | null;
            error?: string;
          };
          if (cancelled) return;
          if (!putResponse.ok || !putPayload.watchlist) {
            setCloudError(putPayload.error || t("自选股同步失败"));
            return;
          }
          remote = putPayload.watchlist;
          window.localStorage.setItem(importedKey, "1");
        }

        const local = cloudToLocalState(remote);
        activeListRef.current = remote.watchlist.id;
        cloudRef.current = {
          listId: remote.watchlist.id,
          version: remote.watchlist.version,
          skipNext: true,
        };
        setCloudListId(remote.watchlist.id);
        setCloudUserId(session.user.id);
        setStorageMode("cloud");
        setWatchlist(local.watchlist);
        setGroups(local.groups);
        setGroupMap(local.groupMap);
        setSelected((prev) =>
          local.watchlist.includes(prev) ? prev : local.watchlist[0] ?? prev,
        );
        setCloudError(null);
      } catch {
        if (!cancelled) setCloudError(t("自选股同步失败"));
      }
    }

    void loadCloudWatchlist();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, cloudReloadToken]);

  const flushCloudSave = useCallback(async () => {
    if (cloudSavingRef.current || !cloudRef.current.listId) return;
    cloudSavingRef.current = true;

    try {
      while (cloudDirtyRef.current) {
        cloudDirtyRef.current = false;
        const snapshot = cloudStateRef.current;
        const listId = cloudRef.current.listId;
        if (!listId) break;

        const response = await fetch("/api/me/watchlist", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            listId,
            expectedVersion: cloudRef.current.version,
            ...localStateToPayload(snapshot),
          }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          watchlist?: CloudWatchlistPayload | null;
          error?: string;
        };
        const saved = payload.watchlist;

        if (response.ok && saved) {
          cloudRef.current.version = saved.watchlist.version;
          // 同步刷新列表 tab 上的标的数 / 分组数 / 版本
          setCloudLists((prev) =>
            prev.map((list) =>
              list.id === listId
                ? {
                    ...list,
                    version: saved.watchlist.version,
                    itemCount: snapshot.watchlist.length,
                    groupCount: snapshot.groups.length,
                  }
                : list,
            ),
          );
          setCloudError(null);
          continue;
        }

        if (response.status === 409 && saved) {
          // 切换列表之后旧列表的响应才回来：不要覆盖当前列表
          if (listId !== activeListRef.current) break;
          applyListDetail(saved);
          setCloudError(t("自选股已在其他设备更新，已同步最新版本"));
          break;
        }

        if (response.status === 404) {
          // 当前列表已经不可见（被移出团队 / 列表被删）：清指针 + 重新同步，避免永远卡在「同步失败」
          window.localStorage.removeItem(watchlistActiveKey(cloudUserId ?? "", readActiveWorkspace()));
          cloudRef.current.listId = null;
          setCloudError(null);
          setCloudReloadToken((token) => token + 1);
          break;
        }

        setCloudError(payload.error || t("自选股同步失败"));
        break;
      }
    } catch {
      setCloudError(t("自选股同步失败"));
    } finally {
      cloudSavingRef.current = false;
    }
  }, [applyListDetail, cloudUserId, t]);

  /** 等当前列表的改动全部落库（切换 / 新建 / 删除前调用）；返回是否已排空 */
  const drainCloudSaves = useCallback(async (): Promise<boolean> => {
    if (cloudTimerRef.current) {
      window.clearTimeout(cloudTimerRef.current);
      cloudTimerRef.current = null;
    }
    for (let guard = 0; guard < 40; guard += 1) {
      if (cloudSavingRef.current) {
        await sleep(50);
        continue;
      }
      if (!cloudDirtyRef.current) return true;
      await flushCloudSave();
    }
    return !cloudDirtyRef.current && !cloudSavingRef.current;
  }, [flushCloudSave]);

  const loadListById = useCallback(
    async (listId: string): Promise<boolean> => {
      const response = await fetch(
        `/api/me/watchlist?listId=${encodeURIComponent(listId)}`,
        { cache: "no-store" },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        watchlist?: CloudWatchlistPayload | null;
        error?: string;
      };
      if (!response.ok || !payload.watchlist) {
        if (response.status === 404 && cloudUserId) {
          // 列表已不可见（被移出团队 / 已被删除）：清掉指针并重新同步，自动回到默认列表
          window.localStorage.removeItem(watchlistActiveKey(cloudUserId, readActiveWorkspace()));
          cloudRef.current.listId = null;
          cloudRef.current.skipNext = false;
          setCloudError(null);
          setCloudReloadToken((token) => token + 1);
          return false;
        }
        setCloudError(payload.error || t("自选股同步失败"));
        // 没有切换成功：别让下一次编辑被 skipNext 吞掉
        cloudRef.current.skipNext = false;
        return false;
      }
      applyListDetail(payload.watchlist);
      if (cloudUserId) {
        window.localStorage.setItem(
          watchlistActiveKey(cloudUserId, readActiveWorkspace()),
          listId,
        );
      }
      return true;
    },
    [applyListDetail, cloudUserId, t],
  );

  /** 切换列表：先把当前列表的改动落库，再拉新列表 */
  const switchList = useCallback(
    async (listId: string) => {
      if (listBusy || listId === activeListRef.current) return;
      setListBusy(true);
      try {
        if (!(await drainCloudSaves())) {
          setCloudError(t("自选股同步失败"));
          return;
        }
        if (await loadListById(listId)) setCloudError(null);
      } finally {
        setListBusy(false);
      }
    },
    [drainCloudSaves, listBusy, loadListById, t],
  );

  const createList = useCallback(async () => {
    const name = sanitizeWatchlistName(newListName);
    if (!name) {
      setCloudError(t("列表名称需为 1-20 个字符"));
      return;
    }
    setListBusy(true);
    try {
      if (!(await drainCloudSaves())) {
        setCloudError(t("自选股同步失败"));
        return;
      }
      const response = await fetch("/api/me/watchlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, workspaceId: readActiveWorkspace() || undefined }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        id?: string;
        lists?: unknown;
        error?: string;
      };
      if (!response.ok) {
        setCloudError(payload.error || t("自选股同步失败"));
        return;
      }

      const lists = parseWatchlistSummaries(payload.lists);
      setCloudLists(lists);
      setCreatingList(false);
      setNewListName("");

      const createdId =
        typeof payload.id === "string"
          ? payload.id
          : lists.find((list) => list.name === name)?.id;
      if (createdId) await loadListById(createdId);
      setCloudError(null);
    } catch {
      setCloudError(t("自选股同步失败"));
    } finally {
      setListBusy(false);
    }
  }, [drainCloudSaves, loadListById, newListName, t]);

  const renameList = useCallback(async () => {
    const listId = renamingListId;
    if (!listId) return;
    const name = sanitizeWatchlistName(renameListName);
    if (!name) {
      setCloudError(t("列表名称需为 1-20 个字符"));
      return;
    }
    setListBusy(true);
    try {
      const response = await fetch("/api/me/watchlists", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: listId, name, workspaceId: readActiveWorkspace() || undefined }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        lists?: unknown;
        error?: string;
      };
      if (!response.ok) {
        setCloudError(payload.error || t("自选股同步失败"));
        return;
      }
      setCloudLists(parseWatchlistSummaries(payload.lists));
      setRenamingListId(null);
      setRenameListName("");
      setCloudError(null);
    } catch {
      setCloudError(t("自选股同步失败"));
    } finally {
      setListBusy(false);
    }
  }, [renameListName, renamingListId, t]);

  const deleteList = useCallback(async () => {
    const listId = activeListRef.current;
    if (!listId) return;
    if (!window.confirm(t("确定删除这个自选列表？列表里的标的会一起删除。"))) return;

    setListBusy(true);
    try {
      // 正在删除的列表不用再回写，先清掉待保存的改动
      if (cloudTimerRef.current) {
        window.clearTimeout(cloudTimerRef.current);
        cloudTimerRef.current = null;
      }
      cloudDirtyRef.current = false;
      cloudRef.current.skipNext = true;

      const response = await fetch(
        withWorkspace(`/api/me/watchlists?id=${encodeURIComponent(listId)}`, readActiveWorkspace()),
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        lists?: unknown;
        error?: string;
      };
      if (!response.ok) {
        setCloudError(payload.error || t("自选股同步失败"));
        return;
      }

      const lists = parseWatchlistSummaries(payload.lists);
      setCloudLists(lists);
      const next = lists.find((list) => list.isDefault) ?? lists[0];
      if (next) await loadListById(next.id);
      setCloudError(null);
    } catch {
      setCloudError(t("自选股同步失败"));
    } finally {
      setListBusy(false);
    }
  }, [loadListById, t]);

  /* ------------------------------- 分享链接 ------------------------------- */

  const loadShareLinks = useCallback(async () => {
    setShareLinksLoading(true);
    setShareLinksError(null);
    try {
      const response = await fetch("/api/me/share-links", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as {
        links?: unknown;
        error?: string;
      };
      if (!response.ok) {
        setShareLinksError(payload.error || t("读取失败"));
        return;
      }
      setShareLinks(Array.isArray(payload.links) ? (payload.links as ShareLinkMeta[]) : []);
    } catch {
      setShareLinksError(t("读取失败"));
    } finally {
      setShareLinksLoading(false);
    }
  }, [t]);

  const createShareLink = useCallback(async () => {
    setShareOpen(true);
    setShareError(null);
    setShareCopied(false);

    if (shareUrl) return; // 已创建，直接展开
    setShareLoading(true);

    try {
      const response = await fetch("/api/me/share-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resourceType: "watchlist",
          resourceId: cloudListId ?? undefined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        link?: { id?: string; url?: string };
        error?: string;
      };
      if (!response.ok || !payload.link?.url) {
        setShareError(payload.error || t("创建分享链接失败"));
        return;
      }
      setShareId(payload.link.id ?? "");
      setShareUrl(payload.link.url);
      void loadShareLinks();
    } catch {
      setShareError(t("创建分享链接失败"));
    } finally {
      setShareLoading(false);
    }
  }, [cloudListId, loadShareLinks, shareUrl, t]);

  const copyShareUrl = useCallback(async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // 剪贴板不可用：输入框可手动复制
    }
  }, [shareUrl]);

  /**
   * 市场简报：指数 + 自选概览 + 波动最大的几只，冻结成只读分享页。
   * 用普通函数（不是 useCallback）：它读取稍后才定义的 `breadth`，只在点击时执行。
   */
  async function createReportShare() {
    setShareLoading(true);
    setShareError(null);
    try {
      const indexRows = Object.values(indices).map((item) => ({
        symbol: item.symbol,
        name: item.name,
        price: item.price,
        changePercent: item.changePercent,
      }));

      const movers = watchlist
        .map((symbol) => quotes[symbol])
        .filter((item): item is Quote => Boolean(item) && item.changePercent !== null)
        .sort((a, b) => Math.abs(b.changePercent ?? 0) - Math.abs(a.changePercent ?? 0))
        .slice(0, 8)
        .map((item) => ({
          symbol: item.symbol,
          price: item.price,
          changePercent: item.changePercent,
        }));

      const snapshot = buildReportShareSnapshot({
        indices: indexRows,
        movers,
        breadth: breadth
          ? {
              count: breadth.total,
              advancers: breadth.up,
              decliners: breadth.down,
              averageChangePercent: breadth.average,
            }
          : null,
      });
      if (!snapshot) {
        setShareError(t("暂无可分享的行情数据"));
        return;
      }

      const response = await fetch("/api/me/share-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resourceType: "report", snapshot }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        link?: { url?: string };
        error?: string;
      };
      if (!response.ok || !payload.link?.url) {
        setShareError(payload.error || t("创建分享链接失败"));
        return;
      }
      setShareUrl(payload.link.url);
    } catch {
      setShareError(t("创建分享链接失败"));
    } finally {
      setShareLoading(false);
    }
  }

  const revokeShareLink = useCallback(
    async (id: string) => {
      setShareBusyId(id);
      setShareLinksError(null);
      try {
        const response = await fetch(`/api/me/share-links?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          setShareLinksError(payload.error || t("撤销失败"));
          return;
        }
        if (id === shareId) {
          setShareUrl("");
          setShareId("");
        }
        await loadShareLinks();
      } catch {
        setShareLinksError(t("撤销失败"));
      } finally {
        setShareBusyId(null);
      }
    },
    [loadShareLinks, shareId, t],
  );

  const regenerateShareLink = useCallback(
    async (link: ShareLinkMeta) => {
      setShareBusyId(link.id);
      setShareLinksError(null);
      try {
        const response = await fetch("/api/me/share-links", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resourceType: link.resourceType,
            resourceId: link.resourceId,
          }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          link?: { id?: string; url?: string };
          error?: string;
        };
        if (!response.ok || !payload.link?.url) {
          setShareLinksError(payload.error || t("重新生成失败"));
          return;
        }
        // 新链接生成后撤销旧链接；撤销失败不阻塞新链接展示
        if (link.id !== payload.link.id) {
          await fetch(`/api/me/share-links?id=${encodeURIComponent(link.id)}`, {
            method: "DELETE",
          }).catch(() => undefined);
        }
        setShareId(payload.link.id ?? "");
        setShareUrl(payload.link.url);
        setShareCopied(false);
        await loadShareLinks();
      } catch {
        setShareLinksError(t("重新生成失败"));
      } finally {
        setShareBusyId(null);
      }
    },
    [loadShareLinks, t],
  );

  // 展开面板时拉取我创建的链接
  useEffect(() => {
    if (shareOpen && storageMode === "cloud") void loadShareLinks();
  }, [loadShareLinks, shareOpen, storageMode]);

  // 切换列表后旧链接不再对应当前内容，收起并清空
  useEffect(() => {
    setShareOpen(false);
    setShareUrl("");
    setShareId("");
    setShareError(null);
    setShareCopied(false);
  }, [cloudListId]);

  useEffect(() => {
    cloudStateRef.current = { watchlist, groups, groupMap };
    if (!hydrated || storageMode !== "cloud" || !cloudListId) return;
    if (cloudRef.current.skipNext) {
      cloudRef.current.skipNext = false;
      return;
    }

    cloudDirtyRef.current = true;
    if (cloudTimerRef.current) window.clearTimeout(cloudTimerRef.current);
    cloudTimerRef.current = window.setTimeout(() => {
      cloudTimerRef.current = null;
      void flushCloudSave();
    }, 800);

    return () => {
      if (cloudTimerRef.current) {
        window.clearTimeout(cloudTimerRef.current);
        cloudTimerRef.current = null;
      }
    };
  }, [watchlist, groups, groupMap, storageMode, cloudListId, hydrated, flushCloudSave]);

  /* ---------------------------- 云端图表设置同步 ---------------------------- */

  const applyChartSettings = useCallback((next: ChartSettings) => {
    setRange(next.range);
    setChartMode(next.mode);
    setIntervalByRange(next.intervals);
    setIndicators(next.indicators);
  }, []);

  const flushCloudSettings = useCallback(async () => {
    if (settingsSavingRef.current || !settingsRef.current.ready || !cloudUserId) return;
    settingsSavingRef.current = true;

    try {
      while (settingsDirtyRef.current) {
        settingsDirtyRef.current = false;
        const updatedAt = Date.now();
        const sections: SettingsData = {
          chart: chartSection(chartSettingsRef.current, updatedAt),
        };

        const response = await fetch("/api/me/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sections, expectedVersion: settingsRef.current.version }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          settings?: CloudSettingsPayload | null;
          error?: string;
        };

        if (response.ok && payload.settings) {
          settingsRef.current.version = payload.settings.version;
          cacheChartSettings(cloudUserId, sections);
          setCloudError(null);
          continue;
        }

        if (response.status === 409 && payload.settings) {
          const remote = sanitizeSettingsData(payload.settings.data);
          settingsRef.current.version = payload.settings.version;
          if (remote.chart) {
            applyChartSettings(remote.chart.value);
            cacheChartSettings(cloudUserId, { chart: remote.chart });
            settingsRef.current.skipNext = true;
          }
          setCloudError(t("设置已在其他设备更新，已同步最新版本"));
          break;
        }

        setCloudError(payload.error || t("设置同步失败"));
        break;
      }
    } catch {
      setCloudError(t("设置同步失败"));
    } finally {
      settingsSavingRef.current = false;
    }
  }, [applyChartSettings, cloudUserId, t]);

  // 登录后第一次合并：按 updatedAt 决定用云端还是本地，必要时把本地导入账号。
  useEffect(() => {
    if (!hydrated || storageMode !== "cloud" || !cloudUserId) return;
    if (settingsRef.current.ready) return;
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch("/api/me/settings", { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as {
          settings?: CloudSettingsPayload | null;
          error?: string;
        };
        if (cancelled) return;

        if (response.status === 501) {
          // 迁移尚未应用：静默跳过，等下一次加载再试
          return;
        }
        if (!response.ok || !payload.settings) {
          setCloudError(payload.error || t("设置同步失败"));
          return;
        }

        const remote = sanitizeSettingsData(payload.settings.data);
        const cached = parseSettingsCache(
          window.localStorage.getItem(settingsCacheKey(cloudUserId)),
        );
        const winner = pickNewerSection(cached.chart, remote.chart);

        settingsRef.current.version = payload.settings.version;

        if (winner === "remote" && remote.chart) {
          applyChartSettings(remote.chart.value);
          cacheChartSettings(cloudUserId, { chart: remote.chart });
          settingsRef.current.skipNext = true;
          settingsRef.current.ready = true;
          return;
        }

        settingsRef.current.ready = true;

        // 本地缓存更新（上次写回失败）或云端还没有任何设置时，补一次上行。
        if ((winner === "local" && cached.chart) || (!remote.chart && !cached.chart)) {
          settingsDirtyRef.current = true;
          void flushCloudSettings();
        }
      } catch {
        if (!cancelled) setCloudError(t("设置同步失败"));
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, storageMode, cloudUserId]);

  // 图表设置变化后 800ms 防抖写回；flushCloudSettings 内部单飞，避免快速操作互相覆盖。
  useEffect(() => {
    chartSettingsRef.current = {
      range,
      mode: chartMode,
      intervals: intervalByRange,
      indicators,
    };
    if (!hydrated || storageMode !== "cloud" || !cloudUserId || !settingsRef.current.ready) {
      return;
    }
    if (settingsRef.current.skipNext) {
      settingsRef.current.skipNext = false;
      return;
    }

    settingsDirtyRef.current = true;
    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = window.setTimeout(() => {
      settingsTimerRef.current = null;
      void flushCloudSettings();
    }, 800);

    return () => {
      if (settingsTimerRef.current) {
        window.clearTimeout(settingsTimerRef.current);
        settingsTimerRef.current = null;
      }
    };
  }, [
    range,
    chartMode,
    intervalByRange,
    indicators,
    storageMode,
    cloudUserId,
    hydrated,
    flushCloudSettings,
  ]);

  /* ---------------------------- 云端价格提醒同步 ---------------------------- */

  const flushCloudAlerts = useCallback(async () => {
    if (alertsSyncRef.current.saving || !alertsSyncRef.current.ready || !cloudUserId) return;
    alertsSyncRef.current.saving = true;

    try {
      while (alertsDirtyRef.current) {
        alertsDirtyRef.current = false;
        const payload = localAlertsToPayload(alertsSnapshotRef.current);
        const response = await fetch("/api/me/alerts", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ alerts: payload }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          alerts?: unknown;
          error?: string;
          /** 服务端给出的具体原因（数据库约束 / RPC 报错），用于 tooltip 排查 */
          reason?: string;
        };

        if (response.ok) {
          const saved = cloudToLocalAlerts(data.alerts);
          cacheAlerts(cloudUserId, saved);
          setCloudError(null);
          continue;
        }

        if (response.status === 501) break;
        // 把服务端给的具体原因（数据库约束 / RPC 报错）带出来，不然界面只有一句「同步失败」
        console.warn("[alerts] 保存失败", { status: response.status, ...data });
        setCloudError(
          data.reason ? `${data.error || t("价格提醒同步失败")}（${data.reason}）` : data.error || t("价格提醒同步失败"),
        );
        break;
      }
    } catch {
      setCloudError(t("价格提醒同步失败"));
    } finally {
      alertsSyncRef.current.saving = false;
    }
  }, [cloudUserId, t]);

  // 登录后第一次合并：云端优先，本地独有的提醒补一次上行（首次登录导入）。
  useEffect(() => {
    if (!hydrated || storageMode !== "cloud" || !cloudUserId) return;
    if (alertsSyncRef.current.ready) return;
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch("/api/me/alerts", { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as {
          alerts?: unknown;
          error?: string;
        };
        if (cancelled) return;
        if (response.status === 501) return; // 迁移尚未应用：静默跳过
        if (!response.ok) {
          setCloudError(payload.error || t("价格提醒同步失败"));
          return;
        }

        const cloud = cloudToLocalAlerts(payload.alerts);
        const cached = parseAlertsCache(window.localStorage.getItem(alertsCacheKey(cloudUserId)));
        // 匿名列表（data-insider:alerts:v1）是整个浏览器共享的 key：同一浏览器换过账号后，
        // 里面可能残留上一个账号同步下来的提醒，而且带着对方的 uuid（服务端生成的）。
        // 首次导入只取真正本地创建的（非 uuid）提醒，避免把别人的 id 带进自己的账号。
        const anonymousOnly = alerts.filter((item) => !isUuid(item.id));
        // 该账号在这台设备上的缓存优先；没有缓存时用本地匿名提醒做首次导入。
        const localSource = cached.length > 0 ? cached : anonymousOnly;
        const merged = normalizeAlertIds(mergeAlerts(localSource, cloud)).alerts;

        alertsSyncRef.current.ready = true;
        alertsSnapshotRef.current = merged;
        cacheAlerts(cloudUserId, merged);
        setAlerts(merged);
        alertsSyncRef.current.skipNext = true;

        if (!sameAlertPayload(localAlertsToPayload(merged), localAlertsToPayload(cloud))) {
          alertsDirtyRef.current = true;
          void flushCloudAlerts();
        }
      } catch {
        if (!cancelled) setCloudError(t("价格提醒同步失败"));
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, storageMode, cloudUserId]);

  // 提醒变化后 800ms 防抖写回；界面内的触发状态也会一起同步。
  useEffect(() => {
    alertsSnapshotRef.current = alerts;
    if (!hydrated || storageMode !== "cloud" || !cloudUserId || !alertsSyncRef.current.ready) {
      return;
    }
    cacheAlerts(cloudUserId, alerts);
    if (alertsSyncRef.current.skipNext) {
      alertsSyncRef.current.skipNext = false;
      return;
    }

    alertsDirtyRef.current = true;
    if (alertsSyncRef.current.timer) window.clearTimeout(alertsSyncRef.current.timer);
    alertsSyncRef.current.timer = window.setTimeout(() => {
      alertsSyncRef.current.timer = null;
      void flushCloudAlerts();
    }, 800);

    return () => {
      if (alertsSyncRef.current.timer) {
        window.clearTimeout(alertsSyncRef.current.timer);
        alertsSyncRef.current.timer = null;
      }
    };
  }, [alerts, storageMode, cloudUserId, hydrated, flushCloudAlerts]);

  /* -------------------------------- 数据加载 ------------------------------- */

  const loadQuotes = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (watchlist.length === 0) return;
      const requestId = ++quoteRequestRef.current;
      if (!options.silent) setQuotesLoading(true);

      // 自选股最多 50 只，分段请求：URL 不会过长，单段失败也不拖累其它段
      const chunks: string[][] = [];
      for (let index = 0; index < watchlist.length; index += QUOTE_CHUNK_SIZE) {
        chunks.push(watchlist.slice(index, index + QUOTE_CHUNK_SIZE));
      }

      try {
        const settled = await Promise.allSettled(
          chunks.map(async (chunk) => {
            const response = await fetch(
              `/api/quotes?symbols=${encodeURIComponent(chunk.join(","))}`,
              { cache: "no-store" },
            );
            if (!response.ok) {
              throw new Error(await readError(response, `加载行情失败（${response.status}）`));
            }
            return (await response.json()) as {
              quotes: Quote[];
              fetchedAt: string;
              stale: boolean;
            };
          }),
        );
        if (requestId !== quoteRequestRef.current) return;

        const payloads = settled.flatMap((item) =>
          item.status === "fulfilled" ? [item.value] : [],
        );
        if (payloads.length === 0) {
          const firstError = settled.find((item) => item.status === "rejected");
          throw new Error(
            firstError && firstError.status === "rejected" && firstError.reason instanceof Error
              ? firstError.reason.message
              : "加载行情失败",
          );
        }

        const map: Record<string, Quote> = {};
        for (const payload of payloads) {
          for (const item of payload.quotes) map[item.symbol] = item;
        }
        setQuotes(map);
        setLastUpdated(payloads[payloads.length - 1].fetchedAt);
        setStale(payloads.some((payload) => payload.stale));
        setQuotesError(null);

        // 个别代码偶发失败（Nasdaq 的 vendor 抖动）时，1.2 秒后单独补拉一次，
        // 避免要等下一次 30 秒轮询（或点击）才恢复。
        const missing = watchlist.filter((symbol) => !map[symbol]);
        if (missing.length > 0) {
          window.setTimeout(() => {
            void (async () => {
              try {
                const retry = await fetch(
                  `/api/quotes?symbols=${encodeURIComponent(missing.join(","))}`,
                  { cache: "no-store" },
                );
                if (!retry.ok) return;
                const retryData = (await retry.json()) as { quotes: Quote[] };
                if (retryData.quotes.length === 0) return;
                setQuotes((prev) => {
                  const next = { ...prev };
                  for (const item of retryData.quotes) next[item.symbol] = item;
                  return next;
                });
              } catch {
                // 忽略：下一次轮询会继续尝试
              }
            })();
          }, 1_200);
        }
      } catch (error) {
        if (requestId !== quoteRequestRef.current) return;
        setQuotesError(error instanceof Error ? error.message : "加载行情失败");
      } finally {
        if (requestId === quoteRequestRef.current) setQuotesLoading(false);
      }
    },
    [watchlist],
  );

  /** 全球指数概览：独立请求，避免与自选股互相拖累 */
  const loadIndices = useCallback(async (options: { silent?: boolean } = {}) => {
    const requestId = ++indicesRequestRef.current;
    if (!options.silent) setIndicesLoading(true);

    try {
      const response = await fetch("/api/indices", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(await readError(response, `加载指数失败（${response.status}）`));
      }
      const data = (await response.json()) as {
        indices: Quote[];
        fetchedAt: string;
        errors?: { symbol: string; message: string }[];
      };
      if (requestId !== indicesRequestRef.current) return;

      const map: Record<string, Quote> = {};
      for (const item of data.indices) map[item.symbol] = item;
      setIndices(map);
      setIndicesUpdatedAt(data.fetchedAt);
      setIndicesError(data.indices.length === 0 ? "指数数据暂时不可用" : null);
    } catch (error) {
      if (requestId !== indicesRequestRef.current) return;
      setIndicesError(error instanceof Error ? error.message : "加载指数失败");
    } finally {
      if (requestId === indicesRequestRef.current) setIndicesLoading(false);
    }
  }, []);

  const loadChart = useCallback(
    async (
      symbol: string,
      nextRange: RangeKey,
      nextInterval: IntervalKey,
      options: { silent?: boolean } = {},
    ) => {
      const requestId = ++chartRequestRef.current;
      if (!options.silent) {
        setChartLoading(true);
        setChartError(null);
      }

      try {
        const response = await fetch(
          `/api/chart?symbol=${encodeURIComponent(symbol)}&range=${nextRange}&interval=${nextInterval}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          throw new Error(await readError(response, `加载走势失败（${response.status}）`));
        }
        const data = (await response.json()) as ChartResponse;
        if (requestId !== chartRequestRef.current) return;
        setChart(data);
        setChartError(null);
        // 注意：图表响应里的 quote 可能来自更早的缓存（甚至上一个交易日），
        // 不能覆盖批量报价，只在该标的还没有报价时补一个。
        setQuotes((prev) =>
          prev[data.quote.symbol] ? prev : { ...prev, [data.quote.symbol]: data.quote },
        );
      } catch (error) {
        if (requestId !== chartRequestRef.current) return;
        setChartError(error instanceof Error ? error.message : "加载走势失败");
      } finally {
        if (requestId === chartRequestRef.current) setChartLoading(false);
      }
    },
    [],
  );

  /** 右栏市场全景：板块热力图 + 跨资产（独立请求） */
  const loadMarkets = useCallback(async (options: { silent?: boolean } = {}) => {
    const requestId = ++marketsRequestRef.current;
    if (!options.silent) setMarketsLoading(true);

    try {
      const response = await fetch("/api/markets", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(await readError(response, `加载市场面板失败（${response.status}）`));
      }
      const data = (await response.json()) as { sectors: Quote[]; crossAssets: Quote[] };
      if (requestId !== marketsRequestRef.current) return;

      const toMap = (list: Quote[]) =>
        Object.fromEntries(list.map((quote) => [quote.symbol, quote])) as Record<string, Quote>;

      setSectorQuotes(toMap(data.sectors ?? []));
      setCrossQuotes(toMap(data.crossAssets ?? []));
      setMarketsError(null);
    } catch (error) {
      if (requestId !== marketsRequestRef.current) return;
      setMarketsError(error instanceof Error ? error.message : "加载市场面板失败");
    } finally {
      if (requestId === marketsRequestRef.current) setMarketsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void loadQuotes();
    void loadIndices();
    void loadMarkets();
  }, [hydrated, loadQuotes, loadIndices, loadMarkets]);

  useEffect(() => {
    if (!autoRefresh || !hydrated) return;
    const id = window.setInterval(() => {
      void loadQuotes({ silent: true });
      void loadIndices({ silent: true });
      void loadMarkets({ silent: true });
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [autoRefresh, hydrated, loadQuotes, loadIndices, loadMarkets]);

  useEffect(() => {
    if (!hydrated) return;
    setChart(null);
    void loadChart(selected, range, interval);
  }, [hydrated, selected, range, interval, loadChart]);

  useEffect(() => {
    if (!autoRefresh || !hydrated) return;
    if (!isIntradayInterval(interval)) return;
    const id = window.setInterval(
      () => void loadChart(selected, range, interval, { silent: true }),
      INTRADAY_POLL_MS,
    );
    return () => window.clearInterval(id);
  }, [autoRefresh, hydrated, selected, range, interval, loadChart]);

  const loadFundamentals = useCallback(async (symbol: string) => {
    setFundamentalsLoading(true);
    setFundamentalsError(null);
    try {
      const response = await fetch(
        `/api/fundamentals?symbol=${encodeURIComponent(symbol)}`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        throw new Error(await readError(response, `加载基本面失败（${response.status}）`));
      }
      const data = (await response.json()) as Fundamentals;
      setFundamentals(data);
    } catch (error) {
      setFundamentals(null);
      setFundamentalsError(error instanceof Error ? error.message : "加载基本面失败");
    } finally {
      setFundamentalsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    setFundamentals(null);
    void loadFundamentals(selected);
  }, [hydrated, selected, loadFundamentals]);

  useEffect(() => {
    fetch("/api/config", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { ai?: boolean; perplexity?: boolean; model?: string | null } | null) => {
        setAiEnabled(Boolean(data?.ai ?? data?.perplexity));
        setAiModel(data?.model ?? null);
      })
      .catch(() => setAiEnabled(false));
  }, []);

  const requestInsight = useCallback(async (model: string) => {
    setInsightLoading(true);
    setInsightError(null);
    try {
      const response = await fetch(
        `/api/insight?symbol=${encodeURIComponent(selected)}&range=${range}${
          model ? `&model=${encodeURIComponent(model)}` : ""
        }`,
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error(await readError(response, "生成 AI 解读失败"));
      const data = (await response.json()) as InsightResponse & { cached?: boolean };
      setInsight(data);
    } catch (error) {
      setInsightError(error instanceof Error ? error.message : "生成 AI 解读失败");
    } finally {
      setInsightLoading(false);
    }
  }, [selected, range]);

  useEffect(() => {
    setInsight(null);
    setInsightError(null);
    setInsightLoading(false);
  }, [selected, range]);

  /* ------------------------------- 价格提醒 ------------------------------- */

  useEffect(() => {
    if (!hydrated || alerts.length === 0) return;

    const prices: Record<string, number | undefined> = {};
    for (const item of Object.values(quotes)) prices[item.symbol] = item.price;
    const currencyOf = (symbol: string) => quotes[symbol]?.currency ?? "USD";

    const { fired, seen } = evaluateAlerts(alerts, prices, alertSeenRef.current);
    alertSeenRef.current = seen;
    if (fired.length === 0) return;

    const triggeredAt = new Date().toISOString();
    const firedIds = new Set(fired.map((alert) => alert.id));
    setAlerts((prev) =>
      prev.map((alert) =>
        firedIds.has(alert.id)
          ? { ...alert, triggeredAt, triggeredPrice: prices[alert.symbol] ?? null }
          : alert,
      ),
    );

    setToasts((prev) =>
      [
        ...prev,
        ...fired.map((alert) => ({
          id: `${alert.id}-${triggeredAt}`,
          title: "价格提醒触发",
          body: describeAlert(alert, (value) => formatPrice(value, currencyOf(alert.symbol))),
          price: formatPrice(prices[alert.symbol] ?? null, currencyOf(alert.symbol)),
        })),
      ].slice(-3),
    );

    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      for (const alert of fired) {
        try {
          new Notification("价格提醒", {
            body: `${describeAlert(alert, (value) =>
              formatPrice(value, currencyOf(alert.symbol)),
            )}（现价 ${formatPrice(prices[alert.symbol] ?? null, currencyOf(alert.symbol))}）`,
            tag: alert.id,
          });
        } catch {
          // 部分浏览器（移动端 Safari 等）不支持直接构造 Notification，忽略即可
        }
      }
    }
  }, [hydrated, alerts, quotes]);

  const addAlert = useCallback(
    (direction: AlertDirection, price: number) => {
      setAlerts((prev) => [...prev, createAlert(selected, direction, price)].slice(-MAX_ALERTS));
    },
    [selected],
  );

  const removeAlert = useCallback((id: string) => {
    delete alertSeenRef.current[id];
    setAlerts((prev) => prev.filter((alert) => alert.id !== id));
  }, []);

  const reenableAlert = useCallback((id: string) => {
    // 清掉观察状态，重新启用后需要再穿越一次才触发
    delete alertSeenRef.current[id];
    setAlerts((prev) =>
      prev.map((alert) =>
        alert.id === id ? { ...alert, triggeredAt: null, triggeredPrice: null } : alert,
      ),
    );
  }, []);

  const requestNotificationPermission = useCallback(() => {
    if (typeof Notification === "undefined") {
      setNotificationState("unsupported");
      return;
    }
    Notification.requestPermission()
      .then((state) => setNotificationState(state))
      .catch(() => setNotificationState(Notification.permission));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  /* ------------------------------ 专注模式 ------------------------------ */

  useEffect(() => {
    if (!focusMode) return;

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setFocusMode(false);
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("keydown", handleKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [focusMode]);

  /* -------------------------- 弹层：点外部 / Esc 收起 -------------------------- */

  useEffect(() => {
    if (!groupMenu && !creatingGroup && !addBoxOpen) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      const targetElement = event.target as Element | null;

      if (groupMenu && !groupMenuRef.current?.contains(target)) {
        setGroupMenu(null);
        setRenamingGroup(null);
      }

      if (
        creatingGroup &&
        !newGroupRef.current?.contains(target) &&
        !targetElement?.closest?.("[data-group-create-toggle]")
      ) {
        setCreatingGroup(false);
        setNewGroupName("");
      }

      if (
        addBoxOpen &&
        !addBoxRef.current?.contains(target) &&
        !targetElement?.closest?.("[data-add-toggle]")
      ) {
        setAddBoxOpen(false);
        setAddSymbolError(null);
      }
    }

    function handleKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setGroupMenu(null);
      setRenamingGroup(null);
      if (creatingGroup) {
        setCreatingGroup(false);
        setNewGroupName("");
      }
      if (addBoxOpen) {
        setAddBoxOpen(false);
        setAddSymbolError(null);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKey);
    };
  }, [groupMenu, creatingGroup, addBoxOpen]);

  /* ---------------------- 行内添加框：搜索代码 / 公司 ---------------------- */

  useEffect(() => {
    if (!addBoxOpen) {
      setAddResults([]);
      setAddActiveIndex(-1);
      setAddSearchLoading(false);
      setAddSearchError(null);
      return;
    }

    const keyword = addSymbolInput.trim();
    if (keyword.length === 0) {
      setAddResults([]);
      setAddActiveIndex(-1);
      setAddSearchLoading(false);
      setAddSearchError(null);
      return;
    }

    const timer = window.setTimeout(async () => {
      addSearchAbortRef.current?.abort();
      const controller = new AbortController();
      addSearchAbortRef.current = controller;
      setAddSearchLoading(true);
      setAddSearchError(null);

      // 8 秒没响应就中断，避免一直卡在「{t("搜索中")}…」
      const timeoutId = window.setTimeout(() => controller.abort(), 8_000);

      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(keyword)}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`搜索接口异常（${response.status}）`);
        const data = (await response.json()) as { results?: SearchResult[] };
        if (addSearchAbortRef.current !== controller) return;
        setAddResults((data.results ?? []).slice(0, 6));
        setAddActiveIndex(-1);
      } catch (error) {
        // 被后续输入取消的请求不算错误
        if (addSearchAbortRef.current !== controller) return;
        const aborted = error instanceof DOMException && error.name === "AbortError";
        setAddResults([]);
        setAddSearchError(
          aborted
            ? "搜索超时了，可以直接回车添加代码，或稍后重试"
            : "搜索接口暂时不可用，可以直接回车添加代码",
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (addSearchAbortRef.current === controller) setAddSearchLoading(false);
      }
    }, 260);

    return () => window.clearTimeout(timer);
  }, [addBoxOpen, addSymbolInput]);

  /* ------------------------------ 自选股排序 ------------------------------ */

  /** 按当前排序模式计算出的展示顺序（手动 / 涨跌幅降序 / 涨跌幅升序） */
  const displayedWatchlist = useMemo(
    () => sortWatchlist(watchlist, quotes, sortMode),
    [watchlist, quotes, sortMode],
  );
  /** 拖拽过程中冻结展示顺序，避免轮询刷新导致列表在指针下跳动 */
  const visibleWatchlist = drag ? drag.order : displayedWatchlist;

  /** 按分组切段：段内保持排序结果，所以「按涨跌幅排序」在每个分组内生效 */
  const watchlistSections = useMemo(
    () => groupSections(visibleWatchlist, groups, groupMap),
    [visibleWatchlist, groups, groupMap],
  );
  const hasGroups = groups.length > 0;

  /** 本地兜底建议：即使搜索接口挂了，输入代码/公司名也能立刻看到候选 */
  const localAddSuggestions = useMemo(() => matchLocalSuggestions(addSymbolInput, 6), [addSymbolInput]);
  const addSuggestions = useMemo(
    () => mergeSuggestions(addResults, localAddSuggestions, 6),
    [addResults, localAddSuggestions],
  );

  const notify = useCallback((title: string, body: string) => {
    setToasts((prev) =>
      [
        ...prev,
        {
          id: `notice-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          title,
          body,
        },
      ].slice(-3),
    );
  }, []);

  /* ------------------------------- 分组操作 ------------------------------- */

  function assignGroup(symbol: string, groupId: string | null) {
    setGroupMap((prev) => {
      const next = { ...prev };
      if (groupId) next[symbol] = groupId;
      else delete next[symbol];
      return next;
    });
    setGroupPicker(null);
  }

  /** 新建分组；assignSymbol 有值时顺便把该标的归入新分组。返回错误信息或 null */
  function createGroupAndAssign(name: string, assignSymbol?: string): string | null {
    const result = createGroup(name, groups);
    if (!result) {
      return groups.length >= MAX_GROUPS ? `最多 ${MAX_GROUPS} 个分组` : "分组名称为空或已存在";
    }

    setGroups(result.groups);
    if (assignSymbol) {
      setGroupMap((prev) => ({ ...prev, [assignSymbol]: result.group.id }));
      setGroupPicker(null);
    }
    setNewGroupName("");
    setCreatingGroup(false);
    return null;
  }

  function renameGroupTo(groupId: string, name: string): string | null {
    const trimmed = name.trim().slice(0, MAX_GROUP_NAME);
    if (!trimmed) return "名称不能为空";
    if (
      groups.some(
        (group) => group.id !== groupId && group.name.toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      return "已存在同名分组";
    }

    setGroups((prev) =>
      prev.map((group) => (group.id === groupId ? { ...group, name: trimmed } : group)),
    );
    setRenamingGroup(null);
    setGroupMenu(null);
    return null;
  }

  function deleteGroup(groupId: string) {
    setGroups((prev) => prev.filter((group) => group.id !== groupId));
    // 分组删掉后标的回到「未分组」，不会从自选股里消失
    setGroupMap((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([, id]) => id !== groupId)),
    );
    setGroupMenu(null);
  }

  function toggleGroupCollapsed(groupId: string) {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  }

  function groupNameOf(symbol: string): string | null {
    const groupId = groupMap[symbol];
    if (!groupId) return null;
    return groups.find((group) => group.id === groupId)?.name ?? null;
  }

  function handleItemPointerDown(event: React.PointerEvent<HTMLDivElement>, symbol: string) {
    // 触摸设备保留原生滚动，不做拖拽
    if (event.pointerType === "touch") return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const index = visibleWatchlist.indexOf(symbol);
    dragRef.current = {
      symbol,
      from: index < 0 ? 0 : index,
      to: index < 0 ? 0 : index,
      order: visibleWatchlist,
      targetSymbol: null,
      headerGroupId: null,
      startX: event.clientX,
      startY: event.clientY,
      pointerId: event.pointerId,
      active: false,
    };
  }

  function handleItemPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;

    if (!state.active) {
      // 超过阈值才算拖拽，避免影响点击选择
      if (Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 6) return;
      state.active = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    const list = watchlistListRef.current;
    if (!list) return;

    // 拖到分组标题上 = 归入该分组（空分组也能成为落点）
    const header = Array.from(
      list.querySelectorAll<HTMLElement>("[data-watchlist-group]"),
    ).find((element) => {
      const rect = element.getBoundingClientRect();
      return (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      );
    });

    if (header) {
      const groupId = header.dataset.watchlistGroup ?? UNGROUPED_ID;
      if (state.headerGroupId === groupId) return;
      state.headerGroupId = groupId;
      state.targetSymbol = null;
      setDrag({
        symbol: state.symbol,
        from: state.from,
        to: state.to,
        order: state.order,
        targetSymbol: null,
        headerGroupId: groupId,
      });
      return;
    }

    const items = Array.from(list.querySelectorAll<HTMLElement>("[data-watchlist-item]"));
    const rects = items.map((item) => item.getBoundingClientRect());
    const targetIndex = dropIndexAt(rects, { x: event.clientX, y: event.clientY });
    const targetSymbol = items[targetIndex]?.dataset.symbol ?? null;

    state.to = targetIndex;
    state.targetSymbol = targetSymbol;
    state.headerGroupId = null;
    setDrag({
      symbol: state.symbol,
      from: state.from,
      to: targetIndex,
      order: state.order,
      targetSymbol,
      headerGroupId: null,
    });
  }

  /** 把标的移到某个分组的末尾（拖到分组标题时用） */
  function moveToGroupEnd(symbol: string, groupId: string | null, order: string[]): string[] {
    const without = order.filter((item) => item !== symbol);
    const lastInGroup = [...without]
      .reverse()
      .find((item) => (groupMap[item] ?? null) === groupId);
    const insertAt = lastInGroup ? without.indexOf(lastInGroup) + 1 : without.length;
    const next = [...without];
    next.splice(insertAt, 0, symbol);
    return next;
  }

  function finishDrag(event: React.PointerEvent<HTMLDivElement>, commit: boolean) {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    dragRef.current = null;

    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
    if (!state.active) return;

    // 拖拽结束后紧跟着的 click 不应触发「选中」
    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);

    if (commit) {
      const dragged = state.symbol;
      const currentGroup = groupMap[dragged] ?? null;

      const applyGroup = (targetGroup: string | null) => {
        if (currentGroup === targetGroup) return;
        setGroupMap((prev) => {
          const next = { ...prev };
          if (targetGroup) next[dragged] = targetGroup;
          else delete next[dragged];
          return next;
        });
      };

      if (state.headerGroupId) {
        const targetGroup = state.headerGroupId === UNGROUPED_ID ? null : state.headerGroupId;
        setWatchlist((current) =>
          current.length !== state.order.length
            ? current
            : moveToGroupEnd(dragged, targetGroup, state.order),
        );
        applyGroup(targetGroup);
        if (sortMode !== "manual") setSortMode("manual");
      } else if (state.targetSymbol && state.targetSymbol !== dragged) {
        const targetSymbol = state.targetSymbol;
        setWatchlist((current) => {
          // 拖拽期间发生过增删则放弃本次排序，避免丢数据
          if (current.length !== state.order.length) return current;
          const from = state.order.indexOf(dragged);
          const to = state.order.indexOf(targetSymbol);
          if (from < 0 || to < 0) return current;
          return moveItem(state.order, from, to);
        });
        applyGroup(groupMap[targetSymbol] ?? null);
        if (sortMode !== "manual") setSortMode("manual");
      }
    }

    setDrag(null);
  }

  /* --------------------------------- 交互 --------------------------------- */

  function addSymbol(rawSymbol: string) {
    if (workspaceReadOnly) return;
    const symbol = rawSymbol.trim().toUpperCase();
    const result = addToWatchlist(watchlist, symbol, MAX_WATCHLIST);

    if (result.status === "full") {
      // 以前这里会静默丢弃，用户只会觉得「加了没反应」
      setToasts((prev) =>
        [
          ...prev,
          {
            id: `watchlist-full-${Date.now()}`,
            title: "自选股已满",
            body: `最多 ${MAX_WATCHLIST} 只，请先在左侧移除部分标的再加 ${symbol}`,
          },
        ].slice(-3),
      );
      setSelected(symbol);
      return;
    }

    if (result.status === "added") setWatchlist(result.list);
    setSelected(symbol);
  }

  function removeSymbol(symbol: string) {
    if (workspaceReadOnly) return;
    const next = watchlist.filter((item) => item !== symbol);
    if (next.length === 0) return;
    setWatchlist(next);
    if (selected === symbol) setSelected(next[0]);
  }

  function selectInterval(next: IntervalKey) {
    if (!isIntervalAllowed(range, next)) return;
    setIntervalByRange((prev) => ({ ...prev, [range]: next }));
  }

  function exportCsv() {
    if (!chart) return;
    const csv = chartToCsv(chart);
    const blob = new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${chart.symbol}_${chart.range}_${chart.interval}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function toggleAddBox() {
    if (workspaceReadOnly) return;
    setAddBoxOpen((prev) => !prev);
    setAddSymbolError(null);
    setGroupMenu(null);
    setCreatingGroup(false);
  }

  /** 行内快速添加：代码 + 目标分组（symbolOverride 用于点击搜索结果时直接加入） */
  function submitAdd(symbolOverride?: string) {
    if (workspaceReadOnly) return;
    const raw = (symbolOverride ?? addSymbolInput).trim().toUpperCase();

    if (!/^[A-Z0-9.^=-]{1,12}$/.test(raw)) {
      // 输入的是公司名（如 "apple"）时，直接取第一条搜索结果
      if (!symbolOverride && addResults.length > 0) {
        submitAdd(addResults[0].symbol);
        return;
      }
      setAddSymbolError("请输入有效的股票代码，或从下方搜索结果里选择");
      return;
    }

    const symbol = raw;
    const exists = watchlist.includes(symbol);
    const result = addToWatchlist(watchlist, symbol, MAX_WATCHLIST);

    if (result.status === "full") {
      setAddSymbolError(`自选股已满（最多 ${MAX_WATCHLIST} 只），请先移除部分标的`);
      return;
    }

    if (result.status === "added") setWatchlist(result.list);

    // 已在自选股时不强行改成「未分组」，只在明确选了分组时移动
    if (addSymbolGroup || !exists) {
      setGroupMap((prev) => {
        const next = { ...prev };
        if (addSymbolGroup) next[symbol] = addSymbolGroup;
        else delete next[symbol];
        return next;
      });
    }

    const groupName = addSymbolGroup
      ? groups.find((group) => group.id === addSymbolGroup)?.name ?? null
      : null;

    setSelected(symbol);
    setAddSymbolInput("");
    setAddSymbolError(null);
    setAddBoxOpen(false);
    setAddResults([]);
    setAddActiveIndex(-1);

    notify(exists ? "已在自选股" : "已加入自选股", `${symbol} → ${groupName ?? "未分组"}`);
  }

  /** 手机端：选中标的后自动滚到图表区（桌面端两/三栏同屏，无需跳转） */
  function scrollToChartOnMobile() {
    if (typeof window === "undefined") return;
    if (!window.matchMedia?.("(max-width: 767px)")?.matches) return;
    // 立即滚动 + 图表加载完再校正一次，避免骨架屏换成真实图表后位置漂移
    scrollToSectionWithRetry("chart");
  }

  /** 从指数条 / 板块热力 / 跨资产点击：选中并在手机端跳到图表 */
  function selectFromPanel(symbol: string) {
    setSelected(symbol);
    scrollToChartOnMobile();
  }

  /* -------------------------------- 派生数据 ------------------------------- */

  // 顶部大价格与涨跌幅统一走批量报价（每 30 秒刷新），图表 quote 只作为兜底，
  // 否则切换周期后会出现「价格/涨跌幅停留在上一个交易日」的问题。
  /** 跨资产（指数 / 期货 / 加密）只有 Yahoo 提供走势，失败时给个说明 */
  const selectedIsCrossAsset = CROSS_ASSET_DEFINITIONS.some((item) => item.symbol === selected);

  const quote =
    quotes[selected] ??
    sectorQuotes[selected] ??
    crossQuotes[selected] ??
    chart?.quote ??
    null;
  const changePercent = quote?.changePercent ?? null;
  const positive = (changePercent ?? 0) >= 0;
  const inWatchlist = watchlist.includes(selected);

  const periodChange = useMemo(() => {
    const points = chart?.points;
    if (!points || points.length < 2) return null;
    const first = points[0].close;
    const last = points[points.length - 1].close;
    if (!first) return null;
    return ((last - first) / first) * 100;
  }, [chart]);

  const periodExtremes = useMemo(() => {
    const points = chart?.points;
    if (!points || points.length === 0) return null;
    const highs = points.map((point) => point.high ?? point.close);
    const lows = points.map((point) => point.low ?? point.close);
    return { high: Math.max(...highs), low: Math.min(...lows) };
  }, [chart]);

  const breadth = useMemo(() => {
    const items: Quote[] = watchlist
      .map((symbol) => quotes[symbol])
      .filter((item): item is Quote => Boolean(item) && item.changePercent !== null);
    if (items.length === 0) return null;

    const up = items.filter((item) => (item.changePercent ?? 0) > 0).length;
    const down = items.filter((item) => (item.changePercent ?? 0) < 0).length;
    const average =
      items.reduce((sum, item) => sum + (item.changePercent ?? 0), 0) / items.length;
    const sorted = [...items].sort(
      (a, b) => (b.changePercent ?? 0) - (a.changePercent ?? 0),
    );

    return {
      total: items.length,
      up,
      down,
      flat: items.length - up - down,
      average,
      best: sorted[0],
      worst: sorted[sorted.length - 1],
    };
  }, [watchlist, quotes]);

  const indicatorWarning = useMemo(() => {
    if (!chart || indicators.length === 0) return null;
    const available = chart.points.length;
    const issues = indicators.filter((config) => requiredIndicatorPoints(config) > available);
    if (issues.length === 0) return null;

    const rangeIndex = (RANGE_KEYS as readonly RangeKey[]).indexOf(range);
    const suggest = rangeIndex >= 0 && rangeIndex < RANGE_KEYS.length - 1
        ? (RANGE_KEYS[rangeIndex + 1] as RangeKey)
        : null;
    return {
      available,
      label: issues
        .map((config) => `${config.type} 需 ${requiredIndicatorPoints(config)} 个`)
        .join("、"),
      suggest,
    };
  }, [chart, indicators, range]);

  const technicalSummary = useMemo(
    () => (chart ? buildTechnicalSummary(chart.points, chart.meta) : null),
    [chart],
  );

  const indicatorData = useMemo(
    () => (chart ? buildIndicatorRenderData(chart.points, indicators) : { panes: [], overlays: [] }),
    [chart, indicators],
  );

  /** 当前标的的价格提醒线（画在主图上） */
  const chartAlertLines = useMemo(
    () =>
      alerts
        .filter((alert) => alert.symbol === selected)
        .map((alert) => ({ id: alert.id, price: alert.price, direction: alert.direction })),
    [alerts, selected],
  );

  const lastUpdateLabel = lastUpdated
    ? formatTimeInZone(lastUpdated, "Asia/Shanghai", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;

  const currency = quote?.currency ?? "USD";
  const stats: { label: string; value: string; tone?: "up" | "down" }[] = [
    { label: "昨收", value: formatPrice(chart?.meta.previousClose ?? quote?.previousClose, currency) },
    { label: "今日最高", value: formatPrice(chart?.meta.dayHigh, currency) },
    { label: "今日最低", value: formatPrice(chart?.meta.dayLow, currency) },
    { label: "成交量", value: formatCompact(chart?.meta.volume) },
    {
      label: `${RANGE_CONFIG[range].label}涨跌`,
      value: formatPercent(periodChange),
      tone: (periodChange ?? 0) >= 0 ? "up" : "down",
    },
    { label: "区间最高", value: formatPrice(periodExtremes?.high, currency) },
    { label: "区间最低", value: formatPrice(periodExtremes?.low, currency) },
    {
      label: "52 周区间",
      value:
        chart?.meta.week52Low != null && chart?.meta.week52High != null
          ? `${formatPrice(chart.meta.week52Low, currency)} – ${formatPrice(chart.meta.week52High, currency)}`
          : "--",
    },
  ];

  return (
    <div className="tech-page min-h-screen bg-background">
      <SiteHeader onPickSymbol={addSymbol} />

      <main id="top" className="mx-auto max-w-[1440px] px-4 pb-24 pt-5 lg:px-6 lg:pb-5 xl:max-w-[1640px] 2xl:max-w-[2200px]">
        <div id="market" className="mb-4 flex scroll-mt-20 flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[13px] text-muted-foreground">
              {t("多周期报价与走势")} · Yahoo Finance / Nasdaq
              {aiEnabled ? ` · AI ${aiModel ?? ""}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
            <SessionBadge
              session={quote?.session}
              marketTime={quote?.marketTime}
              volume={quote?.extended?.volume}
              detailed
            />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 text-[12px]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  quote?.estimated ? "bg-amber-500" : "bg-positive"
                }`}
              />
              {quote ? t(SOURCE_LABEL[quote.source]) : t("连接中")}
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  autoRefresh ? "bg-positive live-dot" : "bg-muted-foreground/40"
                }`}
              />
              {t("最后更新")}
              <span className="num text-foreground/80">{lastUpdateLabel ?? "--"}</span>
              <span>{t("北京时间")}</span>
            </span>
          </div>
        </div>

        <div id="indices" className="scroll-mt-20">
        <IndexOverview
          quotes={indices}
          loading={indicesLoading}
          error={indicesError}
          updatedAt={indicesUpdatedAt}
          selected={selected}
          onSelect={selectFromPanel}
          onRetry={() => void loadIndices()}
        />
        </div>

        {breadth && (
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border tech-tile px-3 py-2 text-[12.5px] text-muted-foreground">
            <span className="font-medium text-foreground">{t("自选股概览")}</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-positive" />
              <span className="num text-foreground/80">{breadth.up}</span> {t("涨")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-negative" />
              <span className="num text-foreground/80">{breadth.down}</span> {t("跌")}
            </span>
            {breadth.flat > 0 && (
              <span>
                <span className="num text-foreground/80">{breadth.flat}</span> {t("平")}
              </span>
            )}
            <span className="hidden h-3 w-px bg-border sm:block" />
            <span>
              平均{" "}
              <span
                className={`num ${
                  breadth.average >= 0 ? "text-positive-text" : "text-negative-text"
                }`}
              >
                {formatPercent(breadth.average)}
              </span>
            </span>
            <span className="hidden h-3 w-px bg-border sm:block" />
            <span>
              {t("最强")} <span className="font-medium text-foreground">{breadth.best.symbol}</span>{" "}
              <span
                className={`num ${
                  (breadth.best.changePercent ?? 0) >= 0
                    ? "text-positive-text"
                    : "text-negative-text"
                }`}
              >
                {formatPercent(breadth.best.changePercent)}
              </span>
            </span>
            <span>
              {t("最弱")} <span className="font-medium text-foreground">{breadth.worst.symbol}</span>{" "}
              <span
                className={`num ${
                  (breadth.worst.changePercent ?? 0) >= 0
                    ? "text-positive-text"
                    : "text-negative-text"
                }`}
              >
                {formatPercent(breadth.worst.changePercent)}
              </span>
            </span>
          </div>
        )}

        <div className="grid items-start gap-4 md:grid-cols-[290px_minmax(0,1fr)] lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)_320px] 2xl:grid-cols-[360px_minmax(0,1fr)_340px]">
          <aside
            id="watchlist"
            className="scroll-mt-20 overflow-hidden tech-card md:sticky md:top-[68px] md:flex md:max-h-[calc(100vh-88px)] md:flex-col"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 tech-card-head px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="whitespace-nowrap text-[14px] font-medium">{t("自选股")}</h2>
                <span
                  title={`自选股 ${watchlist.length} / ${MAX_WATCHLIST}`}
                  className={`num shrink-0 whitespace-nowrap rounded-full px-1.5 text-[11.5px] leading-4 ${
                    watchlist.length >= MAX_WATCHLIST
                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {watchlist.length >= MAX_WATCHLIST
                    ? `${watchlist.length}/${MAX_WATCHLIST}`
                    : watchlist.length}
                </span>
                {cloudError && (
                  <span
                    title={cloudError}
                    className="shrink-0 whitespace-nowrap rounded-full bg-negative-soft px-1.5 text-[11px] leading-4 text-negative-text"
                  >
                    {t("同步失败")}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {storageMode === "cloud" && (
                  <button
                    type="button"
                    onClick={() => void createShareLink()}
                    aria-expanded={shareOpen}
                    aria-label={t("分享")}
                    title={t("创建分享链接")}
                    className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[12px] transition-colors ${
                      shareOpen
                        ? "bg-accent-soft text-accent"
                        : "text-muted-foreground hover:bg-hover hover:text-foreground"
                    }`}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <circle cx="6" cy="12" r="2.2" stroke="currentColor" strokeWidth="1.7" />
                      <circle cx="17" cy="6" r="2.2" stroke="currentColor" strokeWidth="1.7" />
                      <circle cx="17" cy="18" r="2.2" stroke="currentColor" strokeWidth="1.7" />
                      <path
                        d="M8 11l7-4M8 13l7 4"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                      />
                    </svg>
                    {t("分享")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setCreatingGroup((prev) => !prev);
                    setNewGroupName("");
                  }}
                  data-group-create-toggle
                  aria-label={t("新建分组")}
                  title={t("新建分组（把标的分类）")}
                  className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[12px] transition-colors ${
                    creatingGroup
                      ? "bg-accent-soft text-accent"
                      : "text-muted-foreground hover:bg-hover hover:text-foreground"
                  }`}
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M4 6.5A2.5 2.5 0 0 1 6.5 4h3.2l1.8 2H17.5A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-10Z"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinejoin="round"
                    />
                  </svg>
                  {t("分组")}
                </button>
                <button
                  type="button"
                  onClick={() => setSortMode((prev) => nextWatchlistSort(prev))}
                  aria-pressed={sortMode !== "manual"}
                  aria-label={`按涨跌幅排序（当前：${sortWatchlistLabel(sortMode)}）`}
                  title={`按涨跌幅排序 · 当前：${sortWatchlistLabel(sortMode)}（点击切换）`}
                  className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[12px] transition-colors ${
                    sortMode === "manual"
                      ? "text-muted-foreground hover:bg-hover hover:text-foreground"
                      : "bg-accent-soft text-accent"
                  }`}
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M7.5 19V5.5m0 0L4.5 8.5m3-3 3 3M16.5 5v13.5m0 0 3-3m-3 3-3-3"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  {t("涨跌幅")}
                  <span className="num" aria-hidden="true">
                    {sortMode === "change-desc" ? "↓" : sortMode === "change-asc" ? "↑" : "↕"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setWatchlistStacked((prev) => !prev)}
                  aria-label={watchlistStacked ? t("切换为横向滑动") : t("切换为竖向列表")}
                  title={watchlistStacked ? t("横向滑动") : t("竖向列表")}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-hover hover:text-foreground md:hidden"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    {watchlistStacked ? (
                      <path d="M4 9h16M4 15h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    ) : (
                      <path d="M9 4v16M15 4v16M4 9h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    )}
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={toggleAddBox}
                  data-add-toggle
                  aria-expanded={addBoxOpen}
                  className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
                    addBoxOpen
                      ? "bg-accent-soft text-accent"
                      : "text-muted-foreground hover:bg-hover hover:text-foreground"
                  }`}
                  aria-label={t("添加自选股")}
                  title={t("添加自选股（可直接选分组）")}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M12 5v14M5 12h14"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            </div>

            {storageMode === "cloud" && cloudWorkspaces.length > 1 && (
              <div className="flex items-center gap-1.5 border-b border-border px-2 py-1">
                <span className="shrink-0 text-[11.5px] text-muted-foreground">{t("工作区")}</span>
                <select
                  value={activeWorkspaceId}
                  onChange={(event) => {
                    writeActiveWorkspace(event.target.value);
                    // 整个同步状态都绑定在单个列表上，重载最省心也最安全。
                    window.location.reload();
                  }}
                  aria-label={t("工作区")}
                  className="h-6 min-w-0 flex-1 rounded-md border border-border bg-card px-1 text-[12.5px] text-foreground outline-none"
                >
                  <option value="">{t("个人工作区")}</option>
                  {cloudWorkspaces
                    .filter((workspace) => !workspace.personal)
                    .map((workspace) => (
                      <option key={workspace.id} value={workspace.id}>
                        {workspace.name} ·{" "}
                        {workspace.role === "viewer"
                          ? t("只读成员")
                          : workspace.role === "admin"
                            ? t("管理员")
                            : workspace.role === "owner"
                              ? t("所有者")
                              : t("成员")}
                      </option>
                    ))}
                </select>
                {workspaceReadOnly && (
                  <span className="shrink-0 rounded bg-muted px-1 text-[11px] text-muted-foreground">
                    {t("只读")}
                  </span>
                )}
              </div>
            )}

            {storageMode === "cloud" && cloudLists.length > 0 && (
              <div className="flex items-center gap-1 border-b border-border px-2 py-1.5">
                <div className="scroll-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
                  {cloudLists.map((list) => (
                    <div key={list.id} className="shrink-0">
                      {renamingListId === list.id ? (
                        <input
                          autoFocus
                          value={renameListName}
                          maxLength={MAX_WATCHLIST_NAME}
                          onChange={(event) => setRenameListName(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void renameList();
                            if (event.key === "Escape") {
                              setRenamingListId(null);
                              setRenameListName("");
                            }
                          }}
                          onBlur={() => {
                            setRenamingListId(null);
                            setRenameListName("");
                          }}
                          aria-label={t("列表名称")}
                          className="h-6 w-24 rounded-md border border-accent/60 bg-card px-1.5 text-[12.5px] outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => void switchList(list.id)}
                          onDoubleClick={() => {
                            setRenamingListId(list.id);
                            setRenameListName(list.name);
                          }}
                          disabled={listBusy}
                          aria-pressed={list.id === cloudListId}
                          title={`${list.name} · ${list.itemCount}`}
                          className={`inline-flex h-6 max-w-[110px] items-center gap-1 rounded-md px-1.5 text-[12.5px] transition-colors ${
                            list.id === cloudListId
                              ? "bg-accent-soft text-accent"
                              : "text-muted-foreground hover:bg-hover hover:text-foreground"
                          } ${listBusy ? "opacity-60" : ""}`}
                        >
                          <span className="truncate">{list.name}</span>
                          <span className="num text-[11px] opacity-60">{list.itemCount}</span>
                        </button>
                      )}
                    </div>
                  ))}

                  {creatingList ? (
                    <input
                      autoFocus
                      value={newListName}
                      maxLength={MAX_WATCHLIST_NAME}
                      onChange={(event) => setNewListName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") void createList();
                        if (event.key === "Escape") {
                          setCreatingList(false);
                          setNewListName("");
                        }
                      }}
                      onBlur={() => {
                        setCreatingList(false);
                        setNewListName("");
                      }}
                      placeholder={t("新建列表")}
                      aria-label={t("新建列表")}
                      className="h-6 w-24 shrink-0 rounded-md border border-border bg-card px-1.5 text-[12.5px] outline-none focus:border-accent/60"
                    />
                  ) : (
                    !workspaceReadOnly &&
                    cloudLists.length < MAX_WATCHLISTS && (
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingList(true);
                          setNewListName("");
                        }}
                        aria-label={t("新建列表")}
                        title={t("新建列表")}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                      >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path
                            d="M12 5v14M5 12h14"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                          />
                        </svg>
                      </button>
                    )
                  )}
                </div>

                {cloudListId && !workspaceReadOnly && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        const active = cloudLists.find((list) => list.id === cloudListId);
                        setRenamingListId(cloudListId);
                        setRenameListName(active?.name ?? "");
                      }}
                      aria-label={t("重命名")}
                      title={t("重命名")}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M4 20h4l10-10-4-4L4 16v4Z"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    {cloudLists.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void deleteList()}
                        aria-label={t("删除列表")}
                        title={t("删除列表")}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-hover hover:text-negative-text"
                      >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                          <path
                            d="M5 7h14M10 7V5h4v2m-6 0v12m4-12v12M8 7l1 13h6l1-13"
                            stroke="currentColor"
                            strokeWidth="1.6"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {shareOpen && storageMode === "cloud" && (
              <div className="border-b border-border bg-muted/30 px-2 py-1.5">
                {shareLoading ? (
                  <p className="text-[12px] text-muted-foreground">{t("创建分享链接")}…</p>
                ) : shareError ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[12px] text-negative-text">{shareError}</p>
                    <button
                      type="button"
                      onClick={() => setShareOpen(false)}
                      aria-label={t("收起")}
                      className="grid h-6 w-6 shrink-0 place-items-center rounded text-[13px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1">
                      <input
                        readOnly
                        value={shareUrl}
                        aria-label={t("创建分享链接")}
                        onFocus={(event) => event.currentTarget.select()}
                        className="h-7 min-w-0 flex-1 rounded-md border border-border bg-card px-2 text-[12px] text-foreground outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void copyShareUrl()}
                        className="h-7 shrink-0 rounded-md bg-foreground px-2 text-[12px] font-medium text-background transition-opacity hover:opacity-90"
                      >
                        {shareCopied ? t("已复制") : t("复制链接")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShareOpen(false)}
                        aria-label={t("收起")}
                        className="grid h-6 w-6 shrink-0 place-items-center rounded text-[13px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                      >
                        ×
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                      {t("链接 30 天内有效")} · {t("快照内容不会随原列表变化")}
                    </p>

                    <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border pt-1.5">
                      <span className="text-[11px] leading-4 text-muted-foreground">
                        {t("或生成一份市场简报（指数 + 自选概览）")}
                      </span>
                      <button
                        type="button"
                        onClick={() => void createReportShare()}
                        disabled={shareLoading}
                        className="h-6 shrink-0 rounded-md border border-border px-2 text-[11.5px] text-muted-foreground transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-50"
                      >
                        {t("生成简报")}
                      </button>
                    </div>
                  </>
                )}

                <div className="mt-1.5 border-t border-border pt-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] font-medium text-foreground/80">
                      {t("我创建的链接")}
                    </span>
                    {shareLinksLoading && (
                      <span className="text-[11px] text-muted-foreground">{t("加载中")}</span>
                    )}
                  </div>
                  {shareLinksError ? (
                    <p className="mt-1 text-[11px] text-negative-text">{shareLinksError}</p>
                  ) : shareLinks.length === 0 ? (
                    <p className="mt-1 text-[11px] text-muted-foreground">{t("还没有分享链接")}</p>
                  ) : (
                    <div className="mt-1 space-y-1">
                      {shareLinks.map((link) => {
                        const status = shareLinkStatus(link);
                        return (
                          <div
                            key={link.id}
                            className="flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1"
                          >
                            <span className="min-w-0 flex-1 truncate text-[12px] text-foreground/85">
                              {link.title || link.resourceType}
                            </span>
                            <span
                              className={`shrink-0 text-[11px] ${
                                status === "active" ? "text-positive-text" : "text-muted-foreground"
                              }`}
                            >
                              {status === "active"
                                ? t("有效")
                                : status === "revoked"
                                  ? t("已撤销")
                                  : t("已过期")}
                            </span>
                            {status === "active" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void regenerateShareLink(link)}
                                  disabled={shareBusyId === link.id}
                                  className="shrink-0 rounded px-1 text-[11px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:opacity-50"
                                >
                                  {t("重新生成")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void revokeShareLink(link.id)}
                                  disabled={shareBusyId === link.id}
                                  className="shrink-0 rounded px-1 text-[11px] text-negative-text transition-colors hover:bg-hover disabled:opacity-50"
                                >
                                  {t("撤销")}
                                </button>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                    {t("出于安全，旧链接无法再次显示；重新生成会得到新链接")}
                  </p>
                </div>
              </div>
            )}

            {addBoxOpen && (
              <div ref={addBoxRef} className="border-b border-border bg-muted/30">
                <div className="flex items-center gap-1 px-2 py-1.5">
                <input
                  autoFocus
                  value={addSymbolInput}
                  onChange={(event) => {
                    setAddSymbolInput(event.target.value.toUpperCase());
                    setAddSymbolError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setAddActiveIndex((prev) => Math.min(prev + 1, addResults.length - 1));
                      return;
                    }
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setAddActiveIndex((prev) => Math.max(prev - 1, -1));
                      return;
                    }
                    if (event.key === "Enter") {
                      if (addActiveIndex >= 0 && addResults[addActiveIndex]) {
                        submitAdd(addResults[addActiveIndex].symbol);
                      } else {
                        submitAdd();
                      }
                    }
                  }}
                  maxLength={12}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder={t("股票代码，如 AAPL")}
                  aria-label={t("输入股票代码")}
                  className="h-7 min-w-0 flex-1 rounded-md border border-border bg-card px-1.5 text-[12.5px] uppercase tracking-wide outline-none placeholder:normal-case placeholder:tracking-normal focus:border-accent/60"
                />
                <select
                  value={addSymbolGroup ?? ""}
                  onChange={(event) => setAddSymbolGroup(event.target.value || null)}
                  aria-label={t("选择分组")}
                  title={t("加入哪个分组")}
                  className="h-7 max-w-[104px] shrink-0 rounded-md border border-border bg-card px-1 text-[12.5px] text-foreground outline-none focus:border-accent/60"
                >
                  <option value="">{t("未分组")}</option>
                  {groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => submitAdd()}
                  className="h-7 shrink-0 rounded-md bg-foreground px-2 text-[12.5px] font-medium text-background transition-opacity hover:opacity-90"
                >
                  {t("添加")}
                </button>
                </div>

                {addSymbolError && (
                  <p className="px-2 pb-1 text-[12px] leading-4 text-negative-text">
                    {addSymbolError}
                  </p>
                )}

                {addSymbolInput.trim().length > 0 && (
                  <div
                    className="scroll-thin max-h-[200px] overflow-y-auto border-t border-border bg-card"
                    aria-label={t("搜索结果")}
                  >
                    {addSuggestions.length > 0 ? (
                      addSuggestions.map((item, index) => {
                        const inList = watchlist.includes(item.symbol);
                        const memberGroup = inList ? groupNameOf(item.symbol) ?? "未分组" : null;

                        return (
                          <button
                            key={`${item.symbol}-${index}`}
                            type="button"
                            onClick={() => submitAdd(item.symbol)}
                            onMouseEnter={() => setAddActiveIndex(index)}
                            className={`flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors ${
                              addActiveIndex === index ? "bg-muted" : "hover:bg-hover"
                            }`}
                          >
                            <span className="w-[50px] shrink-0 truncate text-[12.5px] font-medium text-foreground">
                              {item.symbol}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[12px] leading-4 text-foreground/85">
                                {item.name}
                              </span>
                              <span className="block truncate text-[11px] leading-4 text-muted-foreground">
                                {item.exchange} · {item.type}
                              </span>
                            </span>
                            <span
                              className={`max-w-[92px] shrink-0 truncate rounded border px-1 text-[11px] leading-4 ${
                                inList
                                  ? "border-positive/40 bg-positive-soft text-positive-text"
                                  : "border-border text-muted-foreground"
                              }`}
                              title={inList ? `${t("已在自选股")}（${memberGroup}）` : t("点击加入自选股")}
                            >
                              {inList ? `已在 · ${memberGroup}` : "加入"}
                            </span>
                          </button>
                        );
                      })
                    ) : addSearchLoading ? (
                      <p className="px-2 py-1.5 text-[12px] text-muted-foreground">{t("搜索中")}…</p>
                    ) : (
                      <p className="px-2 py-1.5 text-[12px] leading-4 text-muted-foreground">
                        {addSearchError ?? "没有搜到匹配的公司，可检查代码拼写后按回车直接添加"}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {creatingGroup && (
              <div
                ref={newGroupRef}
                className="hidden items-center gap-1 border-b border-border px-2 py-1.5 lg:flex"
              >
                <input
                  autoFocus
                  value={newGroupName}
                  maxLength={MAX_GROUP_NAME}
                  onChange={(event) => setNewGroupName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      const message = createGroupAndAssign(newGroupName);
                      if (message) notify(t("分组"), message);
                    }
                    if (event.key === "Escape") setCreatingGroup(false);
                  }}
                  placeholder={t("分组名称，如 科技 / 指数")}
                  aria-label={t("新分组名称")}
                  className="h-6 min-w-0 flex-1 rounded-md border border-border bg-card px-1.5 text-[12.5px] outline-none focus:border-accent/60"
                />
                <button
                  type="button"
                  onClick={() => {
                    const message = createGroupAndAssign(newGroupName);
                    if (message) notify(t("分组"), message);
                  }}
                  className="h-6 shrink-0 rounded-md bg-foreground px-2 text-[12px] font-medium text-background"
                >
                  {t("创建")}
                </button>
              </div>
            )}

            <div
              ref={watchlistListRef}
              className={`scroll-thin flex gap-1 p-2 md:min-h-0 md:flex-1 md:flex-col md:overflow-y-auto ${
                watchlistStacked ? "max-h-[62vh] flex-col overflow-y-auto" : "overflow-x-auto"
              }`}
              aria-label={t("自选股列表（可拖动排序）")}
            >
              {watchlistSections.map((section) => {
                const collapsed = Boolean(collapsedGroups[section.id]);
                const isGroupDropTarget = drag?.headerGroupId === section.id;

                return (
                  <div
                    key={section.id}
                    className={`${watchlistStacked ? "flex flex-col gap-1" : "contents"} md:flex md:shrink-0 md:flex-col md:gap-1`}
                  >
                    {hasGroups && (
                      <div
                        data-watchlist-group={section.id}
                        className={`${watchlistStacked ? "flex" : "hidden"} items-center gap-1 rounded-md px-1.5 py-1 md:flex ${
                          isGroupDropTarget ? "bg-accent-soft/50 ring-1 ring-accent/30" : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleGroupCollapsed(section.id)}
                          aria-expanded={!collapsed}
                          title={collapsed ? "展开分组" : "收起分组"}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                        >
                          <svg
                            width="9"
                            height="9"
                            viewBox="0 0 24 24"
                            fill="none"
                            aria-hidden="true"
                            className={`shrink-0 text-muted-foreground transition-transform ${
                              collapsed ? "-rotate-90" : ""
                            }`}
                          >
                            <path
                              d="m6 9 6 6 6-6"
                              stroke="currentColor"
                              strokeWidth="2.4"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          <span className="truncate text-[12px] font-medium text-foreground/80">
                            {section.name}
                          </span>
                          <span className="num shrink-0 rounded-full bg-muted px-1 text-[11px] leading-4 text-muted-foreground">
                            {section.symbols.length}
                          </span>
                        </button>

                        {section.id !== UNGROUPED_ID && (
                          <div
                            className="relative"
                            ref={groupMenu === section.id ? groupMenuRef : undefined}
                          >
                            <button
                              type="button"
                              onClick={(event) => {
                                const rect = event.currentTarget.getBoundingClientRect();
                                setMenuAnchor({
                                  left: rect.left,
                                  right: rect.right,
                                  top: rect.top,
                                  bottom: rect.bottom,
                                });
                                setGroupMenu((prev) => (prev === section.id ? null : section.id));
                                setRenamingGroup(null);
                              }}
                              disabled={Boolean(drag?.symbol)}
                              aria-label={`${section.name} 分组操作`}
                              title={t("分组操作")}
                              className="flex h-5 w-5 items-center justify-center rounded text-[13px] leading-none text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:opacity-40"
                            >
                              ⋯
                            </button>

                            {groupMenu === section.id && (
                              <div
                                className="z-50 w-[150px] rounded-lg border border-border bg-popover p-1 shadow-[var(--shadow-pop)]"
                                style={
                                  menuAnchor
                                    ? {
                                        position: "fixed",
                                        top:
                                          menuAnchor.bottom + 160 >
                                          (typeof window !== "undefined" ? window.innerHeight : 640)
                                            ? Math.max(menuAnchor.top - 164, 8)
                                            : menuAnchor.bottom + 6,
                                        left: Math.min(
                                          Math.max(menuAnchor.right - 150, 8),
                                          Math.max(
                                            (typeof window !== "undefined" ? window.innerWidth : 360) -
                                              158,
                                            8,
                                          ),
                                        ),
                                      }
                                    : undefined
                                }
                              >
                                {renamingGroup === section.id ? (
                                  <input
                                    autoFocus
                                    defaultValue={section.name}
                                    maxLength={MAX_GROUP_NAME}
                                    aria-label={t("重命名分组")}
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter") {
                                        const message = renameGroupTo(
                                          section.id,
                                          event.currentTarget.value,
                                        );
                                        if (message) notify(t("分组"), message);
                                      }
                                      if (event.key === "Escape") setRenamingGroup(null);
                                    }}
                                    onBlur={() => setRenamingGroup(null)}
                                    className="h-6 w-full rounded-md border border-border bg-card px-1.5 text-[12.5px] outline-none focus:border-accent/60"
                                  />
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setRenamingGroup(section.id)}
                                      className="flex w-full items-center rounded-md px-1.5 py-1 text-left text-[12.5px] text-foreground/85 transition-colors hover:bg-hover"
                                    >
                                      {t("重命名")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => deleteGroup(section.id)}
                                      className="flex w-full items-center rounded-md px-1.5 py-1 text-left text-[12.5px] text-negative-text transition-colors hover:bg-negative-soft"
                                    >
                                      {t("删除分组")}
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {(!hasGroups || !collapsed) &&
                      section.symbols.map((symbol) => {
                        const item = quotes[symbol];
                        const up = (item?.changePercent ?? 0) >= 0;
                        const isDragging = drag?.symbol === symbol;
                        const isDropTarget =
                          drag?.targetSymbol === symbol && drag.symbol !== symbol;
                        const groupName = groupNameOf(symbol);

                        return (
                          <div
                            key={symbol}
                            data-watchlist-item
                            data-symbol={symbol}
                            onPointerDown={(event) => handleItemPointerDown(event, symbol)}
                            onPointerMove={handleItemPointerMove}
                            onPointerUp={(event) => finishDrag(event, true)}
                            onPointerCancel={(event) => finishDrag(event, false)}
                            className={`group relative shrink-0 select-none rounded-lg border transition-colors md:w-auto ${watchlistStacked ? "w-auto" : "w-[252px]"} ${
                              isDragging
                                ? "z-10 cursor-grabbing border-accent/50 bg-card opacity-70 shadow-[var(--shadow-pop)]"
                                : `cursor-grab ${
                                    selected === symbol
                                      ? "border-border bg-muted"
                                      : "border-transparent hover:bg-hover"
                                  }`
                            } ${isDropTarget ? "border-accent/40 bg-accent-soft/30" : ""}`}
                          >
                            <span
                              className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-muted-foreground/60 opacity-0 transition-opacity group-hover:opacity-100"
                              aria-hidden="true"
                            >
                              <svg width="9" height="14" viewBox="0 0 10 16" fill="currentColor">
                                <circle cx="3" cy="4" r="1.1" />
                                <circle cx="7" cy="4" r="1.1" />
                                <circle cx="3" cy="8" r="1.1" />
                                <circle cx="7" cy="8" r="1.1" />
                                <circle cx="3" cy="12" r="1.1" />
                                <circle cx="7" cy="12" r="1.1" />
                              </svg>
                            </span>

                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                // 拖拽松手后的 click 不应该切换选中
                                if (suppressClickRef.current) {
                                  suppressClickRef.current = false;
                                  return;
                                }
                                setSelected(symbol);
                                scrollToChartOnMobile();
                              }}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault();
                                  setSelected(symbol);
                                  scrollToChartOnMobile();
                                }
                              }}
                              className="flex w-full cursor-pointer items-center gap-2 py-2 pl-4 pr-2.5 text-left"
                              aria-label={`查看 ${symbol} 行情`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[14px] font-medium leading-4">{symbol}</span>
                                  {item?.session && isExtendedSession(item.session) && (
                                    <SessionBadge session={item.session} size="xs" />
                                  )}
                                  <button
                                    type="button"
                                    onPointerDown={(event) => event.stopPropagation()}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      const rect = event.currentTarget.getBoundingClientRect();
                                      setGroupAnchor({
                                        left: rect.left,
                                        right: rect.right,
                                        top: rect.top,
                                        bottom: rect.bottom,
                                      });
                                      setGroupPicker((prev) => (prev === symbol ? null : symbol));
                                    }}
                                    aria-label={`${symbol} 分组`}
                                    title={groupName ? `分组：${groupName}` : "设置分组"}
                                    className="shrink-0 rounded-sm text-muted-foreground transition-colors hover:text-foreground"
                                  >
                                    {groupName ? (
                                      <span className="block max-w-[56px] truncate rounded-sm bg-muted px-1 text-[11px] leading-4 transition-colors hover:bg-accent-soft hover:text-accent">
                                        {groupName}
                                      </span>
                                    ) : (
                                      <svg
                                        width="10"
                                        height="10"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        aria-hidden="true"
                                        className="opacity-0 transition-opacity group-hover:opacity-70"
                                      >
                                        <path
                                          d="M20 12.5 12.5 20a2.1 2.1 0 0 1-3 0L4 14.5V4h10.5L20 9.5a2.1 2.1 0 0 1 0 3Z"
                                          stroke="currentColor"
                                          strokeWidth="1.7"
                                          strokeLinejoin="round"
                                        />
                                        <circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" />
                                      </svg>
                                    )}
                                  </button>
                                  {item?.estimated && (
                                    <span
                                      className="h-1 w-1 rounded-full bg-amber-500"
                                      title={t("AI 估算报价")}
                                    />
                                  )}
                                </div>
                                <p className="mt-0.5 truncate text-[12.5px] leading-4 text-muted-foreground">
                                  {item?.name ?? (quotesLoading ? t("加载中") : t("暂无数据"))}
                                </p>
                              </div>

                              <Sparkline
                                data={item?.sparkline ?? []}
                                positive={up}
                                className="h-6 w-12 shrink-0"
                              />

                              <div className="w-[76px] shrink-0 text-right">
                                <p className="num text-[13.5px] leading-4">
                                  {item ? formatPrice(item.price, item.currency) : "--"}
                                </p>
                                <p
                                  className={`num mt-0.5 text-[12.5px] leading-4 ${
                                    up ? "text-positive-text" : "text-negative-text"
                                  }`}
                                >
                                  {formatPercent(item?.changePercent)}
                                </p>
                              </div>
                            </div>

                            {groupPicker === symbol && (
                              <GroupPicker
                                symbol={symbol}
                                groups={groups}
                                currentGroupId={groupMap[symbol] ?? null}
                                onAssign={assignGroup}
                                onCreateGroup={(name) => createGroupAndAssign(name, symbol)}
                                onClose={() => setGroupPicker(null)}
                                anchor={groupAnchor}
                              />
                            )}

                            {watchlist.length > 1 && (
                              <button
                                type="button"
                                onPointerDown={(event) => event.stopPropagation()}
                                onClick={() => removeSymbol(symbol)}
                                className="absolute -right-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full border border-border bg-card text-[11.5px] leading-none text-muted-foreground shadow-sm transition-colors hover:border-negative/40 hover:text-negative-text group-hover:flex"
                                title={`从自选股移除 ${symbol}`}
                                aria-label={`移除 ${symbol}`}
                              >
                                ×
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </div>

            {hasGroups && <GroupSummary sections={watchlistSections} quotes={quotes} />}

            <div className="mt-auto hidden items-center justify-between border-t border-border px-4 py-2 text-[12px] text-muted-foreground lg:flex">
              <span className="truncate">
                {sortMode === "manual" ? "Yahoo / Nasdaq" : t(`按${sortWatchlistLabel(sortMode)}`)}
              </span>
              <span className="num">{lastUpdateLabel ?? "--"}</span>
            </div>
          </aside>

          <section className="min-w-0 space-y-4">
            {quotesError && (
              <div className="flex items-center gap-3 rounded-xl border border-negative/25 bg-negative-soft px-3 py-2 text-[13px] text-negative-text">
                <span className="flex-1">{t("行情加载失败")}：{quotesError}</span>
                <button
                  type="button"
                  onClick={() => void loadQuotes()}
                  className="rounded-md border border-negative/30 px-2 py-1 text-[12.5px] transition-colors hover:bg-negative/10"
                >
                  {t("重试")}
                </button>
              </div>
            )}

            <div
              id="chart"
              className={`scroll-mt-16 ${
                focusMode ? "fixed inset-0 z-[60] overflow-y-auto bg-background p-3 sm:p-4" : ""
              }`}
            >
              {focusMode && (
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[14px] font-medium">
                    {selected} · {t(RANGE_CONFIG[range].label)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFocusMode(false)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-border bg-card px-2 text-[12.5px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                  >
                    {t("退出专注")}
                  </button>
                </div>
              )}
            <article className="tech-card">
              <div className="p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[20px] font-medium leading-6 tracking-tight">
                        {selected}
                      </h2>
                      {quote?.exchange && (
                        <span className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11.5px] leading-4 text-muted-foreground">
                          {quote.exchange}
                        </span>
                      )}
                      <SessionBadge
                        session={quote?.session}
                        marketTime={quote?.marketTime}
                        volume={quote?.extended?.volume}
                        detailed
                        size="xs"
                      />
                      {quote?.estimated && (
                        <span
                          className="rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11.5px] leading-4 text-amber-600 dark:text-amber-400"
                          title={t("Yahoo / Nasdaq 暂不可用，此报价由 AI 估算，仅供参考")}
                        >
                          {t("AI 估算")}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          inWatchlist ? removeSymbol(selected) : addSymbol(selected)
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11.5px] leading-4 transition-colors ${
                          inWatchlist
                            ? "border-border text-muted-foreground hover:bg-hover hover:text-foreground"
                            : "border-accent/30 bg-accent-soft text-accent hover:border-accent/50"
                        }`}
                        title={inWatchlist ? t("从自选股移除") : t("加入自选股")}
                      >
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill={inWatchlist ? "currentColor" : "none"}
                          aria-hidden="true"
                        >
                          <path
                            d="m12 3.5 2.6 5.3 5.9.9-4.3 4.2 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.2 5.9-.9L12 3.5Z"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinejoin="round"
                          />
                        </svg>
                        {inWatchlist ? t("已自选") : t("加自选")}
                      </button>
                    </div>
                    <p className="mt-1 max-w-[320px] truncate text-[13px] text-muted-foreground sm:max-w-md">
                      {quote?.name ?? "—"}
                    </p>
                  </div>

                  <div className="text-right">
                    <div className="num text-[28px] font-medium leading-none tracking-tight">
                      {quote ? formatPrice(quote.price, quote.currency) : "--"}
                    </div>
                    <div
                      className={`num mt-2 inline-flex items-center gap-1 text-[14px] ${
                        positive ? "text-positive-text" : "text-negative-text"
                      }`}
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d={positive ? "M7 17 17 7M17 7H8M17 7v9" : "M7 7l10 10M17 17H8M17 17V8"}
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      {(quote?.change ?? 0) > 0 ? "+" : ""}
                      {formatPrice(quote?.change, quote?.currency)}
                      <span className="opacity-75">（{formatPercent(quote?.changePercent)}）</span>
                    </div>
                    <p className="mt-1.5 text-[12px] text-muted-foreground">
                      美东{" "}
                      {quote?.marketTime
                        ? formatTimeInZone(quote.marketTime, "America/New_York", {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "--"}{" "}
                      · {quote ? t(SOURCE_LABEL[quote.source]) : "—"}
                      {stale ? " · 缓存" : ""}
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
                    {RANGE_KEYS.map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setRange(key)}
                        aria-pressed={range === key}
                        className={`h-7 rounded-md px-2.5 text-[13px] transition-colors ${
                          range === key
                            ? "bg-card font-medium text-foreground shadow-sm dark:bg-overlay dark:shadow-none"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {t(RANGE_CONFIG[key].label)}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <div
                      className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
                      role="group"
                      aria-label={t("图表类型")}
                    >
                      {CHART_MODES.map((option) => (
                        <button
                          key={option.key}
                          type="button"
                          onClick={() => setChartMode(option.key)}
                          aria-pressed={chartMode === option.key}
                          title={t(option.title)}
                          className={`h-6 rounded-md px-1.5 text-[12.5px] transition-colors ${
                            chartMode === option.key
                              ? "bg-card font-medium text-foreground shadow-sm dark:bg-overlay dark:shadow-none"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {t(option.label)}
                        </button>
                      ))}
                    </div>
                    <IntervalSelect range={range} value={interval} onChange={selectInterval} />
                    <IndicatorControls configs={indicators} onChange={setIndicators} />
                    <PriceAlerts
                      symbol={selected}
                      currency={currency}
                      currentPrice={quote?.price ?? null}
                      alerts={alerts}
                      notificationState={notificationState}
                      onCreate={addAlert}
                      onRemove={removeAlert}
                      onReenable={reenableAlert}
                      onRequestPermission={requestNotificationPermission}
                    />
                    <div className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
                      <button
                        type="button"
                        onClick={() => chartZoomRef.current?.zoomOut()}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-[14px] leading-none text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-40"
                        aria-label={t("缩小")}
                        title={t("缩小")}
                        disabled={!chart}
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() => chartZoomRef.current?.zoomIn()}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-[14px] leading-none text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-40"
                        aria-label={t("放大")}
                        title={t("放大")}
                        disabled={!chart}
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFocusMode((prev) => !prev)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                      aria-label={focusMode ? t("退出专注") : t("专注模式")}
                      title={focusMode ? t("退出专注") : t("专注模式（铺满屏幕看图）")}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        {focusMode ? (
                          <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        ) : (
                          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        )}
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={exportCsv}
                      disabled={!chart}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                      aria-label={t("导出 CSV")}
                      title={t("导出当前图表数据（CSV）")}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M12 3v11m0 0 4-4m-4 4-4-4M5 17.5V20h14v-2.5"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  </div>
                </div>

                {indicatorWarning && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-amber-500/25 bg-amber-500/[0.07] px-2.5 py-1.5 text-[12px] leading-4 text-amber-700 dark:text-amber-300">
                    <span className="flex-1">
                      {t(`当前周期仅 ${indicatorWarning.available} 个数据点，${indicatorWarning.label}数据点才能完整计算。`)}
                    </span>
                    {indicatorWarning.suggest && (
                      <button
                        type="button"
                        onClick={() => setRange(indicatorWarning.suggest as RangeKey)}
                        className="rounded border border-amber-500/30 px-1.5 py-0.5 text-[11.5px] transition-colors hover:bg-amber-500/10"
                      >
                        {t("切换到")} {t(RANGE_CONFIG[indicatorWarning.suggest].label)}
                      </button>
                    )}
                  </div>
                )}

                <p className="mt-2 text-[11.5px] leading-4 text-muted-foreground md:hidden">
                  {t("手势：双指捏合缩放/左右平移 · 单指长按后左右滑查看单根 K 线 · 双击复位")}
                </p>

                <div className="mt-3">
                  {chartError ? (
                    <div className="flex h-[260px] flex-col items-center justify-center gap-2.5 sm:h-[340px] lg:h-[440px] 2xl:h-[480px]">
                      <p className="max-w-md px-4 text-center text-[13px] leading-5 text-muted-foreground">
                        {chartError}
                      </p>
                      {selectedIsCrossAsset && (
                        <p className="max-w-md px-4 text-center text-[12px] leading-4 text-muted-foreground/80">
                          {t("跨资产（指数 / 期货 / 加密）的走势仅 Yahoo Finance 提供，遇到限流稍后重试即可")}
                        </p>
                      )}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void loadChart(selected, range, interval)}
                          className="h-8 rounded-lg bg-foreground px-3 text-[13px] font-medium text-background transition-opacity hover:opacity-90"
                        >
                          {t("重新加载")}
                        </button>
                        {(range === "1D" || range === "5D") && (
                          <button
                            type="button"
                            onClick={() => setRange("1M")}
                            className="h-8 rounded-lg border border-border px-3 text-[13px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                          >
                            {t("切换到 1 个月")}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : chart ? (
                    <PriceChart
                      points={chart.points}
                      range={range}
                      timezone={chart.timezone}
                      currency={chart.currency}
                      positive={positive}
                      reference={
                        range === "1D" || range === "5D" ? chart.meta.previousClose : null
                      }
                      interval={interval}
                      overlays={indicatorData.overlays}
                      panes={indicatorData.panes}
                      mode={chartMode}
                      alertLines={chartAlertLines}
                      sessions={chart.sessions}
                      heightClass={focusMode ? "[--chart-h:calc(100vh_-_300px)]" : undefined}
                      zoomApiRef={chartZoomRef}
                    />
                  ) : (
                    <div className="skeleton h-[260px] w-full rounded-lg sm:h-[340px] lg:h-[440px] 2xl:h-[480px]" />
                  )}
                </div>

              </div>

              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-b-xl border-t border-border bg-border sm:grid-cols-4">
                {stats.map((stat) => (
                  <div key={stat.label} className="bg-card px-4 py-3">
                    <p className="text-[12px] text-muted-foreground">{t(stat.label)}</p>
                    <p
                      className={`num mt-1 truncate text-[13.5px] ${
                        stat.tone === "up"
                          ? "text-positive-text"
                          : stat.tone === "down"
                            ? "text-negative-text"
                            : "text-foreground"
                      }`}
                    >
                      {stat.value}
                    </p>
                  </div>
                ))}
              </div>
            </article>
            </div>

            {technicalSummary && (
              <TechnicalSummaryCard summary={technicalSummary} range={range} interval={interval} />
            )}

            <FundamentalsCard
              symbol={selected}
              price={quote?.price ?? null}
              currency={currency}
              data={fundamentals}
              loading={fundamentalsLoading}
              error={fundamentalsError}
              onRetry={() => void loadFundamentals(selected)}
            />

            {aiEnabled && (
            <div id="insight" className="scroll-mt-20">
              <InsightPanel
                symbol={selected}
                range={range}
                enabled={aiEnabled}
                onRequest={requestInsight}
                data={insight}
                loading={insightLoading}
                error={insightError}
              />
            </div>
            )}


          </section>

          <aside
            id="panorama"
            className="min-w-0 scroll-mt-20 space-y-4 md:col-span-2 xl:col-span-1"
            aria-label={t("市场全景")}
          >
            <CrossAssetPanel
              quotes={crossQuotes}
              loading={marketsLoading}
              selected={selected}
              onSelect={selectFromPanel}
            />
            <SectorHeatmap
              quotes={sectorQuotes}
              loading={marketsLoading}
              selected={selected}
              onSelect={selectFromPanel}
            />
            <FearGreedCard autoRefresh={autoRefresh} />
            {marketsError && (
              <button
                type="button"
                onClick={() => void loadMarkets()}
                className="w-full rounded-lg border border-border tech-tile px-3 py-2 text-left text-[12px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
              >
                市场面板加载失败：{marketsError}（点击重试）
              </button>
            )}
          </aside>
        </div>

      </main>

      <SiteFooter />

      <AlertToasts items={toasts} onDismiss={dismissToast} />

    </div>
  );
}
