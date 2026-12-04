import assert from "node:assert/strict";
import test from "node:test";

import {
  AI_PICKS_MAX_AVOID,
  AI_PICKS_MAX_PICKS,
  aiPicksCacheKey,
  buildPickFactor,
  buildPickPrompt,
  formatPickFacts,
  parseAiPicks,
  resolveCandidateSymbols,
  type PickFactor,
} from "@/lib/ai-picks";
import { canUseAiPicks, vipRank } from "@/lib/platform-roles";
import type { ChartPoint } from "@/lib/types";

function makeSeries(count: number, step: number): ChartPoint[] {
  const points: ChartPoint[] = [];
  let price = 100;
  for (let index = 0; index < count; index += 1) {
    price *= 1 + step + Math.sin(index / 7) * 0.01;
    points.push({
      t: Date.UTC(2024, 0, 2) / 1000 + index * 86_400,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 1_000_000,
    });
  }
  return points;
}

/* --------------------------------- 权限 ---------------------------------- */

test("AI 选股门槛：VIP 1 起，管理员放行，普通用户 / 未登录不放行", () => {
  assert.equal(canUseAiPicks("vip1"), true);
  assert.equal(canUseAiPicks("vip2"), true);
  assert.equal(canUseAiPicks("vip3"), true);
  assert.equal(canUseAiPicks("admin"), true);
  assert.equal(canUseAiPicks("super_admin"), true);
  assert.equal(canUseAiPicks("user"), false);
  assert.equal(canUseAiPicks(null), false);
  assert.equal(canUseAiPicks(undefined), false);
});

test("VIP 等级数字：普通用户为 0，等级随层级递增", () => {
  assert.equal(vipRank("user"), 0);
  assert.equal(vipRank("vip1"), 1);
  assert.equal(vipRank("vip2"), 2);
  assert.equal(vipRank("vip3"), 3);
  assert.equal(vipRank("admin"), 0); // 管理员权限不走 VIP 等级，由 canAccessConsole 决定
});

/* -------------------------------- 因子快照 -------------------------------- */

test("因子快照：上涨序列给出正动量、位置靠上", () => {
  const factor = buildPickFactor("TEST", makeSeries(120, 0.002));
  assert.ok(factor);
  assert.equal(factor.symbol, "TEST");
  assert.equal(factor.samples, 120);
  assert.ok(factor.last !== null && factor.last > 100);
  assert.ok(factor.ret20 !== null && factor.ret20 > 0);
  assert.ok(factor.ret60 !== null && factor.ret60 > 0);
  assert.ok(factor.position !== null && factor.position > 50);
  assert.ok(factor.maxDrawdown !== null && factor.maxDrawdown <= 0);
});

test("因子快照：下跌序列给出负动量、位置靠下", () => {
  const factor = buildPickFactor("DOWN", makeSeries(120, -0.002));
  assert.ok(factor);
  assert.ok(factor.ret60 !== null && factor.ret60 < 0);
  assert.ok(factor.position !== null && factor.position < 50);
});

test("因子快照：数据不足 30 根直接丢弃", () => {
  assert.equal(buildPickFactor("SHORT", makeSeries(20, 0.002)), null);
  assert.equal(buildPickFactor("EMPTY", []), null);
});

