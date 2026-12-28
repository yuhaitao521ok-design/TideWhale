"use client";

import { useState } from "react";

/**
 * 带范围的数字输入框。输入过程中先保留原文，数值在范围内才生效，失焦时再修正到范围内；
 * 否则边输入边修正，会把「14」变成「24」（先打的 1 被改成下限 2）。
 */
export default function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  className = "h-7 w-[76px] bg-card text-[12px]",
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  /** 尺寸与字号 */
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft ?? String(value)}
      onChange={(event) => {
        setDraft(event.target.value);
        const next = Number.parseFloat(event.target.value);
        if (Number.isFinite(next) && next >= min && next <= max) onChange(next);
      }}
      onBlur={() => {
        const next = Number.parseFloat(draft ?? "");
        if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
        setDraft(null);
      }}
      aria-label={label}
      className={`num rounded-md border border-border px-2 text-right outline-none transition-colors focus:border-accent/60 focus:ring-2 focus:ring-accent/15 ${className}`}
    />
  );
}
