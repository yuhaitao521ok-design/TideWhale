"use client";

import { useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";

/**
 * 当前明暗（读 `<html class="dark">`，由 ThemeToggle 切换）。
 *
 * 只给需要按明暗换具体色值的地方用（例如相关性热力图：
 * 亮色要越强越深、暗色要越强越亮，同一个色阶不可能两边都对）。
 * 其余地方继续用 CSS 变量，不需要这个 hook。
 *
 * SSR 期间返回 "light"，挂载后再对齐真实状态，避免水合不一致。
 */
export function useThemeMode(): ThemeMode {
  const [theme, setTheme] = useState<ThemeMode>("light");

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setTheme(root.classList.contains("dark") ? "dark" : "light");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return theme;
}

/** 主题的 localStorage key（与根布局的首帧脚本共用同一个） */
export const THEME_STORAGE_KEY = "data-insider:theme";

/**
 * 直接设置明暗（不需要按钮）。
 *
 * 只改 `<html class="dark">` 并写 localStorage：
 *  - `useThemeMode()` 观察 class 变化，会自动重渲染；
 *  - 首帧脚本读同一个 key，刷新后不会闪白。
 *
 * 后台「换一套配色」要随机切换明暗，就靠这个函数。
 */
export function setThemeMode(mode: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", mode === "dark");
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // 隐私模式写入失败时，至少当前会话已经切过去了
  }
}

