import { NextResponse, type NextRequest } from "next/server";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";
import { loadChart } from "@/lib/market";
import { cached } from "@/lib/cache";
import { hasInsightLlm, insightModel, insightProvider, llmInsight } from "@/lib/ai";
import { insightModelChoices } from "@/lib/llm";
import { errorStatus, jsonError } from "@/lib/http";
import { rateLimitResponse } from "@/lib/rate-limit";
import { RANGE_CONFIG, isRangeKey, isValidSymbol, normalizeSymbol } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_POINTS_FOR_EXTREMES = 2000;

/**
 * GET /api/insight?symbol=AAPL&range=1M[&model=…] — AI 解读。
 * model 只接受 /api/ai/models 列出的模型；不传则自动选择。
 *
 * 每次未命中缓存都会消耗模型额度，因此启用登录时必须先登录，并按用户限流；
 * 匿名模式（AUTH_ENABLED=0，本地开发）不校验登录，按 IP 限流。
 */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) return handleInsight(request, null);

  const { supabase, commit } = createRouteSupabase(request);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return commit(jsonError("请先登录", 401, "unauthorized"));
  return commit(await handleInsight(request, data.user.id));
}

async function handleInsight(request: NextRequest, userId: string | null): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const symbol = normalizeSymbol(params.get("symbol") ?? "");
  const rangeParam = params.get("range") ?? "1M";

  if (!symbol || !isValidSymbol(symbol)) {
    return jsonError("请提供有效的股票代码，例如 ?symbol=AAPL", 400, "invalid_request");
  }
  if (!isRangeKey(rangeParam)) {
    return jsonError("不支持的周期参数", 400, "invalid_request");
  }

  if (!hasInsightLlm()) {
    return jsonError(
      "未配置 AI 服务密钥，AI 解读不可用。请在环境变量中配置 LLM_API_KEY（或对应 provider 的密钥）后重启服务。",
      501,
      "missing_perplexity_key",
    );
  }

  const pickedModel = params.get("model") || undefined;
  if (pickedModel && !insightModelChoices().includes(pickedModel)) {
    return jsonError("不支持的模型，请重新选择", 400, "invalid_request");
  }

  const limited = rateLimitResponse(request, {
    scope: "insight",
    rule: { limit: 6, windowMs: 600_000 },
    identity: userId,
  });
  if (limited) return new NextResponse(limited.body, limited);

  const range = rangeParam.toUpperCase() as keyof typeof RANGE_CONFIG;

  try {
    const chart = await loadChart(symbol, range);
    const points = chart.points.slice(-MAX_POINTS_FOR_EXTREMES);
    const first = points[0];
    const last = points[points.length - 1];
    const highs = points.map((point) => point.high ?? point.close);
    const lows = points.map((point) => point.low ?? point.close);

    const context = {
      symbol: chart.symbol,
      name: chart.name,
      range,
      rangeLabel: RANGE_CONFIG[range].label,
      currency: chart.currency,
      price: chart.meta.price,
      changePercent: chart.meta.changePercent,
      periodChangePercent:
        first && last && first.close !== 0 ? ((last.close - first.close) / first.close) * 100 : null,
      periodHigh: Math.max(...highs),
      periodLow: Math.min(...lows),
      week52High: chart.meta.week52High,
      week52Low: chart.meta.week52Low,
      volume: chart.meta.volume,
    };

    // 缓存 key 带上 provider/model，切换模型后不会命中旧缓存
    const cacheKey = `insight:${symbol}:${range}:${insightProvider()}:${pickedModel ?? `auto:${insightModel()}`}`;
    const result = await cached(cacheKey, 600, 3600, () => llmInsight(context, pickedModel));

    return NextResponse.json(
      { ...result.value, cached: result.cached },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const { status, message, code } = errorStatus(error);
    return jsonError(message, status, code);
  }
}
