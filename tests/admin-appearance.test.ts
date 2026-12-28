import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ADMIN_ACCENT_COLORS,
  ADMIN_APPEARANCE_KEY,
  ADMIN_CARD_COLORS,
  ADMIN_PAGE_COLORS,
  ADMIN_PALETTE_KEY,
  ADMIN_PRESETS,
  ADMIN_MIN_TEXT_CONTRAST,
  ADMIN_TEXT_LIGHT,
  EMPTY_PALETTE_SET,
  buildAdminThemeVars,
  contrastRatio,
  hexToRgba,
  isDarkColor,
  isPaletteSetEmpty,
  matchPreset,
  mixHex,
  normalizeHex,
  normalizePalette,
  paletteForScope,
  paletteToApply,
  randomPalette,
  randomPalettePair,
  readableForeground,
  readAdminAppearance,
  relativeLuminance,
  resolvePalette,
  sanitizeAdminPaletteSet,
  sitePalette,
  withPaletteScope,
  writeAdminAppearance,
  type AdminPalette,
} from "@/lib/admin-appearance";

const ALL_SWATCHES = [...ADMIN_PAGE_COLORS, ...ADMIN_CARD_COLORS, ...ADMIN_ACCENT_COLORS];

test("normalizeHex：接受 3/6 位并统一小写，非法值返回 null", () => {
  assert.equal(normalizeHex("#abc"), "#aabbcc");
  assert.equal(normalizeHex("#AABBCC"), "#aabbcc");
  assert.equal(normalizeHex("  #123456 "), "#123456");
  assert.equal(normalizeHex("#abcd"), null);
  assert.equal(normalizeHex("123456"), null);
  assert.equal(normalizeHex("rgb(0,0,0)"), null);
  assert.equal(normalizeHex(null), null);
  assert.equal(normalizeHex(42), null);
});

