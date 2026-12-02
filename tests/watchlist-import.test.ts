import { test } from "node:test";
import assert from "node:assert/strict";

import {
  WATCHLIST_STORAGE_KEY,
  fetchCloudWatchlistSymbols,
  loadWatchlistSymbols,
  mergeSymbols,
  normalizeWatchlistSymbol,
  parseWatchlistSymbols,
  readLocalWatchlistSymbols,
  sanitizeSymbols,
} from "@/lib/watchlist-import";

function createStorage(entries: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(entries));
  return {
    store,
    storage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("自选股导入：代码归一化与研究页同一套规则", () => {
  assert.equal(normalizeWatchlistSymbol(" aapl "), "AAPL");
  assert.equal(normalizeWatchlistSymbol("brk.b"), "BRK.B");
  assert.equal(normalizeWatchlistSymbol("^GSPC"), ""); // 指数代码研究页不支持
  assert.equal(normalizeWatchlistSymbol(""), "");
  assert.equal(normalizeWatchlistSymbol(null), "");
  assert.equal(normalizeWatchlistSymbol(42), "");

  assert.deepEqual(sanitizeSymbols(["aapl", "AAPL", " msFT ", "^vix", 5]), ["AAPL", "MSFT"]);
  assert.deepEqual(sanitizeSymbols(["A", "B", "C"], 2), ["A", "B"]);
  assert.deepEqual(sanitizeSymbols("AAPL"), []);
});

test("自选股导入：解析 localStorage 里的数组，损坏数据不炸", () => {
  assert.deepEqual(parseWatchlistSymbols(JSON.stringify(["aapl", "msft"])), ["AAPL", "MSFT"]);
  assert.deepEqual(parseWatchlistSymbols(null), []);
  assert.deepEqual(parseWatchlistSymbols("{oops"), []);
  assert.deepEqual(parseWatchlistSymbols(JSON.stringify({ a: 1 })), []);
  assert.deepEqual(parseWatchlistSymbols(JSON.stringify(["AAPL", "MSFT"]), 1), ["AAPL"]);
});

test("自选股导入：本地读取优先用账号副本，其次共享 key", () => {
  const scoped = "data-insider:user:u1:watchlist:v1";

  const both = createStorage({
    [scoped]: JSON.stringify(["TSLA"]),
    [WATCHLIST_STORAGE_KEY]: JSON.stringify(["AAPL"]),
  });
  assert.deepEqual(readLocalWatchlistSymbols("u1", both.storage), ["TSLA"]);

  const sharedOnly = createStorage({ [WATCHLIST_STORAGE_KEY]: JSON.stringify(["AAPL", "MSFT"]) });
  assert.deepEqual(readLocalWatchlistSymbols("u1", sharedOnly.storage), ["AAPL", "MSFT"]);

  // 游客只读共享 key
  assert.deepEqual(readLocalWatchlistSymbols(null, sharedOnly.storage), ["AAPL", "MSFT"]);
  // 游客的 scoped 不参与
  assert.deepEqual(readLocalWatchlistSymbols(null, both.storage), ["AAPL"]);

  assert.deepEqual(readLocalWatchlistSymbols("u1", null), []);
  assert.deepEqual(
    readLocalWatchlistSymbols("u1", {
      getItem: () => {
        throw new Error("blocked");
      },
    }),
    [],
  );
});

test("自选股导入：云端返回按 sortOrder 还原顺序，异常都算空", async () => {
  const ok = await fetchCloudWatchlistSymbols(async () =>
    jsonResponse({
      watchlist: {
        workspaceId: "",
        watchlist: {
          id: "x",
          name: "默认",
          version: 1,
          items: [
            { symbol: "msft", sortOrder: 2 },
            { symbol: "aapl", sortOrder: 1 },
            { symbol: "^vix", sortOrder: 3 },
          ],
          groups: [],
        },
      },
    }),
  );
  assert.deepEqual(ok, ["AAPL", "MSFT"]);

  // 未登录 / 认证关闭 / 结构不对 / 抛异常
  assert.deepEqual(await fetchCloudWatchlistSymbols(async () => jsonResponse({}, 401)), []);
  assert.deepEqual(await fetchCloudWatchlistSymbols(async () => jsonResponse(null)), []);
  assert.deepEqual(
    await fetchCloudWatchlistSymbols(async () => {
      throw new Error("offline");
    }),
    [],
  );
});

test("自选股导入：本地优先，本地为空才走云端；游客不打接口", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonResponse({ watchlist: { watchlist: { items: [{ symbol: "NVDA", sortOrder: 1 }] } } });
  };

  const { storage } = createStorage({ [WATCHLIST_STORAGE_KEY]: JSON.stringify(["AAPL"]) });
  const local = await loadWatchlistSymbols("u1", { storage, fetchImpl });
  assert.deepEqual(local, { symbols: ["AAPL"], source: "local" });
  assert.equal(calls, 0);

  const empty = createStorage();
  const cloud = await loadWatchlistSymbols("u1", { storage: empty.storage, fetchImpl });
  assert.deepEqual(cloud, { symbols: ["NVDA"], source: "cloud" });
  assert.equal(calls, 1);

  // 游客：本地空 → none，且不发请求
  const guest = await loadWatchlistSymbols(null, { storage: empty.storage, fetchImpl });
  assert.deepEqual(guest, { symbols: [], source: "none" });
  assert.equal(calls, 1);
});

test("自选股导入：可按调用方规则放宽（回测库允许 ^GSPC / =F）", async () => {
  // 与 components/backtest/BacktestDashboard.tsx 的 normalizeLibrarySymbol 同规则
  const permissive = (value: unknown) => {
    if (typeof value !== "string") return "";
    const cleaned = value.trim().toUpperCase();
    return /^[A-Z0-9.^=-]{1,12}$/.test(cleaned) ? cleaned : "";
  };

  const { storage } = createStorage({
    [WATCHLIST_STORAGE_KEY]: JSON.stringify(["^gspc", "=f", "aapl"]),
  });

  assert.deepEqual(await loadWatchlistSymbols("u1", { storage, normalize: permissive }), {
    symbols: ["^GSPC", "=F", "AAPL"],
    source: "local",
  });

  // 默认规则（研究页）会把指数 / 期货代码丢掉
  assert.deepEqual((await loadWatchlistSymbols("u1", { storage })).symbols, ["AAPL"]);

  assert.deepEqual(mergeSymbols(["SPY"], ["^VIX"], 10, permissive), {
    next: ["SPY", "^VIX"],
    added: 1,
  });
  assert.deepEqual(mergeSymbols(["SPY"], ["^VIX"], 10), { next: ["SPY"], added: 0 });
});

test("自选股导入：合并进标的池时去重、保序、遵守上限", () => {
  const merged = mergeSymbols(["AAPL", "MSFT"], ["msft", "tsla", "^vix"], 10);
  assert.deepEqual(merged, { next: ["AAPL", "MSFT", "TSLA"], added: 1 });

  // 全都已在池里
  assert.deepEqual(mergeSymbols(["AAPL"], ["aapl"]), { next: ["AAPL"], added: 0 });

  // 上限：只补到 limit 为止
  assert.deepEqual(mergeSymbols(["AAPL"], ["MSFT", "TSLA", "NVDA"], 2), {
    next: ["AAPL", "MSFT"],
    added: 1,
  });

  // 允许 100 只时的整批导入
  const watchlist = Array.from({ length: 30 }, (_, i) => `SYM${i}`);
  assert.equal(mergeSymbols([], watchlist, 100).added, 30);
});
