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

test("health：数据库不可达 → degraded（Free 项目被暂停就是这样）", () => {
  const report = buildHealthReport({
    authEnabled: true,
    supabaseConfigured: true,
    supabaseReachable: true,
    time: TIME,
    database: { reachable: false, latencyMs: 1200 },
    cronLastRunAgeMinutes: 1,
  });

  assert.equal(report.status, "degraded");
  assert.equal(report.database.reachable, false);
  assert.equal(report.database.latencyMs, 1200);
});

test("health：cron 超过阈值 → degraded；没有记录则不算 stale", () => {
  const base = {
    authEnabled: true,
    supabaseConfigured: true,
    supabaseReachable: true,
    time: TIME,
    database: { reachable: true, latencyMs: 42 },
  } as const;

  const fresh = buildHealthReport({ ...base, cronLastRunAgeMinutes: 2 });
  assert.equal(fresh.status, "ok");
  assert.equal(fresh.cron.stale, false);
  assert.equal(fresh.cron.lastRunAgeMinutes, 2);

  const stale = buildHealthReport({ ...base, cronLastRunAgeMinutes: 45 });
  assert.equal(stale.status, "degraded");
  assert.equal(stale.cron.stale, true);

  const unknown = buildHealthReport({ ...base, cronLastRunAgeMinutes: null });
  assert.equal(unknown.status, "ok");
  assert.equal(unknown.cron.stale, false);
  assert.equal(unknown.cron.lastRunAgeMinutes, null);
});

test("health：没有 service key 时数据库字段为 null，不影响状态", () => {
  const report = buildHealthReport({
    authEnabled: false,
    supabaseConfigured: false,
    supabaseReachable: null,
    time: TIME,
  });

  assert.equal(report.status, "ok");
  assert.equal(report.database.reachable, null);
  assert.equal(report.database.latencyMs, null);
  assert.equal(report.cron.lastRunAgeMinutes, null);
  assert.equal(report.cron.stale, false);
});

