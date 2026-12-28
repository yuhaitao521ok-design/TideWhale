import { test } from "node:test";
import assert from "node:assert/strict";

import {
  bucketByDay,
  collectAdminInsights,
  parseInsightRange,
  rankSymbols,
  summariseAiUsage,
} from "@/lib/admin-insights";
import { getAdminUserDetail, isUserId } from "@/lib/admin-user-detail";

const NOW = new Date("2026-12-28T06:00:00Z"); // 14:00 UTC+8
const USER = "c3b855bd-ba87-4f33-8151-ca571b1157fd";

async function withRest(
  handler: (url: string) => Response,
  run: (calls: string[]) => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const previous = [process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY];
  const calls: string[] = [];
  process.env.SUPABASE_URL = "https://db.example.test";
  process.env.SUPABASE_SECRET_KEY = "service-key";
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return handler(String(input));
  }) as typeof fetch;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = originalFetch;
    (["SUPABASE_URL", "SUPABASE_SECRET_KEY"] as const).forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
}

test("parseInsightRange：只接受 7 / 30 / 90，其余回落 30", () => {
  assert.equal(parseInsightRange("7"), 7);
  assert.equal(parseInsightRange("90"), 90);
  assert.equal(parseInsightRange("9999"), 30);
  assert.equal(parseInsightRange(null), 30);
});

test("bucketByDay：按 UTC+8 切天并补零，范围外和坏数据忽略", () => {
  const points = bucketByDay(
    [
      "2026-12-27T15:59:59Z", // 27 日 23:59
      "2026-12-27T16:00:00Z", // 28 日 00:00
      "2026-12-28T05:00:00Z",
      "2026-12-01T00:00:00Z",
      "bad",
      null,
    ],
    NOW,
    3,
  );
  assert.deepEqual(points, [
    { date: "2026-12-26", count: 0 },
    { date: "2026-12-27", count: 1 },
    { date: "2026-12-28", count: 2 },
  ]);
});

test("rankSymbols：同一个人重复添加只算一次", () => {
  const rows = [
    { symbol: "AMD", added_by: "a" },
    { symbol: "AMD", added_by: "a" },
    { symbol: "TSM", added_by: "a" },
    { symbol: "TSM", added_by: "b" },
    { symbol: "AAPL", added_by: "b" },
    { symbol: "X", added_by: null },
  ];
  assert.deepEqual(rankSymbols(rows, "added_by"), [
    { symbol: "TSM", users: 2 },
    { symbol: "AAPL", users: 1 },
    { symbol: "AMD", users: 1 },
  ]);
  assert.equal(rankSymbols(rows, "added_by", 1).length, 1);
});

test("collectAdminInsights：默认自选不算使用，读取失败是 null 而不是 0", async () => {
  await withRest(
    (url) => {
      if (url.includes("/watchlist_items?")) {
        return Response.json([
          { symbol: "AAPL", added_by: "a" },
          { symbol: "AAPL", added_by: "b" },
          { symbol: "TSM", added_by: "b" },
        ]);
      }
      if (url.includes("/backtest_library?")) {
        return Response.json([
          { symbols: ["AMD"], workspaces: { owner_id: "a" } },
          { symbols: [], workspaces: { owner_id: "b" } },
        ]);
      }
      if (url.includes("/backtest_snapshots?")) return Response.json([{ user_id: "a" }]);
      if (url.includes("/price_alerts?")) return new Response("{}", { status: 403 });
      return Response.json([], { headers: { "content-range": "*/2" } });
    },
    async () => {
      const data = await collectAdminInsights(7, NOW);
      assert.ok(data);
      const users = Object.fromEntries(data.features.map((item) => [item.key, item.users]));
      assert.deepEqual(users, { watchlist: 1, alerts: null, research: 0, backtest: 1, share: 0 });
      assert.equal(data.topAlerted, null);
      assert.deepEqual(data.topWatched?.[0], { symbol: "AAPL", users: 2 });
      assert.equal(data.signups?.length, 7);
      assert.equal(data.totalUsers, 2);
      assert.equal(data.truncated, false);
    },
  );
});

test("summariseAiUsage：按天、模型、功能、结果汇总；读取失败是 null", () => {
  const row = (day: string, model: string, outcome: string, calls: number, feature = "insight") => ({
    day, model, outcome, calls, feature,
  });
  const usage = summariseAiUsage(
    [
      row("2026-12-27", "a/x:free", "ok", 3),
      row("2026-12-28", "a/x:free", "busy", 1),
      row("2026-12-28", "b/y:free", "ok", 6, "picks"),
      row("2026-11-01", "b/y:free", "ok", 99),
    ],
    NOW,
    7,
  );
  assert.equal(usage.daily?.length, 7);
  assert.deepEqual(usage.daily?.slice(-2).map((point) => point.count), [3, 7]);
  assert.deepEqual(usage.failures?.slice(-2).map((point) => point.count), [0, 1]);
  assert.deepEqual(usage.models, [
    { model: "b/y:free", calls: 6, ok: 6 },
    { model: "a/x:free", calls: 4, ok: 3 },
  ]);
  assert.deepEqual(usage.features, [{ key: "picks", calls: 6 }, { key: "insight", calls: 4 }]);
  assert.equal(usage.outcomes?.find((item) => item.key === "ok")?.calls, 9);
  assert.equal(summariseAiUsage(null, NOW, 7).daily, null);
  assert.deepEqual(summariseAiUsage([], NOW, 7).models, []);
});

test("getAdminUserDetail：只读数量，不读具体代码；非法 id 不发请求", async () => {
  assert.equal(isUserId("1&select=*"), false);
  await withRest(
    (url) =>
      url.includes("/auth/v1/admin/users/")
        ? Response.json({ last_sign_in_at: "2026-12-27T00:00:00Z", email: "x@example.com" })
        : url.includes("/audit_logs?")
          ? Response.json([{ action: "invite.created", created_at: "2026-12-26T00:00:00Z" }])
          : Response.json([], { headers: { "content-range": "0-0/5" } }),
    async (calls) => {
      assert.equal(await getAdminUserDetail("nope"), null);
      assert.equal(calls.length, 0);
      const detail = await getAdminUserDetail(USER);
      assert.equal(detail?.lastSignInAt, "2026-12-27T00:00:00Z");
      assert.equal(detail?.counts.watchlist, 5);
      assert.equal(detail?.activity?.length, 1);
      assert.ok(calls.every((url) => !url.includes("symbol")));
      assert.ok(!JSON.stringify(detail).includes("example.com"));
    },
  );
});
