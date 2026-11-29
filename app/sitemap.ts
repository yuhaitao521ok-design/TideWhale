import type { MetadataRoute } from "next";

const SITE_URL = (process.env.PUBLIC_APP_URL || "https://offlineinvest.com").replace(/\/+$/, "");

/** 只收录公开页面；`/admin`、`/api/*`、`/invite/*`、`/unsubscribe` 由 robots.txt 排除。 */
const ROUTES: { path: string; priority: number; changeFrequency: "daily" | "weekly" }[] = [
  { path: "/", priority: 1, changeFrequency: "daily" },
  { path: "/news", priority: 0.8, changeFrequency: "daily" },
  { path: "/earnings", priority: 0.7, changeFrequency: "daily" },
  { path: "/institutions", priority: 0.6, changeFrequency: "weekly" },
  { path: "/research", priority: 0.6, changeFrequency: "weekly" },
  { path: "/backtest", priority: 0.6, changeFrequency: "weekly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return ROUTES.map((route) => ({
    url: `${SITE_URL}${route.path}`,
    lastModified,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
