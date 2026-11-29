/**
 * 机构持仓页（`/institutions`）用到的纯格式化函数。
 *
 * 从 `components/institutions/InstitutionsDashboard.tsx` 抽出（2026-11-29）：
 * 这些函数不依赖 React 与请求，抽出来才能直接单测，也让那份 2,200 行的组件
 * 少一点"顺手工具"的噪音。
 */

import { formatCompact } from "@/lib/format";

/** 头像用的首字母 / 首字：中文名取第一个汉字，西文名取前两个词首字母 */
export function initials(name: string): string {
  const trimmed = name.trim();
  const cjk = /[\u4e00-\u9fff]/.exec(trimmed);
  if (cjk) return cjk[0];
  return trimmed
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

/** `2026-06-30` → `2026 Q2`；无法解析时原样返回（空值返回 `--`） */
export function quarterLabel(period: string | null): string {
  if (!period) return "--";
  const match = /^(\d{4})-(\d{2})/.exec(period);
  if (!match) return period;
  const month = Number(match[2]);
  if (!Number.isFinite(month) || month < 1 || month > 12) return period;
  return `${match[1]} Q${Math.ceil(month / 3)}`;
}

/** 带符号的紧凑数字：`+1.2万` 风格；用 U+2212 负号对齐排版 */
export function signedCompact(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "--";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${formatCompact(Math.abs(value))}`;
}

/** 带符号的金额：`+$1.2万` */
export function signedMoney(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "--";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}$${formatCompact(Math.abs(value))}`;
}
