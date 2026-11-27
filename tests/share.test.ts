import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_SHARE_DAYS,
  MAX_SHARE_DAYS,
  buildShareSnapshot,
  generateShareToken,
  hashShareToken,
  isShareExpired,
  normalizeShareDays,
  parseShareSnapshot,
  shareLinkStatus,
} from "@/lib/share";

test("generateShareToken：URL 安全、每次不同", () => {
  const a = generateShareToken();
  const b = generateShareToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
});

test("hashShareToken：sha256 hex 且稳定", async () => {
  const token = "test-token";
  const first = await hashShareToken(token);
  const second = await hashShareToken(token);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(first, second);
  assert.notEqual(first, await hashShareToken("other"));
});

test("normalizeShareDays：默认 30，夹在 1..365", () => {
  assert.equal(normalizeShareDays(undefined), DEFAULT_SHARE_DAYS);
  assert.equal(normalizeShareDays("abc"), DEFAULT_SHARE_DAYS);
  assert.equal(normalizeShareDays(0), 1);
  assert.equal(normalizeShareDays(7.9), 7);
  assert.equal(normalizeShareDays(9999), MAX_SHARE_DAYS);
});

test("isShareExpired：空 / 未来 / 过去 / 非法", () => {
  const now = new Date("2026-11-27T12:00:00Z");
  assert.equal(isShareExpired(null, now), false);
  assert.equal(isShareExpired("2026-11-28T00:00:00Z", now), false);
  assert.equal(isShareExpired("2026-11-27T11:59:59Z", now), true);
  assert.equal(isShareExpired("not-a-date", now), true);
});

test("parseShareSnapshot：合法快照归一化，非法返回 null", () => {
  const parsed = parseShareSnapshot({
    type: "watchlist",
    title: "  My list  ",
    symbols: ["aapl", "AAPL", "bad symbol"],
    groups: [
      { name: "Tech", symbols: ["aapl"] },
      { name: "", symbols: ["MSFT"] },
    ],
    createdAt: "2026-11-27T10:00:00Z",
  });

  assert.ok(parsed);
  assert.equal(parsed.title, "My list");
  assert.deepEqual(parsed.symbols, ["AAPL"]);
  assert.deepEqual(parsed.groups, [{ name: "Tech", symbols: ["AAPL"] }]);
  assert.equal(parsed.createdAt, "2026-11-27T10:00:00.000Z");

  assert.equal(parseShareSnapshot(null), null);
  assert.equal(parseShareSnapshot({ type: "unknown", symbols: ["AAPL"] }), null);
  assert.equal(parseShareSnapshot({ type: "watchlist", symbols: [] }), null);
});

test("shareLinkStatus：撤销优先，其次过期", () => {
  const now = new Date("2026-11-27T12:00:00Z");

  assert.equal(shareLinkStatus({ revokedAt: null, expiresAt: null }, now), "active");
  assert.equal(
    shareLinkStatus({ revokedAt: null, expiresAt: "2026-11-28T00:00:00Z" }, now),
    "active",
  );
  assert.equal(
    shareLinkStatus({ revokedAt: null, expiresAt: "2026-11-27T11:00:00Z" }, now),
    "expired",
  );
  // 已撤销的链接即使过期也显示"已撤销"
  assert.equal(
    shareLinkStatus(
      { revokedAt: "2026-11-27T10:00:00Z", expiresAt: "2026-11-27T11:00:00Z" },
      now,
    ),
    "revoked",
  );
});

test("buildShareSnapshot：空列表也能构造出稳定结构", () => {
  const snapshot = buildShareSnapshot({
    type: "research_pool",
    title: "Research",
    symbols: [],
  });
  assert.equal(snapshot.type, "research_pool");
  assert.equal(snapshot.title, "Research");
  assert.deepEqual(snapshot.symbols, []);
});
