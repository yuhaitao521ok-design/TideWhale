import { test } from "node:test";
import assert from "node:assert/strict";

import {
  isTurnstileEnabled,
  parseTurnstileResponse,
  turnstileSiteKey,
  verifyTurnstile,
} from "@/lib/turnstile";

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>) {
  const previous = Object.fromEntries(Object.keys(vars).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return fn().finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test("parseTurnstileResponse：成功 / 错误码 / 垃圾输入", () => {
  assert.deepEqual(parseTurnstileResponse({ success: true }), { ok: true });
  assert.deepEqual(parseTurnstileResponse({ success: false, "error-codes": ["timeout-or-duplicate"] }), {
    ok: false,
    error: "timeout-or-duplicate",
  });
  assert.deepEqual(parseTurnstileResponse({ success: false }), {
    ok: false,
    error: "verification_failed",
  });
  assert.equal(parseTurnstileResponse(null).ok, false);
  assert.equal(parseTurnstileResponse("nope").ok, false);
});

test("未配置密钥时整体跳过（本地/自托管不受影响）", async () => {
  await withEnv({ TURNSTILE_SITE_KEY: undefined, TURNSTILE_SECRET_KEY: undefined }, async () => {
    assert.equal(isTurnstileEnabled(), false);
    assert.deepEqual(await verifyTurnstile(""), { ok: true, skipped: true });
  });
});

test("只配一半也视为未启用，避免把用户锁在门外", async () => {
  await withEnv({ TURNSTILE_SITE_KEY: "site-key", TURNSTILE_SECRET_KEY: undefined }, async () => {
    assert.equal(turnstileSiteKey(), "site-key");
    assert.equal(isTurnstileEnabled(), false);
    assert.deepEqual(await verifyTurnstile("token-value-long-enough"), {
      ok: true,
      skipped: true,
    });
  });
});

test("启用后缺少 token 直接失败，不发起网络请求", async () => {
  await withEnv({ TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" }, async () => {
    assert.equal(isTurnstileEnabled(), true);
    const result = await verifyTurnstile("");
    assert.equal(result.ok, false);
    assert.equal(result.error, "missing_token");
  });
});
