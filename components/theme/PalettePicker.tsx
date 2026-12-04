"use client";

import { ADMIN_PRESETS, type AdminPalette, type AdminTheme } from "@/lib/admin-appearance";
import { useI18n } from "@/lib/i18n";

import { usePalette } from "@/components/theme/PaletteProvider";

/** 三色小方块：页面 / 卡片 / 按钮（预设列表里的缩略图） */
function Swatch({ palette }: { palette: AdminPalette }) {
  return (
    <span aria-hidden className="relative block h-6 w-6 overflow-hidden rounded-md border border-black/10 dark:border-white/15">
      <span className="absolute inset-0" style={{ background: palette.page }} />
      <span
        className="absolute inset-[3px] rounded-[3px]"
        style={{ background: palette.card }}
      />
      <span
        className="absolute bottom-[3px] right-[3px] h-2 w-2 rounded-full"
        style={{ background: palette.accent }}
      />
    </span>
  );
}

/**
 * 配色选择器（头像菜单里用）。
 *
 * 只给两种操作，不再让用户逐个色槽挑：
 *  1. 一排「已经调好」的预设（点一下就整站换色，并自动切到相配的明暗）；
 *  2. 「自动配色」—— 和后台那颗按钮完全一样：随机页面/卡片/按钮 + 随机明暗。
 *
 * 数据和后台共用 `PaletteProvider`，所以在这里改完，后台面板显示的是同一套，
 * 也会同步到账号（`/api/me/settings` 的 appearance 分区）。
 */
export default function PalettePicker({
  theme,
  compact = false,
}: {
  theme: AdminTheme;
  /** 头像菜单里用紧凑版：预设一行 5 个、按钮更小 */
  compact?: boolean;
}) {
  const { t } = useI18n();
  const { set, applyPreset, shuffle, reset } = usePalette();

  const isDefault = !set.shared && !set.light && !set.dark;
  const current = set.shared;

  const isActive = (preset: AdminPalette) =>
    Boolean(current) &&
    current!.page === preset.page &&
    current!.card === preset.card &&
    current!.accent === preset.accent;

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
          {t("页面配色")}
        </span>
        {!isDefault && (
          <button
            type="button"
            onClick={reset}
            className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          >
            {t("跟随站点")}
          </button>
        )}
      </div>

      <div className="grid grid-cols-5 gap-1">
        {ADMIN_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            onClick={() => applyPreset(preset)}
            aria-pressed={isActive(preset)}
            title={t(preset.name)}
            className={`flex items-center justify-center rounded-md border p-0.5 transition-[border-color,transform] hover:-translate-y-0.5 ${
              isActive(preset)
                ? "border-accent ring-1 ring-accent/40"
                : "border-border hover:border-accent/50"
            }`}
          >
            <Swatch palette={preset} />
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={shuffle}
          className="tech-btn-primary h-7 flex-1 text-[12px]"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="3.5" y="3.5" width="17" height="17" rx="4" stroke="currentColor" strokeWidth="1.9" />
            <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" />
            <circle cx="15.5" cy="15.5" r="1.5" fill="currentColor" />
            <circle cx="15.5" cy="8.5" r="1.5" fill="currentColor" />
          </svg>
          {t("自动配色")}
        </button>
        <span className="tech-chip shrink-0" title={t("当前明暗会用对应的一套配色")}>
          {theme === "dark" ? t("暗色") : t("亮色")}
        </span>
      </div>
    </div>
  );
}
