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
          background: "linear-gradient(135deg, #0b0b12 0%, #141428 55%, #1d1b3a 100%)",
          color: "#f4f4f5",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 68,
              height: 68,
              borderRadius: 18,
              background: "#6366f1",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 40,
              fontWeight: 700,
              color: "#ffffff",
            }}
          >
            T
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>TideWhale</div>
            <div style={{ fontSize: 20, color: "#a5b4fc" }}>US equities dashboard</div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1.1, letterSpacing: -2 }}>
            Quotes, charts &amp; alerts
          </div>
          <div style={{ fontSize: 30, color: "#a1a1aa", lineHeight: 1.35 }}>
            Multi-timeframe charts · Watchlists · Price alerts · Research &amp; backtests
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 24, color: "#818cf8" }}>offlineinvest.com</div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              fontSize: 22,
              color: "#71717a",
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
