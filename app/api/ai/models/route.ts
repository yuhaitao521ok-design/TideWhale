import { hasInsightLlm } from "@/lib/ai";
import { insightModelChoices } from "@/lib/llm";
import { getModelInfos } from "@/lib/llm-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/ai/models — AI 解读可选的模型与可用性（不消耗模型额度） */
export async function GET() {
  const models = hasInsightLlm() ? await getModelInfos(insightModelChoices()) : [];
  return Response.json({ models }, { headers: { "Cache-Control": "no-store" } });
}
