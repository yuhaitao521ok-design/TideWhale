import { test } from "node:test";
import assert from "node:assert/strict";

import {
  HEAT_NEUTRAL_CUTOFF,
  correlationHeatColor,
  heatContrast,
  heatLegendGradient,
  heatLightness,
  heatLuminance,
  heatMix,
  heatNeutral,
  heatTextColor,
} from "@/lib/heat-scale";

const SAMPLES = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
/** 色阶锚点：每档之间应该有明显、且大致相等的感知差 */
const STOPS = [0.15, 0.3, 0.45, 0.6, 0.8, 1];

test("相关性色阶：接近 0 与样本不足都用中性色，不涂红绿", () => {
  for (const theme of ["light", "dark"] as const) {
    assert.deepEqual(correlationHeatColor(null, theme), heatNeutral(theme));
    assert.deepEqual(correlationHeatColor(0, theme), heatNeutral(theme));
    assert.deepEqual(correlationHeatColor(0.04, theme), heatNeutral(theme));
    assert.deepEqual(correlationHeatColor(-0.04, theme), heatNeutral(theme));
    assert.equal(HEAT_NEUTRAL_CUTOFF, 0.05);

    // 0.05 起才开始上色
    assert.notEqual(correlationHeatColor(0.05, theme).background, heatNeutral(theme).background);
    // 正负两侧用不同色相
    assert.notEqual(
      correlationHeatColor(0.5, theme).background,
      correlationHeatColor(-0.5, theme).background,
    );
  }
});

test("相关性色阶：|r| 越大颜色越重（亮色变深、暗色变亮），单调且无回头", () => {
  const positiveLight = SAMPLES.map((v) => heatLightness(correlationHeatColor(v, "light").background));
  for (let i = 1; i < positiveLight.length; i += 1) {
    assert.ok(
      positiveLight[i] < positiveLight[i - 1],
      `亮色主题正相关应在 ${SAMPLES[i - 1]} → ${SAMPLES[i]} 变深`,
    );
  }

  const positiveDark = SAMPLES.map((v) => heatLightness(correlationHeatColor(v, "dark").background));
  for (let i = 1; i < positiveDark.length; i += 1) {
    assert.ok(
      positiveDark[i] > positiveDark[i - 1],
      `暗色主题正相关应在 ${SAMPLES[i - 1]} → ${SAMPLES[i]} 变亮`,
    );
  }
});

test("相关性色阶：正负两侧强度对称（同 |r| 看起来一样重）", () => {
  for (const theme of ["light", "dark"] as const) {
    for (const magnitude of SAMPLES) {
      const pos = heatLightness(correlationHeatColor(magnitude, theme).background);
      const neg = heatLightness(correlationHeatColor(-magnitude, theme).background);
      assert.ok(
        Math.abs(pos - neg) <= 1,
        `${theme} 主题 ${magnitude} 处正负 L* 差 ${Math.abs(pos - neg).toFixed(2)} 过大`,
      );
    }
  }
});

test("相关性色阶：任意格子的数字都能看清（对比度 ≥ 4.5）", () => {
  for (const theme of ["light", "dark"] as const) {
    for (const magnitude of SAMPLES) {
      for (const value of [magnitude, -magnitude]) {
        const cell = correlationHeatColor(value, theme);
        const ratio = heatContrast(cell.color, cell.background);
        assert.ok(ratio >= 4.5, `${theme} 主题 ${value} 的对比度只有 ${ratio.toFixed(2)}`);
      }
    }
    const neutral = heatNeutral(theme);
    assert.ok(heatContrast(neutral.color, neutral.background) >= 4.5);
  }
});

test("相关性色阶：相邻档位之间有可分辨的色差（不是整片同色）", () => {
  for (const theme of ["light", "dark"] as const) {
    for (const sign of [1, -1] as const) {
      const lightness = STOPS.map((v) =>
        heatLightness(correlationHeatColor(v * sign, theme).background),
      );
      for (let i = 1; i < lightness.length; i += 1) {
        const delta = Math.abs(lightness[i] - lightness[i - 1]);
        assert.ok(
          delta >= 8,
          `${theme} 主题 ${sign > 0 ? "正" : "负"}相关 ${STOPS[i - 1]} → ${STOPS[i]} 的 L* 差只有 ${delta.toFixed(1)}`,
        );
      }
    }
  }
});

test("热力图色阶工具：mix / 文字色 / 图例渐变", () => {
  assert.equal(heatMix("#000000", "#ffffff", 0), "#000000");
  assert.equal(heatMix("#000000", "#ffffff", 1), "#ffffff");
  assert.equal(heatMix("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(heatTextColor("#ffffff"), "#000000");
  assert.equal(heatTextColor("#0a0a0b"), "#ffffff");
  assert.equal(heatContrast("#000000", "#ffffff"), 21);

  const gradient = heatLegendGradient("light");
  assert.ok(gradient.startsWith("linear-gradient(90deg, "));
  assert.ok(gradient.includes("%"));
  assert.notEqual(heatLegendGradient("light"), heatLegendGradient("dark"));
});
