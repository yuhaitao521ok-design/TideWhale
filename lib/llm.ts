import { preferHealthyModels, recordModelOutcome } from "@/lib/llm-status";
import { recordLlmCall, type LlmFeature, type LlmOutcome } from "@/lib/llm-usage";

/**
 * 大模型接入层：统一 OpenAI 兼容接口 + Perplexity（内置联网检索与引用）。
 *
 * 支持的 provider：
 *  - perplexity：内置 web search，返回 citations（AI 解读默认）
 *  - deepseek：OpenAI 兼容（https://api.deepseek.com），无联网（兜底报价默认）
 *  - openrouter：OpenRouter 聚合接口，默认用免费模型（每天次数有限），无联网
 *  - custom：任何 OpenAI 兼容服务（例如小米 MiMo 等），需填 LLM_BASE_URL
 *
 * 按用途（role）区分配置，见 resolveConfig()：
 *  - insight（AI 解读）：LLM_PROVIDER / LLM_MODEL / LLM_BASE_URL / LLM_FALLBACK_MODELS
 *  - quote（兜底报价）：QUOTE_LLM_PROVIDER / QUOTE_LLM_MODEL / QUOTE_LLM_BASE_URL
 *
 * 密钥按 provider 取：LLM_API_KEY 或 DEEPSEEK_API_KEY / OPENROUTER_API_KEY /
 * CUSTOM_LLM_API_KEY / PERPLEXITY_API_KEY（兼容旧配置）。
 * 注意 LLM_API_KEY 会发给所有 provider；多家混用时请用各自的专用变量。
 */

export type LlmProviderId = "perplexity" | "deepseek" | "openrouter" | "custom";
export type LlmRole = "insight" | "quote";

export interface LlmChatOptions {
  /** 用量统计里算在哪个功能名下 */
  feature: LlmFeature;
  maxTokens?: number;
  temperature?: number;
  /** 仅 Perplexity 支持的检索时间窗 */
  recency?: "day" | "week" | "month";
  /** 只用这个模型（用户手动选择）；不传则按配置顺序自动切换 */
  model?: string;
}

export interface LlmChatResult {
  content: string;
  citations: { title: string; url: string }[];
  model: string;
  provider: LlmProviderId;
}

/** 上游额度 / 频率超限时给用户看的文案（前端经 t() 翻译） */
export const LLM_QUOTA_MESSAGE = "AI 额度暂时用完或请求过多，请稍后再试";

/** 用户手动选的模型用不了时的文案（前端经 t() 翻译） */
export const LLM_MODEL_UNAVAILABLE_MESSAGE = "这个模型现在用不了，请换一个模型或选择「自动」";

/** 错误码沿用 ApiErrorBody 里的旧取值，前端/接口无需改动 */
export class LlmError extends Error {
  constructor(
    message: string,
    readonly status: number = 502,
    readonly code: "missing_perplexity_key" | "perplexity_error" | "invalid_request" | "rate_limited" = "perplexity_error",
  ) {
    super(message);
    this.name = "LlmError";
  }
}

interface ProviderDefaults {
  /** chat completions 端点 */
  endpoint: string;
  model: string;
  /** 是否内置联网检索并返回引用 */
  webSearch: boolean;
  keyEnv: string[];
}

const PROVIDER_DEFAULTS: Record<LlmProviderId, ProviderDefaults> = {
  perplexity: {
    endpoint: "https://api.perplexity.ai/chat/completions",
    model: "sonar",
    webSearch: true,
    keyEnv: ["PERPLEXITY_API_KEY"],
  },
  deepseek: {
    endpoint: "https://api.deepseek.com/chat/completions",
    model: "deepseek-flash",
    webSearch: false,
    keyEnv: ["DEEPSEEK_API_KEY"],
  },
  openrouter: {
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    model: "prime-intellect/intellect-4:free",
    webSearch: false,
    keyEnv: ["OPENROUTER_API_KEY"],
  },
  custom: {
    // 任意 OpenAI 兼容服务（如小米 MiMo 等），端点必须通过 LLM_BASE_URL 显式给出
    endpoint: "",
    model: "",
    webSearch: false,
    keyEnv: ["CUSTOM_LLM_API_KEY"],
  },
};

export interface LlmConfig {
  role: LlmRole;
  provider: LlmProviderId;
  model: string;
  endpoint: string;
  apiKey: string;
  webSearch: boolean;
  /** 主模型不可用时依次尝试的备用模型（仅 openrouter 支持） */
  fallbackModels: string[];
}

/** OpenRouter 的思考 token 也计入 max_tokens，需在正文上限之外预留，否则会返回空内容 */
const OPENROUTER_REASONING_HEADROOM = 3000;
const DEFAULT_TIMEOUT_MS = 35_000;
/** 免费模型排队更久；这是含切换备用模型在内的总时长 */
const OPENROUTER_TIMEOUT_MS = 60_000;
/** 剩余时间低于此值就不再切换，避免发出注定超时又占次数的请求 */
const MIN_ATTEMPT_MS = 5_000;

