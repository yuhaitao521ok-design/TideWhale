"use client";

import { useEffect, useRef, useState } from "react";

import ThemeToggle from "@/components/ThemeToggle";
import { useI18n } from "@/lib/i18n";
import {
  ADMIN_ACCENT_COLORS,
  ADMIN_CARD_COLORS,
  ADMIN_PAGE_COLORS,
  ADMIN_PRESETS,
  normalizeHex,
  paletteForScope,
  randomPalette,
  resolvePalette,
  sitePalette,
  withPaletteScope,
  type AdminColorOption,
  type AdminPalette,
  type AdminPaletteScope,
  type AdminPaletteSet,
  type AdminTheme,
} from "@/lib/admin-appearance";

type SlotKey = "page" | "card" | "accent";

/** 与云端同步的状态：未知（还没问过）/ 已同步 / 只在本机。 */
export type AdminSyncState = "unknown" | "cloud" | "local";

const SLOT_COLORS: Record<SlotKey, AdminColorOption[]> = {
  page: ADMIN_PAGE_COLORS,
  card: ADMIN_CARD_COLORS,
  accent: ADMIN_ACCENT_COLORS,
};

const SCOPES: AdminPaletteScope[] = ["shared", "light", "dark"];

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

function SlotRow({
  slot,
  label,
  value,
  onPick,
}: {
  slot: SlotKey;
  label: string;
  value: string;
  onPick: (hex: string) => void;
}) {
  const { t } = useI18n();
  const colors = SLOT_COLORS[slot];
  const current = normalizeHex(value);

  return (
    <div className="flex items-start gap-2">
      <span className="mt-1 w-8 shrink-0 text-[11.5px] leading-none text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {colors.map((color) => {
          const active = current === color.hex;
          return (
            <button
              key={`${slot}-${color.hex}`}
              type="button"
              onClick={() => onPick(color.hex)}
              title={`${t(color.name)} ${color.hex}`}
              aria-label={`${label}：${t(color.name)}`}
              aria-pressed={active}
              className={`h-5 w-5 rounded-md border transition-transform hover:scale-110 ${
                active ? "border-foreground ring-1 ring-foreground/40" : "border-black/10 dark:border-white/15"
              }`}
              style={{ background: color.hex }}
            />
          );
        })}
        {/* 取色器：任意颜色 */}
        <label
          title={t("自定义颜色")}
          className="relative flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-border text-[11px] leading-none text-muted-foreground hover:border-foreground/50 hover:text-foreground"
        >
          <span aria-hidden>+</span>
          <input
            type="color"
            value={current ?? "#888888"}
            onChange={(event) => onPick(event.target.value)}
            aria-label={`${label}：${t("自定义颜色")}`}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>
    </div>
  );
}

