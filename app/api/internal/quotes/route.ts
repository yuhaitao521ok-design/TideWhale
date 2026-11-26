import { NextResponse, type NextRequest } from "next/server";

import { jsonError, parseSymbols } from "@/lib/http";
import { isInternalAuthorized } from "@/lib/internal";
import { loadQuotes } from "@/lib/market";
import { MAX_QUOTE_SYMBOLS } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/internal/quotes?symbols=AAPL,MSFT
 *
 * Jobs Worker only. `INTERNAL_API_TOKEN` must be configured (Worker secret) and
 * sent as `X-Internal-Token`; otherwise the endpoint stays invisible (404).
 */
export async function GET(request: NextRequest) {
  const expected = process.env.INTERNAL_API_TOKEN;
  if (!expected) {
    return jsonError("内部接口未启用", 404, "internal_disabled");
  }
  if (!isInternalAuthorized(request.headers.get("x-internal-token"), expected)) {
    return jsonError("未授权的内部请求", 401, "unauthorized");
  }

  const symbols = parseSymbols(request.nextUrl.searchParams.get("symbols"), MAX_QUOTE_SYMBOLS);
  if (symbols.length === 0) {
    return jsonError("请提供至少一个股票代码", 400, "invalid_request");
  }

  try {
    const data = await loadQuotes(symbols);
    return NextResponse.json(
      {
        quotes: data.quotes.map((quote) => ({ symbol: quote.symbol, price: quote.price })),
        errors: data.errors,
        fetchedAt: data.fetchedAt,
        provider: data.provider,
        stale: data.stale,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return jsonError(
      error instanceof Error ? error.message : "报价获取失败",
      502,
      "quote_failed",
    );
  }
}