function readEnv(...names: string[]): string {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return "";
}

function isProvider(value: string): value is LlmProviderId {
  return Object.hasOwn(PROVIDER_DEFAULTS, value);
}

/** 解析某个用途（AI 解读 / 兜底报价）的完整调用配置 */
export function resolveConfig(role: LlmRole): LlmConfig {
  const prefix = role === "quote" ? "QUOTE_" : "";
  const rawProvider = readEnv(`${prefix}LLM_PROVIDER`, role === "quote" ? "" : "LLM_PROVIDER");
  const provider: LlmProviderId = isProvider(rawProvider)
    ? rawProvider
    : role === "quote"
      ? "deepseek"
      : "perplexity";
  const defaults = PROVIDER_DEFAULTS[provider];

  const model =
    readEnv(`${prefix}LLM_MODEL`, role === "quote" ? "" : "LLM_MODEL") || defaults.model;
  const endpoint =
    readEnv(`${prefix}LLM_BASE_URL`, role === "quote" ? "" : "LLM_BASE_URL") || defaults.endpoint;
  const apiKey = readEnv("LLM_API_KEY", ...defaults.keyEnv);
  const fallbackModels =
    provider === "openrouter"
      ? readEnv(`${prefix}LLM_FALLBACK_MODELS`)
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item && item !== model)
      : [];

  return {
    role,
    provider,
    model,
    endpoint,
    apiKey,
    webSearch: defaults.webSearch,
    fallbackModels,
  };
}

/** 该用途是否已具备可用配置（custom 必须给出端点） */
export function hasLlmConfig(role: LlmRole): boolean {
  const config = resolveConfig(role);
  return Boolean(config.apiKey && config.model && config.endpoint);
}

/** AI 解读可供用户选择的模型；不支持选择的 provider 返回空数组 */
export function insightModelChoices(): string[] {
  const config = resolveConfig("insight");
  return config.provider === "openrouter" ? [config.model, ...config.fallbackModels] : [];
}

interface ChatMessage {
  role: "system" | "user";
  content: string;
}

interface UpstreamError {
  message?: string;
  type?: string;
  code?: number | string;
  /** OpenRouter 附带的限流来源与上游信息 */
  metadata?: { error_type?: string; limit_source?: string; provider_name?: string; provider_code?: string };
}

interface ChatCompletionResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string | null }; error?: UpstreamError }>;
  citations?: string[];
  search_results?: Array<{ title?: string; url?: string }>;
  error?: UpstreamError;
}

/** 带上「换个模型是否可能成功」的内部错误；对外仍是 LlmError */
class AttemptError extends LlmError {
  constructor(
    message: string,
    status: number,
    code: LlmError["code"],
    readonly tryNextModel: boolean,
  ) {
    super(message, status, code);
  }
}

function usageOutcome(error: AttemptError): LlmOutcome {
  if (error.code === "rate_limited") return error.tryNextModel ? "busy" : "quota";
  return error.status === 504 ? "timeout" : "failed";
}

/**
 * 发起 chat completions 请求，返回正文与（Perplexity 的）引用来源。
 *
 * openrouter 配了备用模型时逐个尝试，而不是用它的 `models` 参数：后者全部失败时只返回
 * 一个错误，看不出其余模型是拥挤、下线，还是被账户的隐私设置排除。
 */
