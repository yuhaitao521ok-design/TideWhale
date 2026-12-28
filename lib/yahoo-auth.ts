/**
 * Yahoo Finance 的 crumb 授权：先访问 https://fc.yahoo.com 拿 A3 Cookie，
 * 再用它换 crumb。`quoteSummary` 与 `v7/finance/quote` 都需要它。
 * 结果在进程内缓存 30 分钟，并通过 lib/edge-cache.ts 给其他 Worker 实例共用；被子类模块共用（基本面 / 盘前盘后报价）。
 */

import { readEdge, writeEdge } from "@/lib/edge-cache";
import { shareInflight, type InflightEntry } from "@/lib/shared-inflight";

const HOSTS = ["https://query2.finance.yahoo.com", "https://query1.finance.yahoo.com"];
const CRUMB_TTL_MS = 30 * 60 * 1000;
/** 换 crumb 被限流后暂停的时间：继续换只会让限流更久 */
const AUTH_BLOCK_MS = 5 * 60 * 1000;

export const YAHOO_BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://finance.yahoo.com/",
};

export interface YahooAuth {
  cookie: string;
  crumb: string;
}

let authCache: (YahooAuth & { expiresAt: number }) | null = null;
let authBlockedUntil = 0;
/** 已被 Yahoo 拒绝的 crumb：共享缓存里还是它时不再使用 */
let rejectedCrumb: string | null = null;
const EDGE_AUTH_KEY = "yahoo-auth";
const authInflight = new Map<string, InflightEntry>();

export function yahooHosts(): string[] {
  return HOSTS;
}

async function fetchYahooAuth(): Promise<YahooAuth> {
  const cookieResponse = await yahooFetch("https://fc.yahoo.com", {
    headers: { "User-Agent": YAHOO_BROWSER_HEADERS["User-Agent"], Accept: "*/*" },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });

  const setCookie =
    typeof cookieResponse.headers.getSetCookie === "function"
      ? cookieResponse.headers.getSetCookie().join("; ")
      : cookieResponse.headers.get("set-cookie") ?? "";
  const match = /A3=([^;]+)/.exec(setCookie);
  if (!match) throw new Error("Yahoo 没有下发授权 Cookie");

  const cookie = `A3=${match[1]}`;
  const crumbResponse = await yahooFetch("https://query1.finance.yahoo.com/v1/test/getcrumb", {
    headers: { ...YAHOO_BROWSER_HEADERS, Cookie: cookie },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (crumbResponse.status === 429) authBlockedUntil = Date.now() + AUTH_BLOCK_MS;
  if (!crumbResponse.ok) throw new Error(`Yahoo crumb 获取失败（${crumbResponse.status}）`);

  const crumb = (await crumbResponse.text()).trim();
  if (!crumb || crumb.length > 32 || crumb.includes("<")) {
    throw new Error("Yahoo crumb 无效");
  }

  return { cookie, crumb };
}

/** 换 crumb 刚被限流，暂时不要再请求需要授权的接口 */
export function yahooAuthBlocked(): boolean {
  return Date.now() < authBlockedUntil;
}

export async function yahooAuth(): Promise<YahooAuth> {
  if (authCache && Date.now() < authCache.expiresAt) {
    return { cookie: authCache.cookie, crumb: authCache.crumb };
  }
  return shareInflight(authInflight, "auth", async () => {
    const shared = await readEdge<YahooAuth & { expiresAt: number }>(EDGE_AUTH_KEY);
    if (shared && Date.now() < shared.expiresAt && shared.crumb !== rejectedCrumb) {
      authCache = shared;
      return { cookie: shared.cookie, crumb: shared.crumb };
    }
    if (yahooAuthBlocked()) throw new Error("Yahoo 授权限流冷却中");
    const auth = await fetchYahooAuth();
    authCache = { ...auth, expiresAt: Date.now() + CRUMB_TTL_MS };
    await writeEdge(EDGE_AUTH_KEY, authCache, CRUMB_TTL_MS / 1000);
    return auth;
  });
}

/** 授权失效（401/403）时清掉缓存，下次重新握手 */
export function resetYahooAuth() {
  rejectedCrumb = authCache?.crumb ?? null;
  authCache = null;
  authBlockedUntil = 0;
}

/* -------------------------------------------------------------------------- */
/*                            请求节流（防 429）                               */
/* -------------------------------------------------------------------------- */

/**
 * Yahoo 对同一 IP 的突发请求很敏感（一次页面加载会同时打 spark / v7 / chart /
 * quoteSummary），因此这里做一个全局并发闸门 + 最小间隔，把请求排队发出。
 *
 * 名额会过期，排队也有上限：Workers 取消请求时不会执行 finally，名额可能永远不归还；
 * 等待也只用自己的定时器，不依赖别的请求来唤醒。
 */
const MAX_CONCURRENT = 2;
const MIN_INTERVAL_MS = 150;

const SLOT_LEASE_MS = 12_000;
const MAX_QUEUE_MS = 3_000;
const QUEUE_POLL_MS = 50;

const activeSlots = new Map<symbol, number>();
let nextStartAt = 0;

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function acquireSlot(): Promise<symbol> {
  const queuedAt = Date.now();
  for (;;) {
    const now = Date.now();
    for (const [slot, startedAt] of activeSlots) {
      if (now - startedAt > SLOT_LEASE_MS) activeSlots.delete(slot);
    }
    if (activeSlots.size < MAX_CONCURRENT || now - queuedAt >= MAX_QUEUE_MS) {
      const slot = Symbol("yahoo-slot");
      activeSlots.set(slot, now);
      return slot;
    }
    await delay(QUEUE_POLL_MS);
  }
}

/** 所有 Yahoo 请求都走这里：限制并发并保持最小间隔 */
export async function yahooFetch(input: string, init?: RequestInit): Promise<Response> {
  const slot = await acquireSlot();
  try {
    const startAt = Math.max(Date.now(), nextStartAt);
    nextStartAt = startAt + MIN_INTERVAL_MS;
    const wait = startAt - Date.now();
    if (wait > 0) await delay(wait);
    return await fetch(input, init);
  } finally {
    activeSlots.delete(slot);
  }
}