/**
 * 后台外观面板（弹出式）：
 * - 配色方案：10 套调好的「页面 + 卡片 + 按钮」三色组合
 * - 三个色槽各自可选 16 个内置色，或用取色器挑任意颜色
 * - 随机配色：按和谐关系（同类 / 互补 / 三分）随机生成一套
 * - 作用域：共用 / 亮色 / 暗色 —— 亮暗各存一套时，切到暗色会自动换成暗色那套
 *
 * 选中的配色以**内联 CSS 变量**写在后台根节点上，主站不受影响；
 * 「跟随站点」则清空当前作用域，回到明暗主题默认外观。
 * 登录状态下配色还会同步到账号（`/api/me/settings` 的 `appearance` 分区）。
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
  const [scope, setScope] = useState<AdminPaletteScope>("shared");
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

  const scopeLabels: Record<AdminPaletteScope, string> = {
    shared: t("共用"),
    light: t("亮色"),
    dark: t("暗色"),
  };

  const ownPalette = set[scope];
  const active = paletteForScope(set, scope, theme);
  const effective = resolvePalette(set, theme);

  /** 只改当前作用域，另外两套原样保留。 */
  function commit(next: AdminPalette | null) {
    onChange(withPaletteScope(set, scope, next));
  }

  /** 首次调整某个色槽时，先以当前作用域生效的配色为底，得到一套完整配色。 */
  function patchSlot(slot: SlotKey, hex: string) {
    commit({ ...active, [slot]: hex });
  }

  const presetActive = (preset: AdminPalette) =>
    ownPalette !== null &&
    normalizeHex(ownPalette.page) === normalizeHex(preset.page) &&
    normalizeHex(ownPalette.card) === normalizeHex(preset.card) &&
    normalizeHex(ownPalette.accent) === normalizeHex(preset.accent);

  const scopeHint =
    scope === "shared"
      ? t("亮暗共用同一套配色")
      : ownPalette
        ? scope === theme
          ? t("只在这个明暗下生效")
          : t("切换右上角明暗即可看到效果")
        : t("还没单独设置，先沿用「共用」");

  const syncLabel =
    syncState === "cloud" ? t("已同步到账号") : syncState === "local" ? t("仅保存在本机") : null;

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
          className="absolute right-0 top-full z-50 mt-2 w-[340px] rounded-xl border border-border bg-popover p-3 shadow-[var(--shadow-pop)]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11.5px] uppercase tracking-[0.08em] text-muted-foreground">
              {t("配色方案")}
            </p>
            <div className="flex items-center gap-0.5 rounded-md border border-border p-0.5">
              {SCOPES.map((key) => {
                const selected = scope === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setScope(key)}
                    aria-pressed={selected}
                    className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] transition-colors ${
                      selected
                        ? "bg-accent text-accent-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {scopeLabels[key]}
                    {set[key] !== null && (
                      <span
                        aria-hidden
                        className={`h-1 w-1 rounded-full ${selected ? "bg-accent-foreground" : "bg-accent"}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <p className="mt-1 text-[11.5px] leading-4 text-muted-foreground">{scopeHint}</p>
          <div className="mt-1.5 grid grid-cols-2 gap-1">
            {ADMIN_PRESETS.map((preset) => {
              const selected = presetActive(preset);
              return (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => commit({ page: preset.page, card: preset.card, accent: preset.accent })}
                  aria-pressed={selected}
                  className={`flex items-center gap-1.5 rounded-md border px-1.5 py-1 text-left text-[12.5px] transition-colors ${
                    selected
                      ? "border-accent text-foreground"
                      : "border-border text-muted-foreground hover:border-accent/40 hover:text-foreground"
                  }`}
                >
                  <PaletteDots palette={preset} theme={theme} />
                  <span className="truncate">{t(preset.name)}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 space-y-2 border-t border-border pt-2.5">
            <SlotRow slot="page" label={t("页面")} value={active.page} onPick={(hex) => patchSlot("page", hex)} />
            <SlotRow slot="card" label={t("卡片")} value={active.card} onPick={(hex) => patchSlot("card", hex)} />
            <SlotRow
              slot="accent"
              label={t("按钮")}
              value={active.accent}
              onPick={(hex) => patchSlot("accent", hex)}
            />
          </div>

          <div className="mt-3 flex items-center gap-1.5 border-t border-border pt-2.5">
            <button
              type="button"
              onClick={() => commit(randomPalette())}
              className="flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-accent px-2 text-[13px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="3.5" y="3.5" width="17" height="17" rx="4" stroke="currentColor" strokeWidth="1.8" />
                <circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" />
                <circle cx="15.5" cy="15.5" r="1.4" fill="currentColor" />
                <circle cx="15.5" cy="8.5" r="1.4" fill="currentColor" />
              </svg>
              {t("随机配色")}
            </button>
            <button
              type="button"
              onClick={() => commit(null)}
              disabled={ownPalette === null}
              className="h-7 rounded-md border border-border px-2 text-[13px] text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-40"
            >
              {t("跟随站点")}
            </button>
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
            {t("文字与分隔线会按对比度自动适配，任意配色都能看清。")}
          </p>
          {syncLabel && (
            <p className="mt-0.5 flex items-center gap-1 text-[11.5px] leading-relaxed text-muted-foreground">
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

