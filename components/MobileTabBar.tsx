"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { isPublicAuthPath } from "@/lib/auth/guard";
import { useI18n } from "@/lib/i18n";
import { NAV_MOBILE_ONLY_CLASS, useNavStyle } from "@/lib/nav-style";
import { AI_PICKS_NAV_VISIBLE } from "@/lib/platform-roles";
import { useSessionIdentity } from "@/lib/session-client";

const ALL_TABS = [
  { key: "market", href: "/", label: "行情" },
  { key: "news", href: "/news", label: "新闻" },
  { key: "earnings", href: "/earnings", label: "财报站" },
  { key: "research", href: "/research", label: "量化研究" },
  { key: "backtest", href: "/backtest", label: "回测" },
  { key: "ai-picks", href: "/ai-picks", label: "AI 选股" },
  { key: "institutions", href: "/institutions", label: "机构持仓" },
] as const;

const TABS = ALL_TABS.filter((tab) => tab.key !== "ai-picks" || AI_PICKS_NAV_VISIBLE);

interface Ripple {
  key: string;
  id: number;
}

interface NavShared {
  pathname: string;
  pressed: string | null;
  ripples: Ripple[];
  onPress: (key: string) => void;
  onRelease: () => void;
  label: (text: string) => string;
  /** 会员功能是否已解锁（决定 AI 选股 tab 是否带锁） */
  unlocked: boolean;
}

