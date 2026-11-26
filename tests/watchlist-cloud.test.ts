import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_WATCHLISTS,
  MAX_WATCHLIST_NAME,
  cloudToLocalState,
  isUuid,
  localStateToPayload,
  normalizeGroupIds,
  parseWatchlistSummaries,
  parseWatchlistsPayload,
  pickActiveListId,
  sanitizeWatchlistName,
  type CloudWatchlistPayload,
} from "@/lib/watchlist-cloud";

const GROUP_A = "11111111-1111-4111-8111-111111111111";
const GROUP_B = "22222222-2222-4222-8222-222222222222";

test("isUuid：识别数据库 group id", () => {
  assert.equal(isUuid(GROUP_A), true);
  assert.equal(isUuid("gabc123"), false);
});

test("cloudToLocalState：按 sortOrder 还原顺序与分组，忽略重复/非法标的", () => {
  const payload: CloudWatchlistPayload = {
    workspaceId: "ws",
    watchlist: {
      id: "list",
      name: "My Watchlist",
      version: 3,
      items: [
        { symbol: "MSFT", groupId: GROUP_B, sortOrder: 1 },
        { symbol: "AAPL", groupId: GROUP_A, sortOrder: 0 },
        { symbol: "AAPL", groupId: null, sortOrder: 2 },
        { symbol: "bad symbol", groupId: null, sortOrder: 3 },
      ],
      groups: [
        { id: GROUP_A, name: "Tech", sortOrder: 0 },
        { id: GROUP_B, name: "Software", sortOrder: 1 },
      ],
    },
  };

  const state = cloudToLocalState(payload);
  assert.deepEqual(state.watchlist, ["AAPL", "MSFT"]);
  assert.deepEqual(state.groups.map((group) => group.name), ["Tech", "Software"]);
  assert.equal(state.groupMap.AAPL, GROUP_A);
  assert.equal(state.groupMap.MSFT, GROUP_B);
});

test("localStateToPayload：保留顺序，丢弃不存在的 group id", () => {
  const payload = localStateToPayload({
    watchlist: ["NVDA", "AMD"],
    groups: [{ id: GROUP_A, name: "Chips" }],
    groupMap: { NVDA: GROUP_A, AMD: "missing" },
  });

  assert.deepEqual(payload.groups, [{ id: GROUP_A, name: "Chips", sortOrder: 0 }]);
  assert.deepEqual(payload.items, [
    { symbol: "NVDA", groupId: GROUP_A, sortOrder: 0 },
    { symbol: "AMD", groupId: null, sortOrder: 1 },
  ]);
});

test("normalizeGroupIds：把旧 g... id 换成 UUID 并同步 groupMap", () => {
  const normalized = normalizeGroupIds(
    [{ id: "glegacy", name: "Legacy" }],
    { AAPL: "glegacy" },
  );
  assert.equal(isUuid(normalized.groups[0].id), true);
  assert.equal(normalized.groupMap.AAPL, normalized.groups[0].id);
});

test("sanitizeWatchlistName：去首尾空格、合并内部空白、限制长度", () => {
  assert.equal(sanitizeWatchlistName("  Tech   Leaders  "), "Tech Leaders");
  assert.equal(sanitizeWatchlistName("科技"), "科技");
  assert.equal(sanitizeWatchlistName("x".repeat(MAX_WATCHLIST_NAME)), "x".repeat(MAX_WATCHLIST_NAME));
  assert.equal(sanitizeWatchlistName("x".repeat(MAX_WATCHLIST_NAME + 1)), null);
  assert.equal(sanitizeWatchlistName("   "), null);
  assert.equal(sanitizeWatchlistName(42), null);
});

test("parseWatchlistSummaries：丢弃非法行、规范计数、按上限截断", () => {
  const lists = parseWatchlistSummaries([
    {
      id: GROUP_A,
      name: " Tech ",
      isDefault: true,
      version: 4.9,
      itemCount: 3.2,
      groupCount: "2",
    },
    { id: "not-a-uuid", name: "Bad" },
    { id: GROUP_B, name: "   " },
    { id: GROUP_B, name: "Chips", isDefault: false, version: -1, itemCount: null },
  ]);

  assert.equal(lists.length, 2);
  assert.deepEqual(lists[0], {
    id: GROUP_A,
    name: "Tech",
    isDefault: true,
    version: 4,
    itemCount: 3,
    groupCount: 2,
  });
  assert.equal(lists[1].isDefault, false);
  assert.equal(lists[1].version, 0);
  assert.equal(lists[1].itemCount, 0);

  const many = Array.from({ length: MAX_WATCHLISTS + 3 }, (_, index) => ({
    id: `11111111-1111-4111-8111-11111111111${index % 10}`,
    name: `L${index}`,
  }));
  assert.equal(parseWatchlistSummaries(many).length, MAX_WATCHLISTS);
});

test("parseWatchlistsPayload：坏数据返回 null，正常数据保留 workspaceId", () => {
  assert.equal(parseWatchlistsPayload(null), null);
  assert.equal(parseWatchlistsPayload([]), null);

  const payload = parseWatchlistsPayload({
    workspaceId: "ws",
    lists: [{ id: GROUP_A, name: "Tech" }],
  });
  assert.ok(payload);
  assert.equal(payload.workspaceId, "ws");
  assert.equal(payload.lists.length, 1);
});

test("pickActiveListId：优先记住的列表，失效后回默认，再回第一个", () => {
  const lists = parseWatchlistSummaries([
    { id: GROUP_A, name: "Main", isDefault: true },
    { id: GROUP_B, name: "Tech" },
  ]);

  assert.equal(pickActiveListId(lists, GROUP_B), GROUP_B);
  assert.equal(pickActiveListId(lists, "33333333-3333-4333-8333-333333333333"), GROUP_A);
  assert.equal(pickActiveListId(lists, null), GROUP_A);
  assert.equal(pickActiveListId([], GROUP_A), null);
});
