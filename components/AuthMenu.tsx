"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { SessionUser } from "@/lib/auth/session";
import { useI18n } from "@/lib/i18n";
import PalettePicker from "@/components/theme/PalettePicker";
import { usePalette } from "@/components/theme/PaletteProvider";

type SessionResponse = {
  authEnabled: boolean;
  user: SessionUser | null;
  platform?: { role?: string; canViewConsole?: boolean; canManage?: boolean } | null;
};

/** Header account menu. Hidden when AUTH_ENABLED is off. */
export default function AuthMenu() {
  const { t } = useI18n();
  const { theme } = usePalette();
  const [authEnabled, setAuthEnabled] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [canViewConsole, setCanViewConsole] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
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

  if (!loaded || !authEnabled) return null;

  if (!user) {
    return (
      <Link
        href="/login"
        className="flex h-8 items-center rounded-lg px-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
      >
        {t("登录")}
      </Link>
    );
  }

  const initial = (user.displayName || user.email || "?").slice(0, 1).toUpperCase();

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
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={t("账号菜单")}
        aria-haspopup="menu"
        aria-expanded={open}
        title={user.email}
        className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-accent-soft text-[12.5px] font-semibold text-accent transition-colors hover:border-accent"
      >
        {initial}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-1.5 w-[256px] rounded-xl border border-border bg-popover p-1 shadow-[var(--shadow-pop)] rise"
        >
          <div className="px-2.5 py-2">
            <p className="truncate text-[13px] font-medium text-foreground">{user.displayName}</p>
            <p className="truncate text-[12.5px] text-muted-foreground">{user.email}</p>
          </div>
          <div className="my-1 h-px bg-border" />
          {canViewConsole && (
            <Link
              href="/admin"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center rounded-lg bg-accent-soft px-2.5 py-1.5 text-left text-[13px] font-medium text-accent transition-colors hover:bg-hover"
            >
              {t("后台管理")}
            </Link>
          )}
          <Link
            href="/team"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[13px] text-foreground/85 transition-colors hover:bg-hover hover:text-foreground"
          >
            {t("团队")}
          </Link>
          <div className="my-1 h-px bg-border" />
          {/* 配色：预设 + 自动配色，与后台面板共用同一份数据 */}
          <div className="px-1.5 pb-1 pt-0.5">
            <PalettePicker theme={theme} compact />
          </div>
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            role="menuitem"
            onClick={signOut}
            className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[13px] text-foreground/85 transition-colors hover:bg-hover hover:text-foreground"
          >
            {t("退出登录")}
          </button>
        </div>
      )}
    </div>
  );
}
