import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ADMIN_ACCENT_KEY,
  ADMIN_ACCENTS,
  adminAccentAttribute,
  isAdminAccent,
  isAdminAccentChoice,
  normalizeAdminAccent,
  readAdminAccent,
  writeAdminAccent,
} from "@/lib/admin-appearance";

test("isAdminAccent：只接受内置配色标识", () => {
  for (const accent of ADMIN_ACCENTS) {
    assert.equal(isAdminAccent(accent), true);
  }
  assert.equal(isAdminAccent("site"), false);
  assert.equal(isAdminAccent("purple"), false);
  assert.equal(isAdminAccent(""), false);
  assert.equal(isAdminAccent(null), false);
  assert.equal(isAdminAccent(42), false);
});

test("normalizeAdminAccent：非法值回落到跟随站点", () => {
  assert.equal(normalizeAdminAccent("emerald"), "emerald");
  assert.equal(normalizeAdminAccent("site"), "site");
  assert.equal(normalizeAdminAccent("neon"), "site");
  assert.equal(normalizeAdminAccent(undefined), "site");
  assert.equal(isAdminAccentChoice("site"), true);
});

test("adminAccentAttribute：跟随站点时不渲染属性", () => {
  assert.equal(adminAccentAttribute("site"), undefined);
  assert.equal(adminAccentAttribute("rose"), "rose");
});

test("readAdminAccent：读取失败或非法值时回落", () => {
  assert.equal(readAdminAccent(null), "site");
  assert.equal(
    readAdminAccent({
      getItem: (key) => (key === ADMIN_ACCENT_KEY ? "azure" : null),
    }),
    "azure",
  );
  assert.equal(
    readAdminAccent({
      getItem: (key) => (key === ADMIN_ACCENT_KEY ? "rainbow" : null),
    }),
    "site",
  );
  assert.equal(
    readAdminAccent({
      getItem: () => {
        throw new Error("blocked");
      },
    }),
    "site",
  );
});

test("writeAdminAccent：写入合法值，非法值写成跟随站点，异常不抛", () => {
  const store = new Map<string, string>();
  writeAdminAccent({ setItem: (key, value) => store.set(key, value) }, "amber");
  assert.equal(store.get(ADMIN_ACCENT_KEY), "amber");

  writeAdminAccent({ setItem: (key, value) => store.set(key, value) }, "bogus" as never);
  assert.equal(store.get(ADMIN_ACCENT_KEY), "site");

  assert.doesNotThrow(() =>
    writeAdminAccent(
      {
        setItem: () => {
          throw new Error("quota");
        },
      },
      "slate",
    ),
  );
  assert.doesNotThrow(() => writeAdminAccent(undefined, "slate"));
});
