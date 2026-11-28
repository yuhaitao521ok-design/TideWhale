import { test } from "node:test";
import assert from "node:assert/strict";

import {
  healthAlertContent,
  healthVerdict,
  shouldCheckHealth,
} from "../workers/alerts/src/health";

test("shouldCheckHealth：每 10 分钟只在整十分钟触发", () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 28, 4, minute, 0));
  assert.equal(shouldCheckHealth(at(0)), true);
  assert.equal(shouldCheckHealth(at(10)), true);
  assert.equal(shouldCheckHealth(at(7)), false);
  assert.equal(shouldCheckHealth(at(7), 7), true);
});

test("healthVerdict：200+ok 才算健康，其余给出可读原因", () => {
  assert.deepEqual(healthVerdict(200, { status: "ok" }), { ok: true, reason: "ok" });
  assert.deepEqual(healthVerdict(503, { status: "degraded" }), {
    ok: false,
    reason: "http_503",
  });
  assert.deepEqual(healthVerdict(200, { status: "degraded" }), {
    ok: false,
    reason: "status_degraded",
  });
  assert.deepEqual(healthVerdict(0, null), { ok: false, reason: "http_0" });
  assert.deepEqual(healthVerdict(200, "nope"), { ok: false, reason: "invalid_body" });
});

test("healthAlertContent：带上原因、数据库与 cron 线索", () => {
  const content = healthAlertContent({
    report: {
      status: "degraded",
      auth: { supabaseReachable: true },
      database: { reachable: false, latencyMs: 350 },
      cron: { lastRunAgeMinutes: 42, stale: true },
    },
    httpStatus: 503,
    reason: "http_503",
    appUrl: "https://offlineinvest.com",
    checkedAt: new Date("2026-11-28T04:00:00Z"),
  });

  assert.match(content.subject, /http_503/);
  assert.match(content.text, /2026-11-28T04:00:00.000Z/);
  assert.match(content.text, /database\.reachable：false/);
  assert.match(content.text, /cron\.lastRunAgeMinutes：42/);
  assert.match(content.text, /offlineinvest\.com/);
});
