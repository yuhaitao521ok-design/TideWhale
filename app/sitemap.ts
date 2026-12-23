import type { MetadataRoute } from "next";

const SITE_URL = (process.env.PUBLIC_APP_URL || "https://offlineinvest.com").replace(/\/+$/, "");

/**
 * 登录墙开启后，业务页会 307 到 `/login`，不能再写进 sitemap。
 * 只收录无需登录即可打开的公开入口。`/opengraph-image` 给分享卡片用，不必列入。
 */
export const PUBLIC_SITEMAP_ROUTES: {
  path: string;
  priority: number;
  changeFrequency: "daily" | "weekly" | "monthly";
}[] = [
  { path: "/login", priority: 0.6, changeFrequency: "monthly" },
  { path: "/signup", priority: 0.4, changeFrequency: "monthly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return PUBLIC_SITEMAP_ROUTES.map((route) => ({
    url: `${SITE_URL}${route.path}`,
    lastModified,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