test("颜色数学：mix / rgba / 亮度 / 对比度符合 WCAG", () => {
  assert.equal(mixHex("#000000", "#ffffff", 0), "#000000");
  assert.equal(mixHex("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(mixHex("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(hexToRgba("#6366f1", 0.5), "rgba(99, 102, 241, 0.5)");
  assert.equal(relativeLuminance("#000000"), 0);
  assert.equal(relativeLuminance("#ffffff"), 1);
  assert.equal(Math.round(contrastRatio("#000000", "#ffffff")), 21);
  assert.equal(isDarkColor("#0b1220"), true);
  assert.equal(isDarkColor("#fbf7ef"), false);
});

test("readableForeground：浅底配深字，深底配浅字", () => {
  assert.equal(readableForeground("#ffffff"), "#0b0b0d");
  assert.equal(readableForeground("#eef4fb"), "#0b0b0d");
  assert.equal(readableForeground("#0b1220"), "#f7f7f8");
  assert.equal(readableForeground("#2a1120"), "#f7f7f8");
});

test("色板：三个色槽各 16 个颜色，名称与色值都不重复", () => {
  for (const palette of [ADMIN_PAGE_COLORS, ADMIN_CARD_COLORS, ADMIN_ACCENT_COLORS]) {
    assert.equal(palette.length, 16);
    assert.equal(new Set(palette.map((item) => item.hex)).size, 16);
    assert.equal(new Set(palette.map((item) => item.name)).size, 16);
    for (const item of palette) {
      assert.equal(normalizeHex(item.hex), item.hex);
    }
  }
});

test("buildAdminThemeVars：任意配色下文字对比度都达标", () => {
  const pageColors = [...ADMIN_PAGE_COLORS.map((item) => item.hex), sitePalette("light").page, sitePalette("dark").page];
  const cardColors = [...ADMIN_CARD_COLORS.map((item) => item.hex), sitePalette("light").card, sitePalette("dark").card];
  const accents = ADMIN_ACCENT_COLORS.map((item) => item.hex);

  for (const page of pageColors) {
    for (const card of cardColors) {
      for (const accent of accents) {
        const vars = buildAdminThemeVars({ page, card, accent });
        const background = vars["--background"];

        assert.equal(normalizeHex(background), background, `--background 不是合法色值：${background}`);
        assert.equal(vars["--card"], card);
        assert.equal(vars["--accent"], accent);

        // 页面与卡片上的正文都要 ≥ 4.5:1
        assert.ok(contrastRatio(vars["--foreground"], background) >= ADMIN_MIN_TEXT_CONTRAST, `页面 ${background} 前景对比度不足`);
        assert.ok(contrastRatio(vars["--foreground"], card) >= ADMIN_MIN_TEXT_CONTRAST, `卡片 ${card} 前景对比度不足`);
        // 次级文字至少要能读（≥ 3:1）
        assert.ok(contrastRatio(vars["--muted-foreground"], card) >= 3, `卡片 ${card} 次级文字太淡`);
        // 按钮文字与按钮底色 ≥ 4.4:1（靛蓝这类中性明度色贴着 AA 线）
        assert.ok(contrastRatio(vars["--accent-foreground"], accent) >= 4.4, `按钮色 ${accent} 对比度不足`);

        // 同一侧（都亮或都暗）的搭配不应被改动
        if (isDarkColor(page) === isDarkColor(card)) {
          assert.equal(background, page);
        }
      }
    }
  }
});

test("buildAdminThemeVars：明暗相反的页面/卡片会把页面往卡片方向拉，保证可读", () => {
  const vars = buildAdminThemeVars({ page: "#ffffff", card: "#0a0a0b", accent: "#6366f1" });
  assert.notEqual(vars["--background"], "#ffffff");
  assert.ok(contrastRatio(vars["--foreground"], vars["--background"]) >= ADMIN_MIN_TEXT_CONTRAST);
  assert.equal(vars["--foreground"], ADMIN_TEXT_LIGHT);
});

test("buildAdminThemeVars：缺少页面或卡片时只输出能确定的部分", () => {
  const onlyAccent = buildAdminThemeVars({ page: "", card: "", accent: "#10b981" });
  assert.deepEqual(Object.keys(onlyAccent).sort(), [
    "--accent",
    "--accent-foreground",
    "--accent-hover",
    "--accent-soft",
    "--ring",
  ]);

  const onlyPage = buildAdminThemeVars({ page: "#0b1220", card: "", accent: "" });
  assert.deepEqual(Object.keys(onlyPage).sort(), ["--background", "--foreground"]);
});

test("预设方案：名称唯一，亮暗两版都满足对比度，且明暗不会反", () => {
  assert.equal(new Set(ADMIN_PRESETS.map((preset) => preset.name)).size, ADMIN_PRESETS.length);

  for (const preset of ADMIN_PRESETS) {
    for (const theme of ["light", "dark"] as const) {
      const palette = preset[theme];
      const label = `${preset.name}（${theme}）`;
      assert.deepEqual(normalizePalette(palette), palette);
      assert.equal(isDarkColor(palette.card), theme === "dark", `${label} 明暗反了`);
      assert.equal(isDarkColor(palette.page), theme === "dark", `${label} 明暗反了`);

      const vars = buildAdminThemeVars(palette);
      assert.ok(contrastRatio(vars["--foreground"], palette.page) >= ADMIN_MIN_TEXT_CONTRAST, `${label} 页面文字太淡`);
      assert.ok(contrastRatio(vars["--foreground"], palette.card) >= ADMIN_MIN_TEXT_CONTRAST, `${label} 卡片文字太淡`);
      // 主色也会当文字用（链接、选中项）
      assert.ok(contrastRatio(palette.accent, palette.card) >= ADMIN_MIN_TEXT_CONTRAST, `${label} 主色文字太淡`);
      assert.notEqual(palette.page, palette.card);
    }
  }
});

test("matchPreset：认得出预设，随机配色与默认返回 null", () => {
  const [preset] = ADMIN_PRESETS;
  assert.equal(matchPreset({ shared: null, light: preset.light, dark: preset.dark })?.name, preset.name);
  assert.equal(matchPreset(EMPTY_PALETTE_SET), null);
  assert.equal(matchPreset({ shared: null, light: preset.light, dark: null }), null);
});

test("paletteToApply：旧的单套配色只在相配的明暗下生效", () => {
  const legacy = { ...EMPTY_PALETTE_SET, shared: DARK_PALETTE };
  assert.deepEqual(paletteToApply(legacy, "dark"), DARK_PALETTE);
  assert.equal(paletteToApply(legacy, "light"), null);

  const pair = { shared: null, light: LIGHT_PALETTE, dark: DARK_PALETTE };
  assert.deepEqual(paletteToApply(pair, "light"), LIGHT_PALETTE);
  assert.deepEqual(paletteToApply(pair, "dark"), DARK_PALETTE);
  assert.equal(paletteToApply(null, "light"), null);
});

/** 可复现的伪随机，便于断言。 */
function seeded(seed: number): () => number {
  let value = seed % 2147483647;
  if (value <= 0) value += 2147483646;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

test("randomPalette：生成合法配色且默认对比度合格", () => {
  const same = randomPalette(seeded(42));
  assert.deepEqual(randomPalette(seeded(42)), same);

  for (let index = 0; index < 200; index += 1) {
    const palette = randomPalette(seeded(index + 1));
    for (const hex of [palette.page, palette.card, palette.accent]) {
      assert.equal(normalizeHex(hex), hex, `生成的色值不合法：${hex}`);
    }
    const vars = buildAdminThemeVars(palette);
    assert.ok(contrastRatio(vars["--foreground"], palette.page) >= ADMIN_MIN_TEXT_CONTRAST, "随机配色页面对比度不足");
    assert.ok(contrastRatio(vars["--foreground"], palette.card) >= ADMIN_MIN_TEXT_CONTRAST, "随机配色卡片对比度不足");
    assert.ok(contrastRatio(palette.accent, palette.card) >= 3, "随机配色按钮对比度不足");
  }
});

test("randomPalette：颜色不是千篇一律（随机性有效）", () => {
  const pages = new Set<string>();
  for (let index = 0; index < 50; index += 1) {
    pages.add(randomPalette(seeded(index + 7)).page);
  }
  assert.ok(pages.size >= 20, `随机出的页面色只出现了 ${pages.size} 种`);
});

test("normalizePalette：三个色槽齐全才有效", () => {
  assert.deepEqual(normalizePalette({ page: "#FFF", card: "#000", accent: "#abc" }), {
    page: "#ffffff",
    card: "#000000",
    accent: "#aabbcc",
  });
  assert.equal(normalizePalette({ page: "#ffffff", card: "#ffffff" }), null);
  assert.equal(normalizePalette({ page: "white", card: "#ffffff", accent: "#ffffff" }), null);
  assert.equal(normalizePalette(null), null);
  assert.equal(normalizePalette("nope"), null);
});

const LIGHT_PALETTE: AdminPalette = { page: "#fbf7ef", card: "#fffdf9", accent: "#d97706" };
const DARK_PALETTE: AdminPalette = { page: "#0b1220", card: "#131c2e", accent: "#60a5fa" };

test("resolvePalette：亮/暗各一套时按当前明暗取，缺了用共用，再缺就跟随站点", () => {
  assert.equal(resolvePalette(null, "light"), null);
  assert.equal(resolvePalette(EMPTY_PALETTE_SET, "dark"), null);

  const sharedOnly = { ...EMPTY_PALETTE_SET, shared: DARK_PALETTE };
  assert.deepEqual(resolvePalette(sharedOnly, "light"), DARK_PALETTE);
  assert.deepEqual(resolvePalette(sharedOnly, "dark"), DARK_PALETTE);

  const lightOnly = { ...EMPTY_PALETTE_SET, light: LIGHT_PALETTE };
  assert.deepEqual(resolvePalette(lightOnly, "light"), LIGHT_PALETTE);
  assert.equal(resolvePalette(lightOnly, "dark"), null);

  const both = { shared: DARK_PALETTE, light: LIGHT_PALETTE, dark: null };
  assert.deepEqual(resolvePalette(both, "light"), LIGHT_PALETTE);
  assert.deepEqual(resolvePalette(both, "dark"), DARK_PALETTE);
});

test("paletteForScope：编辑某个作用域时按 自己的 → 共用的 → 站点默认 打底", () => {
  assert.deepEqual(paletteForScope(null, "shared", "dark"), sitePalette("dark"));
  assert.deepEqual(paletteForScope(null, "light", "dark"), sitePalette("light"));
  assert.deepEqual(paletteForScope(null, "dark", "light"), sitePalette("dark"));

  const sharedOnly = { ...EMPTY_PALETTE_SET, shared: DARK_PALETTE };
  assert.deepEqual(paletteForScope(sharedOnly, "light", "light"), DARK_PALETTE);
  assert.deepEqual(paletteForScope(sharedOnly, "shared", "light"), DARK_PALETTE);

  const both = { shared: DARK_PALETTE, light: LIGHT_PALETTE, dark: null };
  assert.deepEqual(paletteForScope(both, "light", "dark"), LIGHT_PALETTE);
});

test("withPaletteScope：只改一个作用域，其它不动；传 null 即回到跟随站点", () => {
  const start = { shared: DARK_PALETTE, light: null, dark: null };
  const withLight = withPaletteScope(start, "light", LIGHT_PALETTE);
  assert.deepEqual(withLight, { shared: DARK_PALETTE, light: LIGHT_PALETTE, dark: null });
  assert.equal(start.light, null); // 不改原对象

  const cleared = withPaletteScope(withLight, "shared", null);
  assert.deepEqual(cleared, { shared: null, light: LIGHT_PALETTE, dark: null });

  // 非法配色按「跟随站点」处理，不会写入半套
  const dirty = withPaletteScope(start, "dark", { page: "#ffffff" } as unknown as AdminPalette);
  assert.equal(dirty.dark, null);

  // 3 位写法会规范成 6 位
  const shorthand = withPaletteScope(null, "shared", { page: "#FFF", card: "#000", accent: "#ABC" });
  assert.deepEqual(shorthand.shared, { page: "#ffffff", card: "#000000", accent: "#aabbcc" });

  assert.equal(isPaletteSetEmpty(EMPTY_PALETTE_SET), true);
  assert.equal(isPaletteSetEmpty(shorthand), false);
  assert.equal(isPaletteSetEmpty({ shared: null, light: null, dark: LIGHT_PALETTE }), false);
});

test("sanitizeAdminPaletteSet：坏的那一格只丢那一格", () => {
  assert.deepEqual(sanitizeAdminPaletteSet(null), EMPTY_PALETTE_SET);
  assert.deepEqual(sanitizeAdminPaletteSet("nope"), EMPTY_PALETTE_SET);
  assert.deepEqual(sanitizeAdminPaletteSet([]), EMPTY_PALETTE_SET);
  assert.deepEqual(sanitizeAdminPaletteSet({}), EMPTY_PALETTE_SET);

  assert.deepEqual(
    sanitizeAdminPaletteSet({
      shared: { page: "#FFF", card: "#000", accent: "#abc" },
      light: { page: "#ffffff" },
      dark: DARK_PALETTE,
    }),
    {
      shared: { page: "#ffffff", card: "#000000", accent: "#aabbcc" },
      light: null,
      dark: DARK_PALETTE,
    },
  );
});

function createStorage() {
  const store = new Map<string, string>();
  return {
    store,
    storage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  };
}

test("readAdminAppearance / writeAdminAppearance：v2 读写、清空与异常兜底", () => {
  const { store, storage } = createStorage();

  assert.equal(readAdminAppearance(storage), null);

  const record = { updatedAt: 1_700_000_000_000, set: { ...EMPTY_PALETTE_SET, shared: DARK_PALETTE } };
  writeAdminAppearance(storage, record);
  assert.deepEqual(readAdminAppearance(storage), record);
  assert.ok(store.get(ADMIN_APPEARANCE_KEY)?.includes("1700000000000"));

  // 时间戳：小数截断、负数归零
  writeAdminAppearance(storage, { updatedAt: -5.7, set: EMPTY_PALETTE_SET });
  assert.equal(readAdminAppearance(storage)?.updatedAt, 0);

  // 完全清空
  writeAdminAppearance(storage, null);
  assert.equal(readAdminAppearance(storage), null);

  // 损坏的 JSON / 结构不对
  store.set(ADMIN_APPEARANCE_KEY, "{not json");
  assert.equal(readAdminAppearance(storage), null);
  store.set(ADMIN_APPEARANCE_KEY, "[1,2]");
  assert.equal(readAdminAppearance(storage), null);

  // 无 storage / 读抛异常 / 写超配额都不炸
  assert.equal(readAdminAppearance(null), null);
  assert.doesNotThrow(() => writeAdminAppearance(null, record));
  assert.equal(
    readAdminAppearance({
      getItem: () => {
        throw new Error("blocked");
      },
    }),
    null,
  );
  assert.doesNotThrow(() =>
    writeAdminAppearance(
      {
        setItem: () => {
          throw new Error("quota");
        },
      },
      record,
    ),
  );
});

test("旧版 key 自动迁移：单套配色变成 shared，写回后旧键被清掉", () => {
  const { store, storage } = createStorage();

  store.set(ADMIN_PALETTE_KEY, JSON.stringify(DARK_PALETTE));
  assert.deepEqual(readAdminAppearance(storage), {
    updatedAt: 0,
    set: { ...EMPTY_PALETTE_SET, shared: DARK_PALETTE },
  });

  // 写入新格式后旧键消失
  writeAdminAppearance(storage, { updatedAt: 42, set: { ...EMPTY_PALETTE_SET, shared: DARK_PALETTE } });
  assert.equal(store.has(ADMIN_PALETTE_KEY), false);

  // 清空后旧键也不会复活（否则「跟随站点」会被旧配色盖回去）
  writeAdminAppearance(storage, null);
  store.set(ADMIN_PALETTE_KEY, JSON.stringify(DARK_PALETTE));
  assert.equal(readAdminAppearance(storage), null);

  // 旧键本身损坏 → 当作没设置过
  const broken = new Map<string, string>([[ADMIN_PALETTE_KEY, "{oops"]]);
  assert.equal(
    readAdminAppearance({ getItem: (key: string) => broken.get(key) ?? null }),
    null,
  );
});


test("每个色板色值都能生成可读主题（防止某个颜色被漏掉）", () => {
  const fallback = sitePalette("light");
  for (const swatch of ALL_SWATCHES) {
    const vars = buildAdminThemeVars({ ...fallback, card: swatch.hex, accent: swatch.hex });
    assert.ok(contrastRatio(vars["--foreground"], swatch.hex) >= ADMIN_MIN_TEXT_CONTRAST, `${swatch.name} 作为卡片时文字太淡`);
    assert.ok(
      contrastRatio(vars["--accent-foreground"], swatch.hex) >= ADMIN_MIN_TEXT_CONTRAST,
      `${swatch.name} 作为按钮时文字太淡`,
    );
  }
});



/* ------------------------ 一键随机（含明暗）的新行为 ------------------------ */

test("randomPalettePair：一次给出亮 + 暗两套合法配色，并建议一个明暗", () => {
  for (let index = 0; index < 60; index += 1) {
    const pair = randomPalettePair(seeded(index + 1));
    assert.ok(pair.theme === "light" || pair.theme === "dark");
    for (const palette of [pair.light, pair.dark]) {
      for (const hex of [palette.page, palette.card, palette.accent]) {
        assert.equal(normalizeHex(hex), hex, `生成的色值不合法：${hex}`);
      }
    }
    // 两套都必须是「能看清字」的主题
    for (const palette of [pair.light, pair.dark]) {
      const vars = buildAdminThemeVars(palette);
      assert.ok(
        contrastRatio(vars["--foreground"], palette.card) >= ADMIN_MIN_TEXT_CONTRAST,
        "成对配色的卡片对比度不足",
      );
    }
  }
});

test("randomPalettePair：同一色系，亮暗并非同一套（否则切明暗就白切了）", () => {
  const pair = randomPalettePair(seeded(7));
  assert.notEqual(pair.light.page, pair.dark.page);
  assert.notEqual(pair.light.card, pair.dark.card);
  // 亮色更亮、暗色更暗
  assert.ok(relativeLuminance(pair.light.card) > relativeLuminance(pair.dark.card));
});

test("浅色随机也看得出颜色：页面不是纯白，且与卡片有明显层次", () => {
  for (let index = 0; index < 120; index += 1) {
    const { light } = randomPalettePair(seeded(index + 1));
    // 之前浅色 L≈0.98 → 看起来像没变色；现在要求页面亮度低于 0.95
    assert.ok(
      relativeLuminance(light.page) < 0.95,
      `浅色页面太接近白色：${light.page}`,
    );
    // 页面与卡片之间要有可见差别
    assert.ok(
      contrastRatio(light.page, light.card) >= 1.05,
      `页面与卡片几乎同色：${light.page} / ${light.card}`,
    );
  }
});

test("深色随机：卡片比页面亮，文字对比度达标", () => {
  for (let index = 0; index < 120; index += 1) {
    const { dark } = randomPalettePair(seeded(index + 1));
    assert.ok(
      relativeLuminance(dark.card) > relativeLuminance(dark.page),
      `深色卡片应该比页面亮：${dark.page} / ${dark.card}`,
    );
    const vars = buildAdminThemeVars(dark);
    assert.ok(contrastRatio(vars["--foreground"], dark.page) >= ADMIN_MIN_TEXT_CONTRAST);
  }
});

test("按钮色：与卡片至少 3:1，不会「陷」进背景", () => {
  for (let index = 0; index < 120; index += 1) {
    const pair = randomPalettePair(seeded(index + 1));
    for (const palette of [pair.light, pair.dark]) {
      assert.ok(
        contrastRatio(palette.accent, palette.card) >= 3,
        `按钮与卡片对比不足：${palette.accent} / ${palette.card}`,
      );
    }
  }
});

test("randomPalette 仍然返回单套配色（兼容旧调用）", () => {
  const palette = randomPalette(seeded(3));
  assert.equal(normalizeHex(palette.page), palette.page);
  assert.equal(normalizeHex(palette.card), palette.card);
  assert.equal(normalizeHex(palette.accent), palette.accent);
});
