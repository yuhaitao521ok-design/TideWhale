/**
 * 报价"逐符号抢救"。
 *
 * 背景（2026-11-29 线上抓到的真 bug）：`loadQuotes` 在 Yahoo 限流、Nasdaq 又覆盖不到
 * 某个代码时，会**整批**返回 502。用户的提醒里恰好有 `BTC-USD`（Nasdaq 没有加密对），
 * 于是一旦 Yahoo 进入冷却，`BTC-USD,SKHY` 这一整批失败 → 那几分钟所有提醒都没被评估。
 *
 * 这里提供逐符号的兜底：批量失败后，对每个代码单独再试一次（用图表接口这种
 * 不同路径、不同限流桶的来源），能捞回多少算多少，剩下的才记为失败。
 *
 * `attempt` 由调用方注入，方便单测里模拟成功 / 抛错 / 返回脏数据。
 */

import type { Quote } from "@/lib/types";

/** 加密对（`BTC-USD` 之类）：Nasdaq 接口没有这些代码，必须靠 Yahoo / 图表兜底 */
export function isCryptoSymbol(symbol: string): boolean {
  return /^[A-Z0-9]{2,12}-USD$/.test(symbol);
}

export interface RescueResult {
  quotes: Quote[];
  failed: string[];
}

/**
 * 并发地对每个代码调用 `attempt`，收集成功报价。
 *
 * - 并发上限默认 3（可传 `concurrency`，夹在 1..6）
 * - `attempt` 返回 null / 价格非法 / 抛异常 → 计入 `failed`
 * - 结果按输入顺序返回，保证上游输出稳定
 */
export async function rescueQuotes(input: {
  symbols: string[];
  attempt: (symbol: string) => Promise<Quote | null>;
  concurrency?: number;
}): Promise<RescueResult> {
  const symbols = Array.from(new Set(input.symbols));
  if (symbols.length === 0) return { quotes: [], failed: [] };

  const limit = Math.max(1, Math.min(6, Math.trunc(input.concurrency ?? 3)));
  const quotes: Quote[] = [];
  const failed: string[] = [];
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < symbols.length) {
      const symbol = symbols[cursor];
      cursor += 1;
      try {
        const quote = await input.attempt(symbol);
        if (quote && typeof quote.symbol === "string" && Number.isFinite(quote.price) && quote.price > 0) {
          quotes.push(quote);
        } else {
          failed.push(symbol);
        }
      } catch {
        failed.push(symbol);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, symbols.length) }, () => worker()));

  const order = new Map(symbols.map((symbol, index) => [symbol, index]));
  quotes.sort((a, b) => (order.get(a.symbol) ?? 0) - (order.get(b.symbol) ?? 0));
  failed.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));

  return { quotes, failed };
}
