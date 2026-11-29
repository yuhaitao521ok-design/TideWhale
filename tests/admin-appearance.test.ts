import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ADMIN_ACCENT_COLORS,
  ADMIN_CARD_COLORS,
  ADMIN_PAGE_COLORS,
  ADMIN_PALETTE_KEY,
  ADMIN_PRESETS,
  ADMIN_MIN_TEXT_CONTRAST,
  ADMIN_TEXT_LIGHT,
  buildAdminThemeVars,
  contrastRatio,
  hexToRgba,
  isDarkColor,
  mixHex,
  normalizeHex,
  normalizePalette,
  randomPalette,
  readableForeground,
  readAdminPalette,
  relativeLuminance,
  sitePalette,
  writeAdminPalette,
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

test("预设方案：10 套，名称唯一，且每套都满足对比度要求", () => {
  assert.equal(ADMIN_PRESETS.length, 10);
  assert.equal(new Set(ADMIN_PRESETS.map((preset) => preset.name)).size, 10);

  for (const preset of ADMIN_PRESETS) {
    const palette: AdminPalette = {
      page: preset.page,
      card: preset.card,
      accent: preset.accent,
    };
    assert.equal(normalizePalette(palette)?.page, preset.page);

    const vars = buildAdminThemeVars(palette);
    assert.ok(contrastRatio(vars["--foreground"], preset.page) >= ADMIN_MIN_TEXT_CONTRAST, `${preset.name} 页面文字太淡`);
    assert.ok(contrastRatio(vars["--foreground"], preset.card) >= ADMIN_MIN_TEXT_CONTRAST, `${preset.name} 卡片文字太淡`);
    assert.ok(contrastRatio(preset.accent, preset.card) >= 3, `${preset.name} 按钮陷进卡片里`);

    // 页面与卡片要能看出层次（不是同一种颜色）
    assert.notEqual(preset.page, preset.card);
  }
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

test("readAdminPalette / writeAdminPalette：读写、清空与异常兜底", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  };

  const palette = { page: "#0b1220", card: "#131c2e", accent: "#60a5fa" };
  writeAdminPalette(storage, palette);
  assert.deepEqual(readAdminPalette(storage), palette);
  assert.equal(store.get(ADMIN_PALETTE_KEY), JSON.stringify(palette));

  // 跟随站点 → 写空串，读回 null
  writeAdminPalette(storage, null);
  assert.equal(readAdminPalette(storage), null);

  // 损坏的 JSON
  store.set(ADMIN_PALETTE_KEY, "{not json");
  assert.equal(readAdminPalette(storage), null);

  // 半套配色直接作废
  store.set(ADMIN_PALETTE_KEY, JSON.stringify({ page: "#ffffff" }));
  assert.equal(readAdminPalette(storage), null);

  // 无 storage / 抛异常
  assert.equal(readAdminPalette(null), null);
  assert.doesNotThrow(() => writeAdminPalette(null, palette));
  assert.equal(
    readAdminPalette({
      getItem: () => {
        throw new Error("blocked");
      },
    }),
    null,
  );
  assert.doesNotThrow(() =>
    writeAdminPalette(
      {
        setItem: () => {
          throw new Error("quota");
        },
      },
      palette,
    ),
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