export async function chat(
  role: LlmRole,
  messages: ChatMessage[],
  options: LlmChatOptions,
): Promise<LlmChatResult> {
  const config = resolveConfig(role);
  if (!config.apiKey) {
    throw new LlmError(
      `未配置 ${config.provider} 的 API Key，AI 功能不可用（可设置 LLM_API_KEY 或 ${PROVIDER_DEFAULTS[config.provider].keyEnv[0]}）`,
      501,
      "missing_perplexity_key",
    );
  }
  if (!config.endpoint) {
    throw new LlmError("custom 模型未配置 LLM_BASE_URL（OpenAI 兼容的 chat completions 地址）", 501, "invalid_request");
  }

  const deadline =
    Date.now() + (config.provider === "openrouter" ? OPENROUTER_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
  const errors: LlmError[] = [];
  const models = options.model
    ? [options.model]
    : preferHealthyModels([config.model, ...config.fallbackModels]);
  for (const model of models) {
    const remaining = deadline - Date.now();
    if (errors.length > 0 && remaining < MIN_ATTEMPT_MS) break;
    try {
      const result = await requestModel(config, model, messages, options, remaining);
      recordModelOutcome(model, "ok");
      recordLlmCall(options.feature, model, "ok");
      return result;
    } catch (error) {
      if (!(error instanceof AttemptError)) throw error;
      errors.push(error);
      recordLlmCall(options.feature, model, usageOutcome(error));
      // 密钥或账户级问题与模型无关，不能记到模型头上
      if (!error.tryNextModel) break;
      recordModelOutcome(
        model,
        error.code === "rate_limited" || error.status === 504 ? "busy" : "failed",
      );
      if (options.model) {
        throw new LlmError(LLM_MODEL_UNAVAILABLE_MESSAGE, error.status, error.code);
      }
    }
  }
  // 只要有一个模型是限流，「稍后再试」就是对用户最有用的提示
  throw errors.find((error) => error.code === "rate_limited") ?? errors[0];
}

/** 向指定模型发一次请求 */
async function requestModel(
  config: LlmConfig,
  model: string,
  messages: ChatMessage[],
  options: LlmChatOptions,
  timeoutMs: number,
): Promise<LlmChatResult> {
  const isOpenRouter = config.provider === "openrouter";
  const maxTokens = options.maxTokens ?? 800;

  let response: Response;
  let text: string;
  try {
    response = await fetch(config.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: isOpenRouter ? maxTokens + OPENROUTER_REASONING_HEADROOM : maxTokens,
        ...(isOpenRouter ? { reasoning: { effort: "low", exclude: true } } : {}),
        ...(options.recency && config.provider === "perplexity"
          ? { search_recency_filter: options.recency }
          : {}),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    text = await response.text();
  } catch {
    if (isOpenRouter) console.warn("[llm] openrouter 超时或网络异常", JSON.stringify({ model }));
    throw new AttemptError("连接 AI 服务超时或网络异常", 504, "perplexity_error", true);
  }

  let data: ChatCompletionResponse | null = null;
  try {
    data = JSON.parse(text) as ChatCompletionResponse;
  } catch {
    data = null;
  }

  // OpenRouter 在生成途中出错时仍返回 HTTP 200，错误放在响应体里
  const upstreamError = data?.error ?? data?.choices?.[0]?.error;
  if (!response.ok || upstreamError) {
    const status = response.ok ? Number(upstreamError?.code) || 502 : response.status;
    const detail = upstreamError?.message || text.slice(0, 200) || `HTTP ${status}`;
    const limited = status === 429 || status === 402;
    if (isOpenRouter || limited) {
      // 用户文案是统一的，真实原因（每日次数 / 上游拥挤 / 余额 / 隐私设置）只能从日志区分；不记录密钥与提示词
      const meta = upstreamError?.metadata;
      console.warn(
        `[llm] ${config.provider} 请求被拒绝`,
        JSON.stringify({
          model,
          status,
          message: detail.slice(0, 200),
          type: meta?.error_type,
          source: meta?.limit_source,
          upstream: meta?.provider_name,
          upstreamCode: meta?.provider_code,
          limit: response.headers.get("x-ratelimit-limit") ?? undefined,
          remaining: response.headers.get("x-ratelimit-remaining") ?? undefined,
          reset: response.headers.get("x-ratelimit-reset") ?? undefined,
        }),
      );
    }
    if (limited) {
      // 余额不足、账户级免费次数（free-models-per-day / -min）用完时，换模型也没用
      const accountLimit = status === 402 || detail.includes("free-models-per");
      throw new AttemptError(LLM_QUOTA_MESSAGE, 429, "rate_limited", !accountLimit);
    }
    // 上游的 401 / 403 是服务端密钥问题，不能让用户误以为自己没登录
    const authFailed = status === 401 || status === 403;
    throw new AttemptError(
      `${config.provider} 请求失败：${detail}`,
      authFailed ? 502 : status,
      "perplexity_error",
      // 下架（400/404）、地区限制（403）、故障（5xx）都只影响单个模型；密钥无效则换谁都没用
      status !== 401,
    );
  }

  const content = data?.choices?.[0]?.message?.content?.trim();
  if (!content) {
    if (isOpenRouter) console.warn("[llm] openrouter 返回空内容", JSON.stringify({ model }));
    throw new AttemptError("AI 服务返回了空内容", 502, "perplexity_error", true);
  }

  const citations: { title: string; url: string }[] = [];
  if (Array.isArray(data?.search_results)) {
    for (const item of data.search_results) {
      if (item?.url) citations.push({ title: item.title || item.url, url: item.url });
    }
  }
  if (citations.length === 0 && Array.isArray(data?.citations)) {
    for (const url of data.citations) {
      if (typeof url === "string") citations.push({ title: url, url });
    }
  }

  return {
    content,
    citations: citations.slice(0, 6),
    // 可能由备用模型作答，如实返回实际使用的模型
    model: (isOpenRouter && data?.model) || model,
    provider: config.provider,
  };
}
