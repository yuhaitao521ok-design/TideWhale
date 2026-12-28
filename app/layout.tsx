import type { Metadata, Viewport } from "next";
import BackToTop from "@/components/BackToTop";
import DisclaimerGate from "@/components/DisclaimerGate";
import LocaleProvider from "@/components/LocaleProvider";
import MobileTabBar from "@/components/MobileTabBar";
import PaletteProvider from "@/components/theme/PaletteProvider";
import "./globals.css";

/** 站点根地址：分享卡片 / canonical / sitemap 都用它（可用 PUBLIC_APP_URL 覆盖）。 */
const SITE_URL = (process.env.PUBLIC_APP_URL || "https://offlineinvest.com").replace(/\/+$/, "");
const SITE_NAME = "TideWhale 潮鲸";
const SITE_TITLE = "TideWhale 潮鲸 · 美股多周期行情";
const SITE_DESCRIPTION =
  "TideWhale 潮鲸：美股实时报价与多周期走势（Yahoo / Nasdaq / Sina），支持自选股、价格提醒、量化研究与回测。AI 解读为可选功能，配置模型密钥后启用。";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    locale: "zh_CN",
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f7" },
    { media: "(prefers-color-scheme: dark)", color: "#13181d" },
  ],
  width: "device-width",
  initialScale: 1,
};

/** 在首帧前确定主题，避免亮/暗闪烁 */
const themeScript = `(function(){try{var s=localStorage.getItem("data-insider:theme");var d=s?s==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d);var l=localStorage.getItem("data-insider:locale:v1");var m={"zh-Hans":"zh-Hans","zh-Hant":"zh-Hant","en":"en"};if(l&&m[l]){document.documentElement.lang=m[l];document.documentElement.dataset.locale=l;}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hans" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {/* MobileTabBar 必须在 LocaleProvider 内部，否则拿不到语言上下文（文案不随语言切换） */}
        <LocaleProvider>
          {/* 配色：在头像菜单里选，写给 <html>，前台与后台一起生效 */}
          <PaletteProvider>
            {children}
            {/* 全局常驻：路由切换不卸载，指示块才能平滑滑动 */}
            <MobileTabBar />
            {/* 全局常驻：长页面滚到下方后出现，「回到顶部」按钮手机端会自动避开 tab bar */}
            <BackToTop />
            {/* 首次访问的强免责声明：只弹一次，确认后不再打扰（文案见 lib/disclaimer.ts） */}
            <DisclaimerGate />
          </PaletteProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}

