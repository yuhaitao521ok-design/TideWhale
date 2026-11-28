import { test } from "node:test";
import assert from "node:assert/strict";

import { legacyRedirectUrl, parseHostList } from "@/lib/legacy-redirect";

const canonicalHost = "offlineinvest.com";
const legacyHosts = ["data-insider.yuhaitao521ok.workers.dev"];

function resolve(overrides: Partial<Parameters<typeof legacyRedirectUrl>[0]> = {}) {
  return legacyRedirectUrl({
    host: legacyHosts[0],
    pathname: "/login",
    search: "",
    method: "GET",
    canonicalHost,
    legacyHosts,
    ...overrides,
  });
}

test("legacyRedirectUrl：旧域名 GET 跳到规范域名并保留路径/查询", () => {
  assert.equal(resolve(), "https://offlineinvest.com/login");
  assert.equal(
    resolve({ pathname: "/s/abc123", search: "?from=mail" }),
    "https://offlineinvest.com/s/abc123?from=mail",
  );
});

test("legacyRedirectUrl：规范域名自己不再跳（避免死循环）", () => {
  assert.equal(resolve({ host: "offlineinvest.com" }), null);
  assert.equal(resolve({ host: "OFFLINEINVEST.com" }), null);
  assert.equal(resolve({ host: "offlineinvest.com:443" }), null);
});

test("legacyRedirectUrl：预览 / staging / 未知域名一律放行", () => {
  assert.equal(resolve({ host: "data-insider-abc123.yuhaitao521ok.workers.dev" }), null);
  assert.equal(resolve({ host: "data-insider-staging.yuhaitao521ok.workers.dev" }), null);
  assert.equal(resolve({ host: "example.com" }), null);
  assert.equal(resolve({ host: null }), null);
});

test("legacyRedirectUrl：POST 与 /api、/_next 不跳", () => {
  assert.equal(resolve({ method: "POST" }), null);
  assert.equal(resolve({ method: "PUT" }), null);
  assert.equal(resolve({ pathname: "/api/auth/login" }), null);
  assert.equal(resolve({ pathname: "/api" }), null);
  assert.equal(resolve({ pathname: "/_next/static/chunk.js" }), null);
  assert.equal(resolve({ method: "HEAD" }), "https://offlineinvest.com/login");
});

test("parseHostList：逗号分隔、去空格、空值回落", () => {
  assert.deepEqual(parseHostList(" A.com , b.com ", ["x.com"]), ["a.com", "b.com"]);
  assert.deepEqual(parseHostList("", ["X.com"]), ["x.com"]);
  assert.deepEqual(parseHostList(undefined, ["x.com"]), ["x.com"]);
});
