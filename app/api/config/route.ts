import { hasInsightLlm, insightModel, insightProvider } from "@/lib/ai";
import { hasSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";
import { resolveConfig } from "@/lib/llm";
import { isTurnstileEnabled, turnstileSiteKey } from "@/lib/turnstile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 前端用它判断是否展示 AI 相关入口（不暴露密钥本身） */
export async function GET() {
  const ai = hasInsightLlm();
  const config = resolveConfig("insight");
  return Response.json(
    {
      ai,
      provider: ai ? insightProvider() : null,
      model: ai ? insightModel() : null,
      webSearch: config.webSearch,
      /** Phase 1: whether the login UI / auth routes are enabled */
      auth: isAuthEnabled() && hasSupabaseConfig(),
      /** Public site key only; the widget is rendered when this is non-null. */
      turnstileSiteKey: isTurnstileEnabled() ? turnstileSiteKey() : null,
      /** 兼容旧字段：历史上用 perplexity 布尔值表示 AI 是否可用 */
      perplexity: ai,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
