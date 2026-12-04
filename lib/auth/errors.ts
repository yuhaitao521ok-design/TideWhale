/**
 * 认证接口的错误码 → **中文源文案**。
 *
 * 为什么不在服务端直接返回当前语言的文案：
 *  - 服务端拿不到语言（语言只存在浏览器 localStorage）；
 *  - 页面把「中文源文案」存进 state，渲染时再 `t()`，这样用户切换语言后，
 *    已经显示在界面上的错误提示也会立刻跟着变（存翻译结果就变不了）。
 *
 * 新增接口错误码时，**两边都要改**：`app/api/auth/*` 里的 `code` 与这里的映射，
 * 以及 `lib/i18n-messages.ts` 里的繁体 / 英文翻译（`npm run check:i18n` 会校验）。
 */

export const AUTH_ERROR_TEXT: Record<string, string> = {
  /* 通用 */
  auth_disabled: "认证未启用",
  invalid_origin: "跨站请求被拒绝",
  invalid_json: "请求格式错误",
  auth_unavailable: "认证服务暂不可用",
  turnstile_failed: "人机验证未通过，请刷新后重试",

  /* 登录 / 注册 */
  invalid_input: "请填写有效的邮箱和至少 8 位密码",
  invalid_credentials: "登录失败，请检查邮箱和密码",
  invalid_email: "邮箱格式不正确",
  email_exists: "该邮箱已注册，请直接登录",
  signup_failed: "注册失败，请稍后重试",

  /* 找回 / 重置密码 */
  rate_limited: "发送过于频繁，请稍后再试",
  reset_failed: "邮件发送失败，请稍后重试",
  invalid_password: "密码至少 8 位",
  invalid_session: "重置链接已失效，请重新申请",
  update_failed: "密码更新失败，请重新申请重置邮件",

  /* OAuth：/api/auth/google 与 /auth/callback 会带着 ?error= 回到登录页 */
  google_unavailable: "Google 登录暂不可用，请用邮箱密码登录",
  missing_code: "登录回调缺少凭证，请重试",
  callback_failed: "Google 登录失败，请重试",
};

/** 错误码 → 中文源文案；未知码返回 null */
export function authErrorSourceByCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  return AUTH_ERROR_TEXT[code] ?? null;
}

/**
 * 从接口返回体里取「中文源文案」：
 * 优先用 `code` 查表（稳定），其次用接口给的 `error`（可能是网关英文，`t()` 会原样返回），
 * 都没有时用调用方给的兜底文案。
 */
export function authErrorSource(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;
  const record = payload as { code?: unknown; error?: unknown };
  const byCode = authErrorSourceByCode(record.code);
  if (byCode) return byCode;
  if (typeof record.error === "string" && record.error.trim()) return record.error.trim();
  return fallback;
}

/** 读取 `?error=`（OAuth 回调失败时由服务端写入）对应的中文源文案 */
export function authErrorSourceFromQuery(search: string): string | null {
  try {
    const code = new URLSearchParams(search).get("error");
    return authErrorSourceByCode(code);
  } catch {
    return null;
  }
}
