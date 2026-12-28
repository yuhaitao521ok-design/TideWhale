/**
 * 品牌标：鲸尾跃出水面（SiteHeader 与登录页共用一份，避免两处 SVG 走形）。
 *
 * 左半尾鳍用 `currentColor`（跟随外层文字色），右半和水波默认用 `var(--accent)`；
 * 放在固定深色底上（登录页海报）时传 `accent`，否则浅色主题的深蓝会看不清。
 * 同一组路径也用在 `app/icon.svg` 和 `app/opengraph-image.tsx`，改形状时三处一起改。
 */
export default function BrandMark({
  size = 22,
  accent = "var(--accent)",
}: {
  size?: number;
  accent?: string;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M32 23C28 16 17 11 4 11C6.5 24 15 32 26 35.5C27 41 26 44 23.5 47.5C26.5 46 29 45.300 32 45.300Z" fill="currentColor" />
      <path d="M31.6 23.6L32 23C36 16 47 11 60 11C57.5 24 49 32 38 35.5C37 41 38 44 40.5 47.5C37.5 46 35 45.3 32 45.3H31.6Z" fill={accent} />
      <path d="M9 55.5C16 55.5 18 52 24.5 52C31 52 33 57 39.5 57C46 57 48 53.5 55 53.5" stroke={accent} strokeWidth="3.6" strokeLinecap="round" />
    </svg>
  );
}
