"use client";

import ThemeToggle from "@/components/ThemeToggle";
import { useI18n } from "@/lib/i18n";
import {
  ADMIN_ACCENTS,
  ADMIN_ACCENT_FOLLOW,
  ADMIN_ACCENT_LABELS,
  ADMIN_ACCENT_SWATCH,
  ADMIN_SURFACES,
  ADMIN_SURFACE_FOLLOW,
  ADMIN_SURFACE_LABELS,
  ADMIN_SURFACE_SWATCH,
  writeAdminAccent,
  writeAdminSurface,
  type AdminAccentChoice,
  type AdminSurfaceChoice,
} from "@/lib/admin-appearance";

const ACCENT_CHOICES: AdminAccentChoice[] = [ADMIN_ACCENT_FOLLOW, ...ADMIN_ACCENTS];
const SURFACE_CHOICES: AdminSurfaceChoice[] = [ADMIN_SURFACE_FOLLOW, ...ADMIN_SURFACES];

function SwatchRow<T extends string>({
  choices,
  value,
  labels,
  swatches,
  onPick,
  groupLabel,
}: {
  choices: readonly T[];
  value: T;
  labels: Record<T, string>;
  swatches: Record<T, string>;
  onPick: (choice: T) => void;
  groupLabel: string;
}) {
  const { t } = useI18n();

  return (
    <div className="flex items-center gap-1" role="group" aria-label={groupLabel}>
      {choices.map((choice) => {
        const active = choice === value;
        return (
          <button
            key={choice}
            type="button"
            onClick={() => onPick(choice)}
            aria-pressed={active}
            aria-label={t(labels[choice])}
            title={t(labels[choice])}
            className={`h-5 w-5 rounded-md border transition-transform ${
              active
                ? "border-foreground/70 ring-1 ring-foreground/30"
                : "border-border hover:scale-110"
            }`}
            style={{ background: swatches[choice] }}
          >
            <span className="sr-only">{t(labels[choice])}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * 后台外观控制，三块互相独立：
 * - 明暗：复用全站开关（同一个 `data-insider:theme`）
 * - 按钮色：`data-admin-accent`，改强调色（按钮、链接、聚焦环）
 * - 页面底色：`data-admin-surface`，改背景 / 卡片 / 分隔线 / 弹层
 *
 * 两者都只挂在 `/admin` 根节点上，主站配色不受影响。
 */
export default function AdminAppearance({
  accent,
  surface,
  onAccentChange,
  onSurfaceChange,
}: {
  accent: AdminAccentChoice;
  surface: AdminSurfaceChoice;
  onAccentChange: (choice: AdminAccentChoice) => void;
  onSurfaceChange: (choice: AdminSurfaceChoice) => void;
}) {
  const { t } = useI18n();

  function pickAccent(choice: AdminAccentChoice) {
    onAccentChange(choice);
    writeAdminAccent(typeof window === "undefined" ? null : window.localStorage, choice);
  }

  function pickSurface(choice: AdminSurfaceChoice) {
    onSurfaceChange(choice);
    writeAdminSurface(typeof window === "undefined" ? null : window.localStorage, choice);
  }

  return (
    <div className="flex items-center gap-1.5">
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border bg-card px-2 py-1.5"
        role="group"
        aria-label={t("外观")}
      >
        <div className="flex items-center gap-1.5">
          <span className="whitespace-nowrap text-[9.5px] leading-none text-muted-foreground">
            {t("按钮色")}
          </span>
          <SwatchRow
            choices={ACCENT_CHOICES}
            value={accent}
            labels={ADMIN_ACCENT_LABELS}
            swatches={ADMIN_ACCENT_SWATCH}
            onPick={pickAccent}
            groupLabel={t("按钮色")}
          />
        </div>
        <span aria-hidden className="h-4 w-px bg-border" />
        <div className="flex items-center gap-1.5">
          <span className="whitespace-nowrap text-[9.5px] leading-none text-muted-foreground">
            {t("页面底色")}
          </span>
          <SwatchRow
            choices={SURFACE_CHOICES}
            value={surface}
            labels={ADMIN_SURFACE_LABELS}
            swatches={ADMIN_SURFACE_SWATCH}
            onPick={pickSurface}
            groupLabel={t("页面底色")}
          />
        </div>
      </div>
      <ThemeToggle />
    </div>
  );
}

