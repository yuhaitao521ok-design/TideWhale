"use client";

import { useEffect, useRef, useState } from "react";

import ThemeToggle from "@/components/ThemeToggle";
import {
  EMPTY_PALETTE_SET,
  randomPalettePair,
  resolvePalette,
  sitePalette,
  type AdminPalette,
  type AdminPaletteSet,
  type AdminTheme,
} from "@/lib/admin-appearance";
import { useI18n } from "@/lib/i18n";
import { setThemeMode } from "@/lib/theme-mode";

/** 与云端同步的状态：未知（还没问过）/ 已同步 / 只在本机。 */
export type AdminSyncState = "unknown" | "cloud" | "local";

/** 三个预览小圆点：页面 / 卡片 / 按钮。 */
export function PaletteDots({ palette, theme }: { palette: AdminPalette | null; theme: AdminTheme }) {
  const value = palette ?? sitePalette(theme);
  const dots: Array<[string, string]> = [
    ["page", value.page],
    ["card", value.card],
    ["accent", value.accent],
  ];

  return (
    <span aria-hidden className="flex items-center gap-0.5">
      {dots.map(([slot, hex]) => (
        <span
          key={slot}
          className="h-3 w-3 rounded-full border border-black/15 dark:border-white/25"
          style={{ background: hex }}
        />
      ))}
    </span>
  );
}

/**
 * 后台外观面板（弹出式）——**只留一个按钮**。
 *
 * 之前是「三个色槽 × 16 色 + 10 套预设 + 共用/亮色/暗色三个作用域 + 取色器」，
 * 选择成本高，而且浅色随机结果接近白色，看起来像「点了没反应」。
 *
 * 现在：
 *  - 「换一套配色」→ 同一色系里生成亮 + 暗两套，同时随机切换明暗（不需要你选）；
 *  - 页面 / 卡片 / 按钮三个颜色每次都不同，浅色也保证是「明显的淡彩」；
 *  - 想回到原样就点「恢复站点默认配色」。
 *
 * 配色以**内联 CSS 变量**写在后台根节点上，主站不受影响；
 * 登录状态下会同步到账号（`/api/me/settings` 的 `appearance` 分区）。
 */
export default function AdminAppearance({
  set,
  theme,
  onChange,
  syncState,
}: {
  set: AdminPaletteSet;
  theme: AdminTheme;
  onChange: (next: AdminPaletteSet) => void;
  syncState: AdminSyncState;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const effective = resolvePalette(set, theme) ?? sitePalette(theme);
  const isDefault = !set.shared && !set.light && !set.dark;

  /** 一次随机：页面/卡片/按钮全换，并随机决定切到亮还是暗 */
  function shuffle() {
    const pair = randomPalettePair();
    onChange({ shared: null, light: pair.light, dark: pair.dark });
    setThemeMode(pair.theme);
  }

  const syncLabel =
    syncState === "cloud" ? t("已同步到账号") : syncState === "local" ? t("仅保存在本机") : null;

  const slots: Array<{ key: string; label: string; hex: string }> = [
    { key: "page", label: t("页面"), hex: effective.page },
    { key: "card", label: t("卡片"), hex: effective.card },
    { key: "accent", label: t("按钮"), hex: effective.accent },
  ];

  return (
    <div className="relative" ref={panelRef}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-[13px] transition-colors ${
            open
              ? "border-accent/60 text-foreground"
              : "border-border text-muted-foreground hover:border-accent/40 hover:text-foreground"
          }`}
        >
          <PaletteDots palette={effective} theme={theme} />
          <span>{t("外观")}</span>
        </button>
        <ThemeToggle />
      </div>

      {open && (
        <div
          role="dialog"
          aria-label={t("外观")}
          className="absolute right-0 top-full z-50 mt-2 w-[292px] rounded-xl border border-border bg-popover p-3 shadow-[var(--shadow-pop)]"
        >
          <p className="text-[11.5px] uppercase tracking-[0.08em] text-muted-foreground">
            {t("当前配色")}
          </p>

          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {slots.map((slot) => (
              <div key={slot.key} className="min-w-0">
                <span
                  className="block h-10 rounded-md border border-black/10 dark:border-white/15"
                  style={{ background: slot.hex }}
                />
                <p className="mt-1 truncate text-[11px] text-muted-foreground">{slot.label}</p>
                <p className="num truncate text-[10.5px] text-muted-foreground/80">{slot.hex}</p>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={shuffle}
            className="tech-btn-primary mt-3 h-9 w-full text-[13.5px]"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="3.5" y="3.5" width="17" height="17" rx="4" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" />
              <circle cx="15.5" cy="15.5" r="1.4" fill="currentColor" />
              <circle cx="15.5" cy="8.5" r="1.4" fill="currentColor" />
            </svg>
            {t("换一套配色")}
          </button>
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
            {t("页面 / 卡片 / 按钮一次全换，并随机切换明暗")}
          </p>

          <button
            type="button"
            onClick={() => onChange({ ...EMPTY_PALETTE_SET })}
            disabled={isDefault}
            className="tech-btn mt-2 h-8 w-full text-[12.5px]"
          >
            {t("恢复站点默认配色")}
          </button>
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
            {t("文字与分隔线会按对比度自动适配，任意配色都能看清。")}
          </p>

          {syncLabel && (
            <p className="mt-1.5 flex items-center gap-1 text-[11px] leading-4 text-muted-foreground">
              <span
                aria-hidden
                className={`h-1.5 w-1.5 rounded-full ${
                  syncState === "cloud" ? "bg-positive-text" : "bg-border-strong"
                }`}
              />
              {syncLabel}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
