/**
 * 登录墙（Login gate）的路由口径。
 *
 * 放在 lib 里做纯函数，原因：
 *  - middleware 跑在 edge 运行时，逻辑越薄越好；这里只做「要不要拦」的判断；
 *  - 纯函数可以直接单测，不用为了覆盖一个正则去起整个 Worker。
 *
 * 设计取舍：
 *  - **只拦页面，不拦 /api**：报价 / 图表 / 分享页 / 邮件退订这些接口仍然是公开的，
 *    否则分享链接（`/s/<token>`）和邮件里的一键退订都会失效；
 *    真正需要身份的数据都走 `/api/me/*`，那层本来就有自己的会话校验。
 *  - 会话判断只看 Supabase 的会话 cookie **是否存在**，不在 middleware 里发起网络请求：
 *    每个页面都去 Supabase 验一次 token 会让首屏多 50–150ms，而 cookie 缺失已经能
 *    拦掉「没登录的人」。cookie 过期由 `/api/auth/*` 上的刷新逻辑处理。
 */

/** 完全公开的页面（精确匹配，忽略末尾斜杠） */
const PUBLIC_EXACT = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  // Google 回调落点
  "/auth/callback",
  // 邮件里的一键退订：没有会话也要能点开
  "/unsubscribe",
  // 社交 / 聊天软件抓取分享卡片，不能被登录墙 307 走
  "/opengraph-image",
  // 下列路径目前也被 middleware matcher 的扩展名规则跳过；列在这里防止 matcher 收紧后误拦
  "/robots.txt",
  "/sitemap.xml",
  "/icon.svg",
  "/favicon.ico",
] as const;

/** 前缀公开：分享页 / 邀请预览（邀请的接受动作本身仍然要登录） */
const PUBLIC_PREFIXES = ["/s/", "/invite/"] as const;

/** 去掉末尾斜杠（`/login/` 与 `/login` 等价），根路径保留 `/` */
function normalize(pathname: string): string {
  if (pathname.length <= 1) return pathname;
  return pathname.replace(/\/+$/, "") || "/";
}

/** `/api/...` 一律不参与页面登录墙 */
export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/** 免登录即可访问的页面 */
export function isPublicAuthPath(pathname: string): boolean {
  const path = normalize(pathname);
  if (!path.startsWith("/")) return false;
  if ((PUBLIC_EXACT as readonly string[]).includes(path)) return true;
  return PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * 该路径是否要求登录。
 * `/api/*` 与公开页面返回 false，其余（含首页 `/`）都要求登录。
 */
export function needsLogin(pathname: string): boolean {
  if (!pathname.startsWith("/")) return false;
  if (isApiPath(pathname)) return false;
  return !isPublicAuthPath(pathname);
}

/**
 * 未登录访问 `pathname` 时应该跳到哪。
 *
 * 首页（`/`）直接跳 `/login`：登录后回首页本来就是默认落点，不必带 `next`；
 * 其余深链带上 `?next=`，登录后原地返回（邀请、回测参数等都能保住）。
 */
export function loginRedirectPath(pathname: string, search = ""): string {
  const path = normalize(pathname);
  if (path === "/" || path === "") return "/login";
  const target = `${path}${search ?? ""}`;
  return `/login?next=${encodeURIComponent(target)}`;
}

/**
 * `?next=` 只接受站内绝对路径：`//evil.com`、`https://…`、带协议的相对路径全部作废。
 * 登录页在提交成功后会直接 `router.replace(next)`，这里是唯一的一道开放重定向防护。
 */
export function sanitizeNextPath(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "";
  // 回到登录页本身没有意义，会绕圈
  if (value === "/login" || value.startsWith("/login?") || value.startsWith("/login/")) return "";
  if (value.length > 512) return "";
  return value;
}

/**
 * Supabase（@supabase/ssr）的会话 cookie 名：
 *   `sb-<project-ref>-auth-token`，超过 4KB 时按 `.0` `.1` 分片。
 * OAuth 流程里的 `…-auth-token-code-verifier` 不算登录态，必须排除。
 */
const AUTH_COOKIE_RE = /^sb-[\w-]+-auth-token(\.\d+)?$/;

export function isAuthCookieName(name: string): boolean {
  return AUTH_COOKIE_RE.test(name);
}

/** 请求里是否带着会话 cookie（哪怕已过期，也交给后端接口去判定） */
export function hasAuthCookie(cookies: readonly { name: string }[]): boolean {
  return cookies.some((cookie) => isAuthCookieName(cookie.name));
}
