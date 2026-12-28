"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import BrandMark from "@/components/BrandMark";
import AiPicksNavLink from "@/components/ai/AiPicksNavLink";
import SearchBox from "@/components/SearchBox";
import AuthMenu from "@/components/AuthMenu";
import { useI18n } from "@/lib/i18n";
import { AI_PICKS_NAV_VISIBLE } from "@/lib/platform-roles";
import { useSessionIdentity } from "@/lib/session-client";
import { scrollToSectionWithRetry } from "@/lib/scroll";

interface SiteHeaderProps {
  /** 页面内选中标的（首页用；其它页面会跳到 /?symbol=xxx） */
  onPickSymbol?: (symbol: string) => void;
}

/**
 * 「行情」悬浮菜单只保留两个真正需要快捷跳转的锚点：
 * 个股行情（页面中部）与市场全景（页面最底部）。
 * 全球指数 / 自选股都在首屏附近，滚动就能到，没必要再占一个条目。
 */
const MARKET_ITEMS = [
  { key: "chart", label: "个股行情", hint: "走势图与关键指标" },
  { key: "panorama", label: "市场全景", hint: "跨资产与板块热力" },
];

const PAGES = [
  { key: "news", href: "/news", label: "新闻" },
  { key: "earnings", href: "/earnings", label: "财报站" },
  { key: "research", href: "/research", label: "量化研究" },
  { key: "backtest", href: "/backtest", label: "回测" },
  { key: "institutions", href: "/institutions", label: "机构持仓" },
];

/** 全站顶部导航（首页与各功能页共用） */
export default function SiteHeader({ onPickSymbol }: SiteHeaderProps) {
  const { t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [navMenu, setNavMenu] = useState<string | null>(null);
  const { identity } = useSessionIdentity();

  const isDashboard = pathname === "/";

  useEffect(() => {
    setNavMenu(null);
  }, [pathname]);

  function pickSymbol(symbol: string) {
    if (onPickSymbol) {
      onPickSymbol(symbol);
      return;
    }
    router.push(`/?symbol=${encodeURIComponent(symbol)}`);
  }

  function goAnchor(id: string) {
    setNavMenu(null);
    if (!isDashboard) {
      router.push(`/#${id}`);
      return;
    }
    scrollToSectionWithRetry(id);
  }

  const navItemClass =
    "group relative flex h-9 items-center gap-1.5 rounded-lg px-3 text-[14px] font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground";

  return (
    <header className="tech-header sticky top-0 z-40">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 lg:px-6 xl:max-w-[1640px] 2xl:max-w-[2200px]">
        <Link
          href="/"
          aria-label={`TideWhale ${t("潮鲸")}`}
          title={`TideWhale ${t("潮鲸")}`}
          className="flex shrink-0 items-center gap-2"
        >
          <span className="flex h-8 w-8 items-center justify-center text-foreground">
            <BrandMark size={28} />
          </span>
          <span className="text-[17px] font-bold tracking-tight">TideWhale</span>
          <span className="hidden text-[13px] font-medium text-muted-foreground sm:inline">{t("潮鲸")}</span>
        </Link>

        <nav
          className="ml-4 hidden items-center gap-0.5 lg:flex"
          aria-label={t("页面导航")}
        >
          <div
            className="relative flex"
            onMouseEnter={() => setNavMenu("market")}
            onMouseLeave={() => setNavMenu((prev) => (prev === "market" ? null : prev))}
          >
            <Link
              href="/"
              aria-haspopup="menu"
              aria-expanded={navMenu === "market"}
              className={`${navItemClass} ${isDashboard || navMenu === "market" ? "tech-nav-active" : ""}`}
            >
              {t("行情")}
            </Link>

            {navMenu === "market" && (
              <div role="menu" className="absolute left-0 top-full z-50 w-[230px] pt-1">
                <div className="rounded-xl border border-border bg-popover p-1 shadow-[var(--shadow-pop)] rise">
                  {MARKET_ITEMS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      role="menuitem"
                      onClick={() => goAnchor(item.key)}
                      className="flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-hover"
                    >
                      <span className="text-[14px] font-medium text-foreground">
                        {t(item.label)}
                      </span>
                      <span className="text-[12px] leading-4 text-muted-foreground">
                        {t(item.hint)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {PAGES.map((page) => {
            const active = pathname === page.href;
            return (
              <Link
                key={page.key}
                href={page.href}
                aria-current={active ? "page" : undefined}
                className={`${navItemClass} ${active ? "tech-nav-active" : ""}`}
              >
                {t(page.label)}
              </Link>
            );
          })}

          {/* 会员功能单独一个入口：有权限是渐变徽标，没权限是虚线 + 锁 + VIP 角标 */}
          {AI_PICKS_NAV_VISIBLE && (
            <AiPicksNavLink active={pathname === "/ai-picks"} unlocked={identity.canUseAiPicks} />
          )}
        </nav>

        <div className="order-4 w-full sm:order-none sm:ml-auto sm:w-[240px]">
          <SearchBox onPick={pickSymbol} />
        </div>

        {/* 语言、明暗、配色、GitHub 都收在头像菜单里，顶栏只留这一个入口 */}
        <div className="ml-auto flex items-center sm:ml-0">
          <AuthMenu />
        </div>
      </div>
    </header>
  );
}
