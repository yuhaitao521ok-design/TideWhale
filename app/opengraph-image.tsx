import { ImageResponse } from "next/og";

/**
 * 全站分享卡片（`/opengraph-image`）。
 *
 * 只用拉丁文字是有意的：中文需要额外加载 CJK 字体（几 MB），会让这张图在边缘
 * 生成变慢甚至超时；品牌名 + 英文副标题已经能撑起卡片。
 *
 * 大小 1200×630 是 Twitter `summary_large_image` 与 Facebook 的推荐比例。
 */
export const runtime = "nodejs";
export const alt = "TideWhale - US market dashboard";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "#10303f",
          color: "#f4f4f5",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="84" height="84" viewBox="0 0 64 64" fill="none">
            <path d="M32 23C28 16 17 11 4 11C6.5 24 15 32 26 35.5C27 41 26 44 23.5 47.5C26.5 46 29 45.300 32 45.300Z" fill="#ffffff" />
            <path d="M31.6 23.6L32 23C36 16 47 11 60 11C57.5 24 49 32 38 35.5C37 41 38 44 40.5 47.5C37.5 46 35 45.3 32 45.3H31.6Z" fill="#8cc4e3" />
            <path d="M9 55.5C16 55.5 18 52 24.5 52C31 52 33 57 39.5 57C46 57 48 53.5 55 53.5" stroke="#8cc4e3" strokeWidth="3.6" strokeLinecap="round" />
          </svg>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>TideWhale</div>
            <div style={{ fontSize: 20, color: "#a9cfe0" }}>US equities dashboard</div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.1, letterSpacing: -2 }}>
            Quotes, charts &amp; alerts
          </div>
          <div style={{ fontSize: 30, color: "#c3d5dd", lineHeight: 1.35 }}>
            Multi-timeframe charts · Watchlists · Price alerts · Research &amp; backtests
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 24, color: "#8cc4e3" }}>offlineinvest.com</div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontSize: 22,
              color: "#94b1bf",
            }}
          >
            Yahoo · Nasdaq · Sina · AI
          </div>
        </div>
      </div>
    ),
    size,
  );
}
