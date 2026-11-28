import { test } from "node:test";
import assert from "node:assert/strict";

import {
  easternClock,
  marketWindow,
  normalizeMarketMode,
  shouldEvaluate,
  skipReason,
} from "../workers/alerts/src/market-hours";
import {
  QUOTE_FAILURE_THRESHOLD,
  quoteFailureAlertContent,
  quoteFailureVerdict,
} from "../workers/alerts/src/health";
import { emailDailyLimit, marketMode, type Env } from "../workers/alerts/src/index";

const ENV: Env = {
  SUPABASE_URL: "https://db.example.test/",
  SUPABASE_SECRET_KEY: "service-key",
  MAIN_WORKER_URL: "https://app.example.test/",
  INTERNAL_API_TOKEN: "internal-token",
};

// 2026-11-25 是周三；美国夏令时在 11 月 1 日结束，所以此时是 EST（UTC-5）。
test("easternClock：按美东时间换算星期与分钟", () => {
  assert.deepEqual(easternClock(new Date("2026-11-25T14:30:00Z")), {
    weekday: 3,
    minutes: 9 * 60 + 30,
  });
  // 21:00 UTC = 16:00 ET
  assert.deepEqual(easternClock(new Date("2026-11-25T21:00:00Z")), {
    weekday: 3,
    minutes: 16 * 60,
  });
  // 跨日：2026-11-26T04:59Z = 11-25 23:59 ET
  assert.deepEqual(easternClock(new Date("2026-11-26T04:59:00Z")), {
    weekday: 3,
    minutes: 23 * 60 + 59,
  });
});

test("easternClock：夏令时期间同样是 09:30 开盘", () => {
  // 2026-07-15 13:30 UTC = 09:30 EDT（UTC-4）
  assert.deepEqual(easternClock(new Date("2026-07-15T13:30:00Z")), {
    weekday: 3,
    minutes: 9 * 60 + 30,
  });
});

test("shouldEvaluate：常规时段边界（09:30 开、16:00 关）", () => {
  assert.equal(shouldEvaluate(new Date("2026-11-25T14:29:00Z"), "regular"), false);
  assert.equal(shouldEvaluate(new Date("2026-11-25T14:30:00Z"), "regular"), true);
  assert.equal(shouldEvaluate(new Date("2026-11-25T20:59:00Z"), "regular"), true);
  assert.equal(shouldEvaluate(new Date("2026-11-25T21:00:00Z"), "regular"), false);
  assert.equal(shouldEvaluate(new Date("2026-11-25T09:00:00Z"), "regular"), false);
});

test("shouldEvaluate：周末不评估（2026-11-28 是周六）", () => {
  assert.equal(shouldEvaluate(new Date("2026-11-28T15:00:00Z"), "regular"), false);
  assert.equal(shouldEvaluate(new Date("2026-11-29T15:00:00Z"), "extended"), false);
});

test("shouldEvaluate：extended 覆盖盘前盘后，off 不做门控", () => {
  assert.equal(shouldEvaluate(new Date("2026-11-25T13:00:00Z"), "extended"), true); // 08:00 ET
  assert.equal(shouldEvaluate(new Date("2026-11-25T13:00:00Z"), "regular"), false);
  assert.equal(shouldEvaluate(new Date("2026-11-25T23:00:00Z"), "extended"), true); // 18:00 ET
  assert.equal(shouldEvaluate(new Date("2026-11-28T03:00:00Z"), "off"), true);
});

test("normalizeMarketMode / marketWindow / skipReason", () => {
  assert.equal(normalizeMarketMode("extended"), "extended");
  assert.equal(normalizeMarketMode("off"), "off");
  assert.equal(normalizeMarketMode("nope"), "regular");
  assert.equal(normalizeMarketMode(undefined), "regular");
  assert.equal(marketWindow("off"), null);
  assert.deepEqual(marketWindow("regular"), { open: 570, close: 960 });
  assert.deepEqual(marketWindow("extended"), { open: 240, close: 1200 });
  assert.equal(skipReason("regular"), "market_regular_closed");
});

test("marketMode：Env 未配置时用 regular，配置后按值生效", () => {
  assert.equal(marketMode(ENV), "regular");
  assert.equal(marketMode({ ...ENV, ALERT_MARKET_HOURS: "off" }), "off");
  assert.equal(marketMode({ ...ENV, ALERT_MARKET_HOURS: "garbage" }), "regular");
});

test("quoteFailureVerdict：只有连续失败达到阈值才告警", () => {
  const failures = Array(QUOTE_FAILURE_THRESHOLD).fill("partial");
  const first = quoteFailureVerdict(failures);
  assert.equal(first.alert, true);
  assert.equal(first.failures, QUOTE_FAILURE_THRESHOLD);
  assert.match(first.reason, /quotes_failed_/);

  // 最新一轮成功 → 不告警
  assert.equal(quoteFailureVerdict(["ok", ...failures]).alert, false);
  // 中间断开也打断连续计数
  assert.equal(quoteFailureVerdict(["partial", "error", "ok", "partial", "partial", "partial"]).alert, false);
  // 样本不足
  assert.equal(quoteFailureVerdict(["partial", "partial"]).alert, false);
  // error 与 partial 都算失败
  assert.equal(quoteFailureVerdict(Array(QUOTE_FAILURE_THRESHOLD).fill("error")).alert, true);
  // 脏数据
  assert.equal(quoteFailureVerdict(null).alert, false);
  assert.equal(quoteFailureVerdict([1, 2, 3]).alert, false);
});

