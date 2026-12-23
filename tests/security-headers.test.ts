import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CONTENT_SECURITY_POLICY_REPORT_ONLY, SECURITY_HEADERS } from "@/lib/security-headers";

test("public/_headers 带上安全响应头，并保留静态缓存规则", () => {
  const source = readFileSync("public/_headers", "utf8");
  assert.match(source, /\/_next\/static\/\*/);
  assert.match(source, /\/fonts\/\*/);
  for (const header of SECURITY_HEADERS) {
    assert.match(source, new RegExp(`${header.key}:`));
  }
  assert.match(source, /X-Frame-Options: DENY/);
  assert.match(source, /Content-Security-Policy-Report-Only:/);
  assert.match(source, /challenges\.cloudflare\.com/);
  assert.match(source, /unsafe-inline/);
});

test("next.config 给 SSR 路由带上同一组安全头", () => {
  const source = readFileSync("next.config.ts", "utf8");
  assert.match(source, /SECURITY_HEADERS/);
  assert.match(source, /source: "\/:path\*"/);
  assert.match(CONTENT_SECURITY_POLICY_REPORT_ONLY, /frame-ancestors 'none'/);
  assert.equal(
    SECURITY_HEADERS.some((header) => header.key === "X-Frame-Options" && header.value === "DENY"),
    true,
  );
});
