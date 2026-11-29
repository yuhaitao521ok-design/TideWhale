import type { MetadataRoute } from "next";

const SITE_URL = (process.env.PUBLIC_APP_URL || "https://offlineinvest.com").replace(/\/+$/, "");

/**
 * `/robots.txt`
 *
 * 注意：如果 Cloudflare 的「Managed robots.txt」开着，边缘会直接返回它自己的版本，
 * 这个路由就会被覆盖——那种情况下需要在 Cloudflare Dashboard 关掉 Managed robots，
 * 或把本文件内容复制过去（`Sitemap:` 一行很关键）。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // 后台、接口、邀请链接、退订页不该被索引
        disallow: ["/admin", "/api/", "/invite/", "/unsubscribe"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
