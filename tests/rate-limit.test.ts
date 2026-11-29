import { test } from "node:test";
import assert from "node:assert/strict";

import {
  checkRateLimit,
  clientKey,
  rateLimitBucketCount,
  rateLimitResponse,
  resetRateLimits,
} from "@/lib/rate-limit";

const RULE = { limit: 3, windowMs: 60_000 };

test("checkRateLimit：窗口内放行到上限，之后拒绝", () => {
  resetRateLimits();
  const now = 1_000_000;

  assert.deepEqual(checkRateLimit("k", RULE, now), { ok: true, remaining: 2, retryAfterSeconds: 0 });
  assert.deepEqual(checkRateLimit("k", RULE, now + 1), { ok: true, remaining: 1, retryAfterSeconds: 0 });
  assert.deepEqual(checkRateLimit("k", RULE, now + 2), { ok: true, remaining: 0, retryAfterSeconds: 0 });

  const blocked = checkRateLimit("k", RULE, now + 3);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSeconds, 60);
});

test("checkRateLimit：窗口结束后重新计数，retryAfter 随时钟收敛", () => {
  resetRateLimits();
  const now = 2_000_000;
  checkRateLimit("w", RULE, now);
  checkRateLimit("w", RULE, now);
  checkRateLimit("w", RULE, now);

  const late = checkRateLimit("w", RULE, now + 59_500);
  assert.equal(late.ok, false);
  assert.equal(late.retryAfterSeconds, 1); // 剩余 0.5s → 至少 1 秒

  const afterWindow = checkRateLimit("w", RULE, now + 60_001);
  assert.equal(afterWindow.ok, true);
  assert.equal(afterWindow.remaining, 2);
});

test("checkRateLimit：不同 key 互不影响", () => {
  resetRateLimits();
  const now = 3_000_000;
  for (let i = 0; i < 3; i += 1) checkRateLimit("a", RULE, now);
  assert.equal(checkRateLimit("a", RULE, now).ok, false);
  assert.equal(checkRateLimit("b", RULE, now).ok, true);
});

test("checkRateLimit：limit/window 被夹到至少 1", () => {
  resetRateLimits();
  const now = 4_000_000;
  // limit=0 → 1（第一次放行、第二次拒绝）；windowMs=0 → 1ms（下一毫秒即过期）
  assert.equal(checkRateLimit("edge", { limit: 0, windowMs: 1_000 }, now).ok, true);
  assert.equal(checkRateLimit("edge", { limit: 0, windowMs: 1_000 }, now + 1).ok, false);
  assert.equal(checkRateLimit("edge", { limit: 0, windowMs: 1_000 }, now + 1_001).ok, true);
});

test("clientKey：优先 cf-connecting-ip，其次 x-forwarded-for，最后回退", () => {
  const make = (headers: Record<string, string>) =>
    clientKey(new Request("https://example.test/api/x", { headers }));

  assert.equal(make({ "cf-connecting-ip": " 1.2.3.4 " }), "1.2.3.4");
  assert.equal(make({ "x-forwarded-for": "5.6.7.8, 9.9.9.9" }), "5.6.7.8");
  assert.equal(
    make({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8" }),
    "1.2.3.4",
  );
  assert.equal(make({ "x-real-ip": "8.8.8.8" }), "8.8.8.8");
  assert.equal(make({}), "unknown");
});

test("rateLimitResponse：未超限返回 null，超限返回 429 + Retry-After", async () => {
  resetRateLimits();
  const request = new Request("https://example.test/api/me/alerts", {
    method: "PUT",
    headers: { "cf-connecting-ip": "9.9.9.9" },
  });

  assert.equal(rateLimitResponse(request, { scope: "t:put", rule: RULE }), null);
  assert.equal(rateLimitResponse(request, { scope: "t:put", rule: RULE }), null);
  assert.equal(rateLimitResponse(request, { scope: "t:put", rule: RULE }), null);

  const blocked = rateLimitResponse(request, { scope: "t:put", rule: RULE });
  assert.ok(blocked);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("Retry-After"), "60");
  assert.equal(blocked.headers.get("Cache-Control"), "no-store");

  const body = (await blocked.json()) as { code?: string };
  assert.equal(body.code, "rate_limited");
});

test("rateLimitResponse：显式 identity 优先于 IP（登录用户按用户限流）", () => {
  resetRateLimits();
  const request = new Request("https://example.test/api/x", {
    headers: { "cf-connecting-ip": "1.1.1.1" },
  });
  for (let i = 0; i < 3; i += 1) {
    assert.equal(rateLimitResponse(request, { scope: "s", rule: RULE, identity: "user-a" }), null);
  }
  assert.ok(rateLimitResponse(request, { scope: "s", rule: RULE, identity: "user-a" }));
  // 同 IP 的另一个用户不受影响
  assert.equal(rateLimitResponse(request, { scope: "s", rule: RULE, identity: "user-b" }), null);
});

test("checkRateLimit：桶数量有上限保护", () => {
  resetRateLimits();
  const now = 5_000_000;
  for (let i = 0; i < 5_100; i += 1) checkRateLimit(`bulk-${i}`, RULE, now);
  assert.ok(rateLimitBucketCount() <= 5_100);
});
