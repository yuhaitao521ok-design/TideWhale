import { after } from "next/server";

import { adminRest, hasAdminConfig } from "@/lib/db/admin";

/**
 * AI 用量：每向模型发一次请求就给当天的计数加一（表 `llm_usage_daily`）。
 * 只有次数，不含用户、股票代码和提示词。命中缓存时没有请求，所以不计。
 */

export type LlmFeature = "insight" | "picks" | "quote" | "translate";
/** quota：账户额度用完；busy：单个模型被限流 */
export type LlmOutcome = "ok" | "quota" | "busy" | "timeout" | "failed";

async function send(feature: LlmFeature, model: string, outcome: LlmOutcome): Promise<void> {
  try {
    const response = await adminRest("/rest/v1/rpc/record_llm_call", {
      method: "POST",
      body: JSON.stringify({ p_feature: feature, p_model: model, p_outcome: outcome }),
    });
    if (!response.ok) console.warn(`[llm] 用量记录失败：${response.status}`);
  } catch (error) {
    console.warn(`[llm] 用量记录失败：${error instanceof Error ? error.message : error}`);
  }
}

/** 在响应之后写入，不拖慢 AI 回答；写入失败只记日志 */
export function recordLlmCall(feature: LlmFeature, model: string, outcome: LlmOutcome): void {
  if (!hasAdminConfig()) return;
  try {
    after(() => send(feature, model, outcome));
  } catch {
    // 不在请求上下文里（脚本、测试）时 after() 不可用
    void send(feature, model, outcome);
  }
}

export interface FreeQuota {
  used: number;
  limit: number;
  remaining: number;
}

/** 从 OpenRouter `GET /api/v1/key` 的响应里取当天（UTC）的免费模型次数 */
export function parseFreeQuota(body: unknown): FreeQuota | null {
  const raw = (body as { data?: { free_model_daily_requests?: Partial<FreeQuota> } } | null)?.data
    ?.free_model_daily_requests;
  const valid = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0;
  if (!raw || !valid(raw.used) || !valid(raw.limit) || !valid(raw.remaining) || raw.limit === 0) {
    return null;
  }
  return { used: raw.used, limit: raw.limit, remaining: raw.remaining };
}

/** 查询本身不消耗免费次数 */
export async function fetchFreeQuota(apiKey: string): Promise<FreeQuota | null> {
  try {
    const response = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) {
      console.warn(`[llm] openrouter 额度查询失败：${response.status}`);
      return null;
    }
    return parseFreeQuota(await response.json());
  } catch {
    console.warn("[llm] openrouter 额度查询超时或网络异常");
    return null;
  }
}
