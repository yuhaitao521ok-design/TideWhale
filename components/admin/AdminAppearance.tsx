"use client";

import ThemeToggle from "@/components/ThemeToggle";
import { useI18n } from "@/lib/i18n";
import {
  ADMIN_ACCENTS,
  ADMIN_ACCENT_FOLLOW,
  ADMIN_ACCENT_LABELS,
  ADMIN_ACCENT_SWATCH,
  writeAdminAccent,
  type AdminAccentChoice,
} from "@/lib/admin-appearance";

const CHOICES: AdminAccentChoice[] = [ADMIN_ACCENT_FOLLOW, ...ADMIN_ACCENTS];

/**
 * 后台配色控制：
 * - 亮/暗主题复用全站开关（写入同一个 localStorage key）
 * - 强调色只作用于后台根节点（data-admin-accent），不影响主站
 */
export default function AdminAppearance({
  accent,
  onChange,
}: {
  accent: AdminAccentChoice;
  onChange: (choice: AdminAccentChoice) => void;
}) {
  const { t } = useI18n();

  // 只改后台根节点的属性，不碰 <html>，避免配色溢出到主站
  function pick(choice: AdminAccentChoice) {
    onChange(choice);
    writeAdminAccent(typeof window === "undefined" ? null : window.localStorage, choice);
  }

  return (
    <div className="flex items-center gap-1.5">
      <div
        className="flex items-center gap-1 rounded-lg border border-border bg-card px-1.5 py-1"
        role="group"
        aria-label={t("后台配色")}
      >
        {CHOICES.map((choice) => {
          const active = choice === accent;
          return (
            <button
              key={choice}
              type="button"
              onClick={() => pick(choice)}
              aria-pressed={active}
              aria-label={t(ADMIN_ACCENT_LABELS[choice])}
              title={t(ADMIN_ACCENT_LABELS[choice])}
              className={`h-5 w-5 rounded-md border transition-transform ${
                active
                  ? "border-foreground/70 ring-1 ring-foreground/30"
                  : "border-border hover:scale-110"
              }`}
              style={{ background: ADMIN_ACCENT_SWATCH[choice] }}
            >
              <span className="sr-only">{t(ADMIN_ACCENT_LABELS[choice])}</span>
            </button>
          );
        })}
      </div>
      <ThemeToggle />
    </div>
  );
}
