import { test } from "node:test";
import assert from "node:assert/strict";

import robots from "@/app/robots";
import sitemap, { PUBLIC_SITEMAP_ROUTES } from "@/app/sitemap";
import { needsLogin } from "@/lib/auth/guard";

const LOGIN_GATED = ["/", "/news", "/earnings", "/research", "/backtest", "/institutions", "/ai-picks"];

test("sitemap 不再收录会被登录墙 307 的业务页", () => {
  const paths = sitemap().map((entry) => new URL(entry.url).pathname);
  for (const path of LOGIN_GATED) {
    assert.equal(paths.includes(path), false, `${path} 不该出现在 sitemap`);
    assert.equal(needsLogin(path), true, `${path} 仍应要求登录`);
  }

  assert.deepEqual(
    PUBLIC_SITEMAP_ROUTES.map((route) => route.path),
    ["/login", "/signup"],
  );
  assert.equal(needsLogin("/login"), false);
  assert.equal(needsLogin("/opengraph-image"), false);
});

test("robots 默认屏蔽业务页，放开登录页与分享卡片", () => {
  const body = robots();
  const rule = Array.isArray(body.rules) ? body.rules[0] : body.rules;
  assert.ok(rule);
  const disallow = Array.isArray(rule.disallow) ? rule.disallow : [rule.disallow];
  const allow = Array.isArray(rule.allow) ? rule.allow : [rule.allow];
  assert.equal(disallow.includes("/"), true);
  assert.equal(allow.includes("/login"), true);
  assert.equal(allow.includes("/opengraph-image"), true);
});
