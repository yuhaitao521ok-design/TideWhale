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