function TabIcon({
  tab,
  size = 22,
  locked = false,
}: {
  tab: string;
  size?: number;
  /** 会员功能但当前账号没权限：右下角加一把小锁 */
  locked?: boolean;
}) {
  return (
    <span className="relative inline-flex">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {tab === "ai-picks" && (
          <>
            <path
              d="M11 3.2l1.7 4.5 4.5 1.7-4.5 1.7L11 15.6l-1.7-4.5L4.8 9.4l4.5-1.7L11 3.2Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path
              d="M17.8 14.6l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </>
        )}
        {tab === "market" && (
        <path
          d="M4 16.5 8.5 10l3.6 4.2L16.5 7.5H20"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {tab === "news" && (
        <>
          <path
            d="M4.5 5.5h10.5v13H4.5z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M15 8.5h4.5V16a2.5 2.5 0 0 1-2.5 2.5h-2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M7.2 8.8h4.6M7.2 11.6h4.6M7.2 14.4h2.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
      {tab === "earnings" && (
        <>
          <rect x="5" y="4" width="14" height="16" rx="2" stroke="currentColor" strokeWidth="1.6" />
          <path d="M9 9h6M9 13h6M9 17h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {tab === "research" && (
        <>
          <path d="M4 19V5M4 19h16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M8 15v-4M12 15V7M16 15v-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}
      {tab === "backtest" && (
        <>
          <path d="M4 17l5-6 4 3 7-8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="9" cy="11" r="1.4" fill="currentColor" />
        </>
      )}
      {tab === "institutions" && (
        <>
          <circle cx="9" cy="9" r="3" stroke="currentColor" strokeWidth="1.6" />
          <path d="M3.5 19c0-2.8 2.5-4.5 5.5-4.5s5.5 1.7 5.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M16 6.5a2.8 2.8 0 0 1 0 5.4M17.5 18.8c0-2 .7-3.4 3-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
      </svg>
      {locked && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[linear-gradient(140deg,#fbbf24,#f59e0b)] text-[#3b2600] shadow-[0_1px_3px_rgba(0,0,0,0.35)]"
        >
          <svg width="7" height="7" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="5" y="10.5" width="14" height="9" rx="2" fill="currentColor" />
            <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" stroke="currentColor" strokeWidth="2" />
          </svg>
        </span>
      )}
    </span>
  );
}

function RippleLayer({ ripples, tabKey }: { ripples: Ripple[]; tabKey: string }) {
  return (
    <>
      {ripples
        .filter((item) => item.key === tabKey)
        .map((item) => (
          <span
            key={item.id}
            aria-hidden="true"
            className="tab-ripple pointer-events-none absolute left-1/2 top-[34%] h-12 w-12 rounded-full bg-accent/35"
          />
        ))}
    </>
  );
}

/** 风格 A：水晶滑块 —— 毛玻璃底栏 + 随页面滑动的水晶指示块 */
function CrystalNav({ pathname, pressed, ripples, onPress, onRelease, label, unlocked }: NavShared) {
  const rowRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const [tile, setTile] = useState({ left: 0, width: 0, ready: false });

  const activeIndex = (() => {
    const index = TABS.findIndex((tab) => tab.href === pathname);
    return index < 0 ? 0 : index;
  })();

  const measure = useCallback(() => {
    const row = rowRef.current;
    const item = itemRefs.current[activeIndex];
    if (!row || !item) return;
    const rowBox = row.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    if (itemBox.width <= 0) return;
    setTile({
      left: itemBox.left - rowBox.left + 6,
      width: Math.max(itemBox.width - 12, 0),
      ready: true,
    });
  }, [activeIndex]);

  useEffect(() => {
    measure();
    const frame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, [measure]);

  return (
    <nav
      data-nav-style="crystal"
      className={`tab-glass fixed inset-x-0 bottom-0 z-40 ${NAV_MOBILE_ONLY_CLASS}`}
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label={label("移动端导航")}
    >
      <div className="mx-auto max-w-lg px-2.5 pb-2 pt-2">
        <div ref={rowRef} className="relative flex items-stretch">
          <div
            aria-hidden="true"
            className={`tab-tile pointer-events-none absolute bottom-1 top-1 rounded-lg ${
              tile.ready
                ? "transition-[left,width,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                : "transition-none"
            } ${pressed ? "tab-tile-pressed" : ""} ${tile.ready ? "opacity-100" : "opacity-0"}`}
            style={{ left: tile.left, width: tile.width }}
          />

          {TABS.map((tab, index) => {
            const current = pathname === tab.href;
            const isPressed = pressed === tab.key;
            return (
              <Link
                key={tab.key}
                href={tab.href}
                data-tab={tab.key}
                aria-current={current ? "page" : undefined}
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                onPointerDown={() => onPress(tab.key)}
                onPointerUp={onRelease}
                onPointerLeave={onRelease}
                onPointerCancel={onRelease}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") onPress(tab.key);
                }}
                onKeyUp={onRelease}
                className={`group relative flex flex-1 select-none flex-col items-center gap-1 overflow-hidden rounded-lg px-1 pb-2.5 pt-2 text-[13px] leading-none transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                  current ? "font-medium text-accent" : "text-muted-foreground hover:text-foreground"
                }`}
                style={{ WebkitTapHighlightColor: "transparent" }}
              >
                <RippleLayer ripples={ripples} tabKey={tab.key} />
                <span className={`relative transition-transform duration-200 ease-out ${isPressed ? "scale-110" : ""}`}>
                  <TabIcon tab={tab.key} locked={tab.key === "ai-picks" && !unlocked} />
                </span>
                <span className="relative w-full truncate text-center whitespace-nowrap">{label(tab.label)}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

/** 风格 B：胶囊徽标 —— 悬浮胶囊容器 + 圆角方形图标徽标 + 渐变高亮（参考用户附图） */
function CapsuleNav({ pathname, pressed, ripples, onPress, onRelease, label, unlocked }: NavShared) {
  return (
    <nav
      data-nav-style="capsule"
      className={`fixed inset-x-0 bottom-0 z-40 ${NAV_MOBILE_ONLY_CLASS}`}
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label={label("移动端导航")}
    >
      <div className="mx-auto max-w-lg px-3 pb-2.5 pt-2">
        <div className="tab-capsule relative flex items-stretch rounded-full px-1.5 py-1.5">
          {TABS.map((tab) => {
            const current = pathname === tab.href;
            const isPressed = pressed === tab.key;
            return (
              <Link
                key={tab.key}
                href={tab.href}
                data-tab={tab.key}
                aria-current={current ? "page" : undefined}
                onPointerDown={() => onPress(tab.key)}
                onPointerUp={onRelease}
                onPointerLeave={onRelease}
                onPointerCancel={onRelease}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") onPress(tab.key);
                }}
                onKeyUp={onRelease}
                className={`relative flex flex-1 select-none flex-col items-center gap-1 overflow-hidden rounded-full py-1.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                  current ? "text-accent" : "text-muted-foreground hover:text-foreground"
                }`}
                style={{ WebkitTapHighlightColor: "transparent" }}
              >
                {/* 选中项的大圆角高亮 */}
                {current && (
                  <span aria-hidden="true" className="tab-pill-active pointer-events-none absolute inset-0 rounded-full" />
                )}
                <RippleLayer ripples={ripples} tabKey={tab.key} />

                <span
                  className={`tab-badge relative flex h-7 w-7 items-center justify-center rounded-[10px] transition-transform duration-200 ease-out ${
                    current ? "tab-badge-active text-white" : "text-muted-foreground"
                  } ${isPressed ? "scale-110" : ""}`}
                >
                  <TabIcon tab={tab.key} size={17} locked={tab.key === "ai-picks" && !unlocked} />
                </span>
                <span className="relative w-full truncate text-center text-[13px] leading-none whitespace-nowrap">
                  {label(tab.label)}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

/** 移动端底部标签栏：风格可在「水晶滑块 / 胶囊徽标」之间切换（顶部导航右侧） */
export default function MobileTabBar() {
  const { t } = useI18n();
  const pathname = usePathname();
  const [navStyle] = useNavStyle();
  const [pressed, setPressed] = useState<string | null>(null);
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const seq = useRef(0);
  const { identity } = useSessionIdentity();

  // 登录 / 注册等认证页不显示底部导航：那些 tab 指向的页面都要登录，
  // 摆在这里只会让访客点了被弹回登录页。
  const isAuthPage = pathname ? isPublicAuthPath(pathname) : false;

  const spawnRipple = useCallback((key: string) => {
    const id = (seq.current += 1);
    setRipples((prev) => [...prev.slice(-3), { key, id }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((item) => item.id !== id));
    }, 640);
  }, []);

  const onPress = useCallback(
    (key: string) => {
      setPressed(key);
      spawnRipple(key);
    },
    [spawnRipple],
  );

  const onRelease = useCallback(() => setPressed(null), []);

  const shared: NavShared = {
    pathname,
    pressed,
    ripples,
    onPress,
    onRelease,
    label: t,
    unlocked: identity.canUseAiPicks,
  };

  if (isAuthPage) return null;

  return navStyle === "capsule" ? <CapsuleNav {...shared} /> : <CrystalNav {...shared} />;
}