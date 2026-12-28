"use client";

import { ADMIN_PRESETS, matchPreset, sitePalette, type AdminPalette } from "@/lib/admin-appearance";
import { useI18n } from "@/lib/i18n";
import { usePalette } from "@/components/theme/PaletteProvider";

/** 迷你页面：底色 + 卡片 + 按钮色，一眼看出这套配色的样子 */
export function PaletteSwatch({
  palette,
  className = "h-10 w-full",
}: {
  palette: AdminPalette;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={`relative block shrink-0 overflow-hidden rounded-md border border-black/10 dark:border-white/15 ${className}`}
      style={{ background: palette.page }}
    >
      <span
        className="absolute inset-x-[16%] bottom-0 top-[26%] rounded-t-[3px]"
        style={{ background: palette.card }}
      />
      <span
        className="absolute bottom-[18%] left-[28%] h-[26%] w-[44%] rounded-full"
        style={{ background: palette.accent }}
      />
    </span>
  );
}

/** 当前配色的名称（菜单里那一行右侧显示） */
export function usePaletteName(): string {
  const { t } = useI18n();
  const { set } = usePalette();
  if (!set.shared && !set.light && !set.dark) return t("默认");
  const preset = matchPreset(set);
  return preset ? t(preset.name) : t("自定义");
}

/**
 * 配色选择（头像菜单的第二层）。
 *
 * 预设都有亮、暗两版，缩略图按当前明暗显示；选配色不会改变明暗。
 * 结果由 `PaletteProvider` 写到 `<html>` 并同步到账号，前台与后台一起生效。
 */
export default function PalettePicker() {
  const { t } = useI18n();
  const { set, theme, syncState, applyPreset, shuffle, reset } = usePalette();

  const isDefault = !set.shared && !set.light && !set.dark;
  const activeName = matchPreset(set)?.name;

  const choices = [
    { name: "默认", palette: sitePalette(theme), active: isDefault, pick: reset },
    ...ADMIN_PRESETS.map((preset) => ({
      name: preset.name,
      palette: preset[theme],
      active: activeName === preset.name,
      pick: () => applyPreset(preset),
    })),
  ];

  return (
    <div>
      <div className="grid grid-cols-4 gap-1">
        {choices.map((choice) => (
          <button
            key={choice.name}
            type="button"
            onClick={choice.pick}
            aria-pressed={choice.active}
            className={`flex min-w-0 flex-col items-center gap-1 rounded-lg p-1 text-[11.5px] leading-4 transition-colors ${
              choice.active
                ? "bg-accent-soft font-medium text-foreground ring-1 ring-accent"
                : "text-muted-foreground hover:bg-hover hover:text-foreground"
            }`}
          >
            <PaletteSwatch palette={choice.palette} />
            <span className="w-full truncate text-center">{t(choice.name)}</span>
          </button>
        ))}
      </div>

      <button type="button" onClick={shuffle} className="tech-btn mt-2 h-8 w-full text-[12.5px]">
        {t("随机一套")}
      </button>
      {syncState !== "unknown" && (
        <p className="mt-2 text-[11.5px] text-muted-foreground">
          {syncState === "cloud" ? t("已同步到账号") : t("仅保存在本机")}
        </p>
      )}
    </div>
  );
}
