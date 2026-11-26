import { test } from "node:test";
import assert from "node:assert/strict";

import { buildHealthReport } from "@/lib/health";

const TIME = "2026-11-26T13:00:00.000Z";

test("health：认证关闭时永远是 ok，且不探测 Supabase", () => {
  const report = buildHealthReport({
    authEnabled: false,
    supabaseConfigured: false,
    supabaseReachable: null,
    time: TIME,
  });

  assert.equal(report.status, "ok");
  assert.deepEqual(report.auth, {
    enabled: false,
    supabaseConfigured: false,
    supabaseReachable: null,
  });
  assert.equal(report.time, TIME);
});

test("health：配置了且可访问 → ok", () => {
  const report = buildHealthReport({
    authEnabled: true,
    supabaseConfigured: true,
    supabaseReachable: true,
    time: TIME,
  });
  assert.equal(report.status, "ok");
});

test("health：配置了但不可访问 → degraded", () => {
  const report = buildHealthReport({
    authEnabled: true,
    supabaseConfigured: true,
    supabaseReachable: false,
    time: TIME,
  });
  assert.equal(report.status, "degraded");
});

test("health：认证开启但没配 Supabase → ok（不探测）", () => {
  const report = buildHealthReport({
    authEnabled: true,
    supabaseConfigured: false,
    supabaseReachable: null,
    time: TIME,
  });
  assert.equal(report.status, "ok");
  assert.equal(report.auth.supabaseReachable, null);
});
