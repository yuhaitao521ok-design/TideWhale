/**
 * Internal quote loading that isolates per-symbol failures.
 *
 * `/api/internal/quotes` is what the alerts Worker calls. A mixed batch such as
 * `BTC-USD,SKHY` used to 502 as a whole, which made `evaluate_price_alerts`
 * skip every symbol (`evaluated: 0`). This helper returns whatever succeeded
 * and records the rest in `errors`.
 */

export interface InternalQuote {
  symbol: string;
  price: number;
}

export interface InternalQuoteError {
  symbol: string;
  message: string;
}

export interface InternalQuoteLoad {
  quotes: InternalQuote[];
  errors: InternalQuoteError[];
  fetchedAt: string;
  provider: string;
  stale: boolean;
}

export type QuoteLoader = (symbols: string[]) => Promise<{
  quotes: Array<{ symbol: string; price: number }>;
  errors: InternalQuoteError[];
  fetchedAt: string;
  provider: string;
  stale: boolean;
}>;

function asInternalQuotes(
  quotes: Array<{ symbol: string; price: number }>,
): InternalQuote[] {
  return quotes
    .filter((quote) => typeof quote.symbol === "string" && Number.isFinite(quote.price) && quote.price > 0)
    .map((quote) => ({ symbol: quote.symbol, price: quote.price }));
}

function missingErrors(
  symbols: string[],
  quotes: InternalQuote[],
  errors: InternalQuoteError[],
): InternalQuoteError[] {
  const seen = new Set(quotes.map((quote) => quote.symbol));
  const next = [...errors];
  for (const symbol of symbols) {
    if (seen.has(symbol)) continue;
    if (next.some((item) => item.symbol === symbol)) continue;
    next.push({ symbol, message: "该代码暂时取不到报价" });
  }
  return next;
}

async function loadEachSymbol(
  symbols: string[],
  load: QuoteLoader,
): Promise<InternalQuoteLoad> {
  const quotes: InternalQuote[] = [];
  const errors: InternalQuoteError[] = [];
  let provider = "yahoo";
  let stale = false;
  let fetchedAt = new Date().toISOString();

  for (const symbol of symbols) {
    try {
      const data = await load([symbol]);
      const usable = asInternalQuotes(data.quotes);
      if (usable.length > 0) {
        quotes.push(...usable);
        provider = data.provider || provider;
        stale = stale || data.stale;
        fetchedAt = data.fetchedAt || fetchedAt;
      } else {
        errors.push({
          symbol,
          message: data.errors[0]?.message || "该代码暂时取不到报价",
        });
      }
    } catch (error) {
      errors.push({
        symbol,
        message: error instanceof Error ? error.message : "该代码暂时取不到报价",
      });
    }
  }

  return { quotes, errors, fetchedAt, provider, stale };
}

/**
 * Load a batch, then retry missing symbols one by one. Throws only when every
 * symbol failed, so a single bad ticker cannot abort the alerts cycle.
 */
export async function loadInternalQuotes(
  symbols: string[],
  load: QuoteLoader,
): Promise<InternalQuoteLoad> {
  try {
    const data = await load(symbols);
    const quotes = asInternalQuotes(data.quotes);
    const missing = symbols.filter((symbol) => !quotes.some((quote) => quote.symbol === symbol));
    if (missing.length === 0 || symbols.length === 1) {
      return {
        quotes,
        errors: missingErrors(symbols, quotes, data.errors),
        fetchedAt: data.fetchedAt,
        provider: data.provider,
        stale: data.stale,
      };
    }

    if (quotes.length > 0) {
      const rescued = await loadEachSymbol(missing, load);
      const merged = [...quotes, ...rescued.quotes];
      return {
        quotes: merged,
        errors: missingErrors(symbols, merged, [...data.errors, ...rescued.errors]),
        fetchedAt: data.fetchedAt,
        provider: data.provider,
        stale: data.stale || rescued.stale,
      };
    }
  } catch (error) {
    if (symbols.length === 1) throw error;
    console.warn(
      "[internal/quotes] 整批失败，改为逐符号重试：",
      error instanceof Error ? error.message : error,
    );
  }

  const isolated = await loadEachSymbol(symbols, load);
  if (isolated.quotes.length === 0) {
    throw new Error(isolated.errors[0]?.message || "行情数据源暂时不可用，请稍后重试");
  }
  console.warn(
    `[internal/quotes] 逐符号取回报价 ${isolated.quotes.length}/${symbols.length}`,
    isolated.errors.map((item) => item.symbol),
  );
  return isolated;
}
