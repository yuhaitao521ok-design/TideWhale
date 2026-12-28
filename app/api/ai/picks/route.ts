import { NextResponse, type NextRequest } from "next/server";

import { extractJson, hasInsightLlm } from "@/lib/ai";
import {
  AI_PICKS_RANGE,
  AI_PICKS_SYSTEM_PROMPT,
  aiPicksCacheKey,
  buildPickFactor,
  buildPickPrompt,
  parseAiPicks,
  resolveCandidateSymbols,
  type PickFactor,
} from "@/lib/ai-picks";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";
import { cached } from "@/lib/cache";
import { chat, LlmError, resolveConfig } from "@/lib/llm";
import { loadChart } from "@/lib/market";
import { resolvePlatformIdentity } from "@/lib/platform-auth";
import { canUseAiPicks } from "@/lib/platform-roles";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 同时拉几只标的的日线（Yahoo 对并发敏感，6 比较稳） */
const CHART_CONCURRENCY = 6;
/** 结果新鲜 10 分钟，过期后 30 分钟内仍可先返回旧值并在后台刷新 */
const FRESH_SECONDS = 600;
const STALE_SECONDS = 1800;

/** 小并发 map（顺序无关，失败的一只不影响其它） */
async function mapLimit<T, R>(items: readonly T[], limit: number, worker: (item: T) => Promise<R>) {
  const output = new Array<R>(items.length);
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      output[index] = await worker(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length || 1) }, run));
  return output;
}

/** 候选池 → 因子快照（拉不到的标的直接跳过） */
async function loadFactors(symbols: readonly string[]): Promise<PickFactor[]> {
  const rows = await mapLimit(symbols, CHART_CONCURRENCY, async (symbol) => {
    try {
      const chart = await loadChart(symbol, AI_PICKS_RANGE, "1d");
      return buildPickFactor(symbol, chart.points);
    } catch {
      return null;
    }
  });
  return rows.filter((row): row is PickFactor => row !== null);
}

/**
 * GET /api/ai/picks[?symbols=AAPL,MSFT] — 会员专享的 AI 选股。
 *
 * 权限：登录 + VIP 1 及以上（管理员放行），与页面用同一个 `canUseAiPicks()`；
 * 计费：同一候选池 10 分钟内只调用一次模型；每用户 10 分钟最多 6 次触发。
 */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  const { supabase, commit } = createRouteSupabase(request);
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return commit(
      NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
    );
  }

  const identity = await resolvePlatformIdentity({
    id: userData.user.id,
    email: userData.user.email,
  });
  if (!canUseAiPicks(identity.role)) {
    return commit(
      NextResponse.json({ error: "AI 选股是 VIP 1 专属功能", code: "vip_required" }, { status: 403 }),
    );
  }

  const limited = rateLimitResponse(request, {
    scope: "ai-picks",
    rule: { limit: 6, windowMs: 600_000 },
    identity: identity.userId,
  });
  if (limited) return commit(new NextResponse(limited.body, limited));

  if (!hasInsightLlm()) {
    return commit(
      NextResponse.json(
        { error: "未配置 AI 服务密钥，AI 选股暂不可用", code: "llm_unavailable" },
        { status: 503 },
      ),
    );
  }

  const extra = (request.nextUrl.searchParams.get("symbols") ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 8);
  const candidates = resolveCandidateSymbols(extra);
  const config = resolveConfig("insight");

  try {
    const result = await cached(
      aiPicksCacheKey(candidates, config.provider, config.model),
      FRESH_SECONDS,
      STALE_SECONDS,
      async () => {
        const factors = await loadFactors(candidates);
        if (factors.length < 3) throw new Error("insufficient_market_data");

        const { content, model, provider, citations } = await chat(
          "insight",
          [
            { role: "system", content: AI_PICKS_SYSTEM_PROMPT },
            { role: "user", content: buildPickPrompt(factors) },
          ],
          { feature: "picks", maxTokens: 1200, temperature: 0.3 },
        );

        const parsed = parseAiPicks(extractJson(content), factors.map((item) => item.symbol));
        if (!parsed) throw new Error("invalid_model_output");

        return { ...parsed, factors, provider, model, citations, generatedAt: new Date().toISOString() };
      },
    );

    return commit(
      NextResponse.json(
        { ...result.value, cached: result.cached, stale: result.stale },
        { headers: { "Cache-Control": "private, no-store" } },
      ),
    );
  } catch (error) {
    if (error instanceof LlmError && error.code === "rate_limited") {
      return commit(NextResponse.json({ error: error.message, code: "llm_quota" }, { status: 429 }));
    }
    const message = error instanceof Error ? error.message : "";
    const code =
      message === "invalid_model_output"
        ? "invalid_model_output"
        : message === "insufficient_market_data"
          ? "insufficient_market_data"
          : "ai_picks_failed";
    return commit(
      NextResponse.json(
        { error: "AI 选股生成失败，请稍后重试", code },
        { status: code === "insufficient_market_data" ? 503 : 502 },
      ),
    );
  }
}
