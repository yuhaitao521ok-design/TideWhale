import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { DEFAULT_NAV_STYLE, NAV_MOBILE_ONLY_CLASS, isNavStyle } from "@/lib/nav-style";

const COMPONENTS_DIR = join(process.cwd(), "components");

function source(name: string): string {
  return readFileSync(join(COMPONENTS_DIR, name), "utf8");
}

test("导航风格：只接受 crystal / capsule，默认水晶滑块", () => {
  assert.equal(isNavStyle("crystal"), true);
  assert.equal(isNavStyle("capsule"), true);
  assert.equal(isNavStyle("glass"), false);
  assert.equal(isNavStyle(null), false);
  assert.equal(isNavStyle(undefined), false);
  assert.equal(isNavStyle(1), false);
  assert.equal(DEFAULT_NAV_STYLE, "crystal");
});

test("底栏与风格切换器共用同一个显示断点（否则桌面会留下空按钮）", () => {
  // Tailwind `lg` = 1024px，与 globals.css 里唯一的 @media (min-width: 1024px) 一致
  assert.equal(NAV_MOBILE_ONLY_CLASS, "lg:hidden");

  const tabBar = source("MobileTabBar.tsx");
  const switcher = source("NavStyleSwitcher.tsx");

  // 两处都必须引用常量，不能各自写死断点
  assert.ok(
    tabBar.includes("NAV_MOBILE_ONLY_CLASS"),
    "MobileTabBar 必须使用 NAV_MOBILE_ONLY_CLASS",
  );
  assert.ok(
    switcher.includes("NAV_MOBILE_ONLY_CLASS"),
    "NavStyleSwitcher 必须使用 NAV_MOBILE_ONLY_CLASS",
  );

  // 两种底栏风格都要挂上这个类（水晶滑块 / 胶囊徽标各一个 <nav>）
  const tabBarUses = tabBar.match(/NAV_MOBILE_ONLY_CLASS/g) ?? [];
  assert.ok(tabBarUses.length >= 3, "MobileTabBar 的两种风格都应引用该常量（含 import）");

  // 不允许再出现写死的断点类，避免改了一边忘了另一边
  for (const [name, content] of [
    ["MobileTabBar.tsx", tabBar],
    ["NavStyleSwitcher.tsx", switcher],
  ] as const) {
    assert.ok(!content.includes("lg:hidden"), `${name} 不应再写死 lg:hidden`);
    assert.ok(!content.includes("md:hidden"), `${name} 不应混用 md:hidden`);
  }
});
