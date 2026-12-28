"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { SessionUser } from "@/lib/auth/session";
import { LOCALES, LOCALE_META, useI18n, type Locale } from "@/lib/i18n";
import NavStyleSwitcher from "@/components/NavStyleSwitcher";
import SegmentedControl from "@/components/SegmentedControl";
import PalettePicker, { PaletteSwatch, usePaletteName } from "@/components/theme/PalettePicker";
import { usePalette } from "@/components/theme/PaletteProvider";
import { sitePalette } from "@/lib/admin-appearance";
import { setThemeMode, type ThemeMode } from "@/lib/theme-mode";

type SessionResponse = {
  authEnabled: boolean;
  user: SessionUser | null;
  platform?: { role?: string; canViewConsole?: boolean; canManage?: boolean } | null;
};

const GITHUB_URL = "https://github.com/yuhaitao521ok-design/TideWhale";

const ROW_CLASS =
  "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] text-foreground/85 transition-colors hover:bg-hover hover:text-foreground";

/** 菜单用的线性图标，统一 16px */
function Icon({ d }: { d: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  console: "M4 5h16v14H4zM4 10h16M9 10v9",
  team: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5a7.5 7.5 0 0 1 15 0",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2.5v2M12 19.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z",
  code: "m8 7-5 5 5 5M16 7l5 5-5 5",
  external: "M8 16 17 7M9 7h8v8",
  signOut: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  next: "m9 5 7 7-7 7",
  back: "m15 5-7 7 7 7",
};

/**
 * 顶栏唯一的个人入口：账号、明暗、配色、语言、GitHub 都在这里。
 *
 * 未登录或登录功能关闭时也会显示（头像换成人形图标），否则访客就没地方切语言和明暗了。
 */
export default function AuthMenu() {
  const { t, locale, setLocale } = useI18n();
  const { theme, effective } = usePalette();
  const paletteName = usePaletteName();
  const pathname = usePathname();
  const [authEnabled, setAuthEnabled] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [canViewConsole, setCanViewConsole] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  /** 弹层里的第几层：主菜单 / 选配色 */
  const [view, setView] = useState<"main" | "palette">("main");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/auth/session", { cache: "no-store" })
      .then((response) => response.json() as Promise<SessionResponse>)
      .then((data) => {
        if (cancelled) return;
        setAuthEnabled(Boolean(data.authEnabled));
        setUser(data.user ?? null);
        setCanViewConsole(Boolean(data.platform?.canViewConsole));
      })
      .catch(() => {
        if (!cancelled) setAuthEnabled(false);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    function handleClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handleClick);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const initial = user ? (user.displayName || user.email || "?").slice(0, 1).toUpperCase() : null;
  const showSignIn = loaded && authEnabled && !user;

  function toggleOpen() {
    setView("main");
    setOpen((prev) => !prev);
  }

  async function signOut() {
    setOpen(false);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // The local state still clears; the user can retry if needed.
    }
    setUser(null);
    // Full reload so the dashboard leaves the user-scoped cache and shows guest data.
    window.location.assign("/");
  }

  return (
    <div ref={rootRef} className="relative flex items-center gap-1.5">
      {showSignIn && (
        <Link
          href="/login"
          className="flex h-8 items-center rounded-lg px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
        >
          {t("登录")}
        </Link>
      )}
      <button
        type="button"
        onClick={toggleOpen}
        aria-label={t("账号与设置")}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={user?.email ?? t("账号与设置")}
        className={`flex h-9 w-9 items-center justify-center rounded-full border bg-accent-soft text-[13px] font-semibold text-accent transition-colors hover:border-accent ${
          open ? "border-accent" : "border-border"
        }`}
      >
        {initial ?? <Icon d={ICONS.user} />}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("账号与设置")}
          className="scroll-thin absolute right-0 top-full z-50 mt-2 max-h-[calc(100dvh-72px)] w-[288px] overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-[var(--shadow-pop)] rise"
        >
          {view === "palette" ? (
            <>
              <button type="button" onClick={() => setView("main")} className={`${ROW_CLASS} font-medium`}>
                <Icon d={ICONS.back} />
                {t("配色")}
              </button>
              <div className="px-1.5 pb-1.5 pt-1">
                <PalettePicker />
              </div>
            </>
          ) : (
            <>
              {user && (
                <>
                  <div className="px-2.5 pb-2 pt-1.5">
                    <p className="truncate text-[13.5px] font-medium text-foreground">
                      {user.displayName}
                    </p>
                    <p className="truncate text-[12.5px] text-muted-foreground">{user.email}</p>
                  </div>
                  {canViewConsole && !pathname.startsWith("/admin") && (
                    <Link href="/admin" onClick={() => setOpen(false)} className={ROW_CLASS}>
                      <Icon d={ICONS.console} />
                      {t("后台管理")}
                    </Link>
                  )}
                  <Link href="/team" onClick={() => setOpen(false)} className={ROW_CLASS}>
                    <Icon d={ICONS.team} />
                    {t("团队")}
                  </Link>
                  <div className="my-1.5 h-px bg-border" />
                </>
              )}

              <div className="space-y-2.5 px-2.5 py-1.5">
                <div>
                  <p className="mb-1.5 text-[12px] text-muted-foreground">{t("外观")}</p>
                  <SegmentedControl<ThemeMode>
                    label={t("外观")}
                    value={theme}
                    onChange={setThemeMode}
                    options={[
                      { value: "light", label: t("亮色"), icon: <Icon d={ICONS.sun} /> },
                      { value: "dark", label: t("暗色"), icon: <Icon d={ICONS.moon} /> },
                    ]}
                  />
                </div>
                <div>
                  <p className="mb-1.5 text-[12px] text-muted-foreground">{t("语言")}</p>
                  <SegmentedControl<Locale>
                    label={t("切换语言 / Language")}
                    value={locale}
                    onChange={setLocale}
                    options={LOCALES.map((item) => ({ value: item, label: LOCALE_META[item].label }))}
                  />
                </div>
                <NavStyleSwitcher />
              </div>

              <button type="button" onClick={() => setView("palette")} className={ROW_CLASS}>
                <PaletteSwatch palette={effective ?? sitePalette(theme)} className="h-4 w-4 rounded-[4px]" />
                <span className="flex-1">{t("配色")}</span>
                <span className="text-[12.5px] text-muted-foreground">{paletteName}</span>
                <Icon d={ICONS.next} />
              </button>

              <div className="my-1.5 h-px bg-border" />
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer noopener"
                onClick={() => setOpen(false)}
                className={ROW_CLASS}
              >
                <Icon d={ICONS.code} />
                <span className="flex-1">{t("GitHub 仓库")}</span>
                <span className="text-muted-foreground">
                  <Icon d={ICONS.external} />
                </span>
              </a>
              {user && (
                <button type="button" onClick={signOut} className={ROW_CLASS}>
                  <Icon d={ICONS.signOut} />
                  {t("退出登录")}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
