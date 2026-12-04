/**
 * 品牌鲸鱼标（SiteHeader 与登录页共用一份，避免两处 SVG 走形）。
 *
 * 鲸身用 `currentColor`（跟随外层文字色），波浪与喷气用 `var(--accent)`，
 * 眼睛默认取 `var(--card)`；深色海报底上需要换色时传 `eye`。
 */
export default function BrandMark({
  size = 22,
  eye = "var(--card)",
  strokeOpacity = 1,
}: {
  size?: number;
  eye?: string;
  /** 整体描边浓度（放在高对比底上时可以压低，避免过亮） */
  strokeOpacity?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ opacity: strokeOpacity }}
    >
      <path
        d="M2.2 20.2c1.9 0 2.8-1.1 4.7-1.1s2.8 1.1 4.7 1.1 2.8-1.1 4.7-1.1 2.8 1.1 4.7 1.1"
        stroke="var(--accent)"
        strokeOpacity="0.35"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <path
        d="M2.8 18.2c2.1 0 3.2-1.2 5.3-1.2s3.2 1.2 5.3 1.2 3.2-1.2 5.3-1.2 3.2 1.2 5.3 1.2"
        stroke="var(--accent)"
        strokeOpacity="0.8"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M3 12.9c0-2.8 2.9-5 6.7-5 3.3 0 5.8 1.7 7.2 3.9 1.3-.4 2.6-1.4 3.7-2.7.3-.4.9-.1.8.4l-.4 2.6 1.3-.6c.4-.2.9.2.7.6l-1.1 3.4c-.1.4-.5.5-.9.3l-1.6-.9c-1.7 2.1-4.4 3.4-7.7 3.4-4.4 0-7.7-2.1-7.7-5.4Z"
        fill="currentColor"
      />
      <circle cx="8.2" cy="11" r="0.8" fill={eye} />
      <path
        d="M7.4 7.3c-.5-.9-.6-1.9-.3-2.9"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <circle cx="6.6" cy="3.9" r="0.55" fill="currentColor" fillOpacity="0.55" />
    </svg>
  );
}