test("quoteFailureAlertContent：带轮次与排查步骤", () => {
  const content = quoteFailureAlertContent({
    statuses: ["partial", "partial", "error"],
    checkedAt: new Date("2026-11-25T15:00:00Z"),
    appUrl: "https://offlineinvest.com",
  });
  assert.match(content.subject, /行情源连续失败/);
  assert.match(content.subject, /3 轮/);
  assert.match(content.text, /partial \/ partial \/ error/);
  assert.match(content.text, /2026-11-25T15:00:00.000Z/);
  assert.match(content.text, /https:\/\/offlineinvest\.com/);
});

test("emailDailyLimit：默认 80，可配置并夹到 1..1000", () => {
  assert.equal(emailDailyLimit(ENV), 80);
  assert.equal(emailDailyLimit({ ...ENV, ALERT_EMAIL_DAILY_LIMIT: "50" }), 50);
  assert.equal(emailDailyLimit({ ...ENV, ALERT_EMAIL_DAILY_LIMIT: "0" }), 1);
  assert.equal(emailDailyLimit({ ...ENV, ALERT_EMAIL_DAILY_LIMIT: "99999" }), 1000);
  assert.equal(emailDailyLimit({ ...ENV, ALERT_EMAIL_DAILY_LIMIT: "abc" }), 80);
});

interface RecordedCall {
  method: string;
  url: string;
  body: string;
}

function stubFetch(handler: (call: RecordedCall) => Response | undefined): {
  calls: RecordedCall[];
  restore: () => void;
} {
  const original = globalThis.fetch;
  const calls: RecordedCall[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = {
      method: init?.method ?? "GET",
      url: String(input),
      body: String(init?.body ?? ""),
    };
    calls.push(call);
    const response = handler(call);
    if (!response) throw new Error(`unexpected fetch ${call.method} ${call.url}`);
    return response;
  }) as typeof fetch;

  return { calls, restore: () => (globalThis.fetch = original) };
}

async function runScheduled(cronTime: string, env: Env = ENV): Promise<void> {
  const waits: Promise<unknown>[] = [];
  const worker = (await import("../workers/alerts/src/index")).default;
  await worker.scheduled(
    { scheduledTime: Date.parse(cronTime), cron: "*/5 * * * *" },
    env,
    { waitUntil: (promise: Promise<unknown>) => waits.push(promise) },
  );
  await Promise.all(waits);
}

test("scheduled：非交易时段只写 skipped 心跳，不请求任何上游", async () => {
  // 2026-11-28 是周六 15:05 UTC，且分钟数不是 10 的倍数（跳过健康巡检）
  const stub = stubFetch((call) => {
    if (call.method === "POST" && call.url.endsWith("/rest/v1/job_runs")) {
      return Response.json([{ id: "run-skip" }]);
    }
    if (call.method === "PATCH" && call.url.includes("/job_runs?id=eq.run-skip")) {
      return new Response(null, { status: 204 });
    }
    return undefined;
  });

  try {
    await runScheduled("2026-11-28T15:05:00Z");

    assert.equal(stub.calls.some((call) => call.url.includes("/api/internal/quotes")), false);
    assert.equal(stub.calls.some((call) => call.url.includes("active_alert_symbols")), false);

    const patch = stub.calls.find((call) => call.method === "PATCH");
    assert.ok(patch);
    const detail = JSON.parse(patch?.body ?? "{}");
    assert.equal(detail.status, "skipped");
    assert.equal(detail.detail.skipped, "market_regular_closed");
  } finally {
    stub.restore();
  }
});

test("scheduled：交易时段会拉报价，失败检查查不到数据也不崩", async () => {
  // 2026-11-25 是周三 15:05 UTC = 10:05 ET（开市）
  const stub = stubFetch((call) => {
    if (call.method === "POST" && call.url.endsWith("/rest/v1/job_runs")) {
      return Response.json([{ id: "run-open" }]);
    }
    if (call.method === "PATCH" && call.url.includes("/job_runs?id=eq.run-open")) {
      return new Response(null, { status: 204 });
    }
    if (call.url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json([]);
    }
    if (call.url.includes("/job_runs?select=status")) {
      return new Response("boom", { status: 500 });
    }
    return undefined;
  });

  try {
    await runScheduled("2026-11-25T15:05:00Z");
    assert.equal(
      stub.calls.some((call) => call.url.includes("/job_runs?select=status")),
      true,
      "交易时段应该做一次失败检查",
    );
  } finally {
    stub.restore();
  }
});

test("scheduled：ALERT_MARKET_HOURS=off 时收盘后仍然评估", async () => {
  const stub = stubFetch((call) => {
    if (call.method === "POST" && call.url.endsWith("/rest/v1/job_runs")) {
      return Response.json([{ id: "run-off" }]);
    }
    if (call.method === "PATCH" && call.url.includes("/job_runs?id=eq.run-off")) {
      return new Response(null, { status: 204 });
    }
    if (call.url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json([]);
    }
    if (call.url.includes("/job_runs?select=status")) {
      return new Response("boom", { status: 500 });
    }
    return undefined;
  });

  try {
    await runScheduled("2026-11-28T15:05:00Z", { ...ENV, ALERT_MARKET_HOURS: "off" });
    const patch = stub.calls.find((call) => call.method === "PATCH");
    assert.equal(JSON.parse(patch?.body ?? "{}").status, "ok");
  } finally {
    stub.restore();
  }
});