test("因子表文本：包含表头与每个代码，缺失值写 n/a", () => {
  const factors: PickFactor[] = [
    { symbol: "AAPL", last: 200, ret20: 3.2, ret60: -1.5, volatility: 22, maxDrawdown: -8, position: 72, samples: 120 },
    { symbol: "MSFT", last: null, ret20: null, ret60: null, volatility: null, maxDrawdown: null, position: null, samples: 40 },
  ];
  const text = formatPickFacts(factors);
  assert.match(text, /symbol \| last \| ret20%/);
  assert.match(text, /AAPL \| 200\.00 \| 3\.2 \| -1\.5/);
  assert.match(text, /MSFT \| n\/a \| n\/a/);

  const prompt = buildPickPrompt(factors);
  assert.match(prompt, /不得新增代码/);
  assert.match(prompt, /"picks"/);

/* ------------------------------ 模型输出校验 ------------------------------ */

test("输出校验：表外代码、重复代码、越界分数都会被处理掉", () => {
  const parsed = parseAiPicks(
    {
      marketView: "  市场偏强，但要防回撤  ",
      picks: [
        { symbol: "aapl", score: 88.6, horizon: "1-3 个月", thesis: "趋势向上", catalysts: ["新品"], risks: ["估值"] },
        { symbol: "AAPL", score: 40, thesis: "重复，应被去掉" },
        { symbol: "TSLA", score: 130, thesis: "分数越界" },
        { symbol: "NOT_IN_POOL", score: 99, thesis: "表外，应被丢掉" },
        { symbol: "MU", score: "72", thesis: "字符串分数" },
        null,
        "junk",
      ],
      avoid: [
        { symbol: "INTC", reason: "表外" },
        { symbol: "AAPL", reason: "已推荐，不能同时回避" },
        { symbol: "NVDA", reason: "涨幅过大" },
      ],
    },
    ["AAPL", "TSLA", "MU", "NVDA"],
  );

  assert.ok(parsed);
  assert.equal(parsed.marketView, "市场偏强，但要防回撤");
  assert.deepEqual(
    parsed.picks.map((pick) => pick.symbol),
    ["TSLA", "AAPL", "MU"],
  );
  // 89 / 100 硬夹紧，字符串分数也能解析
  assert.deepEqual(
    parsed.picks.map((pick) => pick.score),
    [100, 89, 72],
  );
  assert.deepEqual(
    parsed.avoid.map((item) => item.symbol),
    ["NVDA"],
  );
  assert.ok(parsed.picks.length <= AI_PICKS_MAX_PICKS);
  assert.ok(parsed.avoid.length <= AI_PICKS_MAX_AVOID);
});

test("输出校验：一条有效推荐都没有时返回 null（调用方走降级文案）", () => {
  assert.equal(parseAiPicks(null, ["AAPL"]), null);
  assert.equal(parseAiPicks({}, ["AAPL"]), null);
  assert.equal(parseAiPicks({ picks: [] }, ["AAPL"]), null);
  assert.equal(parseAiPicks({ picks: [{ symbol: "ZZZ", score: 90 }] }, ["AAPL"]), null);
});

test("输出校验：文本截断，列表数量受限", () => {
  const long = "字".repeat(400);
  const parsed = parseAiPicks(
    {
      marketView: "市".repeat(900),
      picks: [
        {
          symbol: "AAPL",
          score: 50,
          horizon: long,
          thesis: long,
          catalysts: [long, long, long, long],
          risks: [long],
        },
      ],
    },
    ["AAPL"],
  );
  assert.ok(parsed);
  assert.equal(parsed.marketView.length, 600);
  assert.equal(parsed.picks[0].thesis.length, 160);
  assert.equal(parsed.picks[0].horizon.length, 24);
  assert.equal(parsed.picks[0].catalysts.length, 3);
  assert.equal(parsed.picks[0].catalysts[0].length, 80);
});

/* -------------------------------- 候选池 --------------------------------- */

test("候选池：默认 24 只有效代码且不重复", () => {
  const base = resolveCandidateSymbols();
  assert.equal(base.length, 24);
  assert.equal(new Set(base).size, 24);
});

test("候选池：重复代码只保留一次，非法代码被丢弃", () => {
  const deduped = resolveCandidateSymbols(["NVDA", "nvda"]);
  assert.equal(deduped.filter((symbol) => symbol === "NVDA").length, 1);

  const bad = resolveCandidateSymbols(["not a symbol", "<script>"]);
  assert.ok(!bad.some((symbol) => symbol.includes(" ")));
  assert.ok(!bad.some((symbol) => symbol.includes("<")));
  assert.ok(bad.length <= 24);
});

test("缓存 key：与候选池顺序无关，换池子 / 换模型会变", () => {
  const a = aiPicksCacheKey(["AAPL", "MSFT"], "perplexity", "sonar");
  const b = aiPicksCacheKey(["MSFT", "AAPL"], "perplexity", "sonar");
  const c = aiPicksCacheKey(["AAPL", "MSFT"], "deepseek", "sonar");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^ai-picks:perplexity:sonar:/);
});

});
