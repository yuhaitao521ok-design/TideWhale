import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ADMIN_ACCENT_KEY,
  ADMIN_ACCENTS,
  ADMIN_SURFACE_KEY,
  ADMIN_SURFACES,
  adminAccentAttribute,
  adminSurfaceAttribute,
  isAdminAccent,
  isAdminAccentChoice,
  isAdminSurface,
  isAdminSurfaceChoice,
  normalizeAdminAccent,
  normalizeAdminSurface,
  readAdminAccent,
  readAdminSurface,
  writeAdminAccent,
  writeAdminSurface,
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

/* --------------------------- 页面底色（surface） --------------------------- */

test("isAdminSurface / normalizeAdminSurface：只接受内置底色，非法值回落跟随站点", () => {
  for (const surface of ADMIN_SURFACES) {
    assert.equal(isAdminSurface(surface), true);
    assert.equal(normalizeAdminSurface(surface), surface);
  }
  assert.equal(isAdminSurface("site"), false);
  assert.equal(isAdminSurface("neon"), false);
  assert.equal(normalizeAdminSurface("neon"), "site");
  assert.equal(normalizeAdminSurface(null), "site");
  assert.equal(isAdminSurfaceChoice("site"), true);
});

test("adminSurfaceAttribute：跟随站点时不渲染属性", () => {
  assert.equal(adminSurfaceAttribute("site"), undefined);
  assert.equal(adminSurfaceAttribute("ocean"), "ocean");
});

test("readAdminSurface / writeAdminSurface：读写与异常兜底", () => {
  assert.equal(readAdminSurface(null), "site");

  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  };

  writeAdminSurface(storage, "warm");
  assert.equal(store.get(ADMIN_SURFACE_KEY), "warm");
  assert.equal(readAdminSurface(storage), "warm");

  writeAdminSurface(storage, "bogus" as never);
  assert.equal(store.get(ADMIN_SURFACE_KEY), "site");

  assert.equal(
    readAdminSurface({
      getItem: () => {
        throw new Error("blocked");
      },
    }),
    "site",
  );
  assert.doesNotThrow(() =>
    writeAdminSurface(
      {
        setItem: () => {
          throw new Error("quota");
        },
      },
      "cool",
    ),
  );
  assert.doesNotThrow(() => writeAdminSurface(undefined, "cool"));
});

test("底色与按钮色各自独立存取，互不覆盖", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  };

  writeAdminAccent(storage, "rose");
  writeAdminSurface(storage, "ocean");

  assert.equal(readAdminAccent(storage), "rose");
  assert.equal(readAdminSurface(storage), "ocean");
  assert.notEqual(ADMIN_ACCENT_KEY, ADMIN_SURFACE_KEY);
});

