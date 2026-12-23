import type { MetadataRoute } from "next";

const SITE_URL = (process.env.PUBLIC_APP_URL || "https://offlineinvest.com").replace(/\/+$/, "");

/**
 * `/robots.txt`
 *
 * 注意：如果 Cloudflare 的「Managed robots.txt」开着，边缘会直接返回它自己的版本，
 * 这个路由就会被覆盖——那种情况下需要在 Cloudflare Dashboard 关掉 Managed robots，
 * 或把本文件内容复制过去（`Sitemap:` 一行很关键）。
 *
 * 业务页目前都在登录墙后面（未登录 307 → `/login`），因此默认 Disallow `/`，
 * 只放开认证页与分享卡片相关静态资源。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/login",
          "/signup",
          "/forgot-password",
          "/reset-password",
          "/opengraph-image",
          "/icon.svg",
        ],
        disallow: ["/", "/admin", "/api/", "/invite/", "/unsubscribe"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
