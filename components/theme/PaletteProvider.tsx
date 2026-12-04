"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  EMPTY_PALETTE_SET,
  buildAdminThemeVars,
  isDarkColor,
  randomPalettePair,
  readAdminAppearance,
  resolvePalette,
  writeAdminAppearance,
  type AdminAppearanceRecord,
  type AdminPalette,
  type AdminPaletteSet,
} from "@/lib/admin-appearance";
import { setThemeMode, useThemeMode } from "@/lib/theme-mode";
import {
  pickNewerSection,
  sanitizeSettingsData,
  type CloudSettingsPayload,
  type SettingsSection,
} from "@/lib/user-settings";

/**
 * 全站配色 Provider。
 *
 * 之前配色只活在 `/admin` 页面里（状态 + 云同步都在那个组件里）。
 * 现在把它提到根布局：**后台面板与头像菜单共用同一份数据**，
 * 配色以 CSS 变量写到 `<html>`，所以整站（含弹层）都会跟着变。
 *
 * 同步策略沿用原来的规则：
 *  - 先读本地（首屏不闪），再问云端，按 `updatedAt` 取新的；
 *  - 本地更新 → 800ms 防抖上行；
 *  - 云端 501/404/网络异常 → 静默降级为「仅本机」。
 */

export type PaletteSyncState = "unknown" | "cloud" | "local";

interface PaletteContextValue {
  /** 三作用域原始数据（shared / light / dark） */
  set: AdminPaletteSet;
  /** 当前明暗下真正生效的配色；null = 跟随站点默认 */
  effective: AdminPalette | null;
  theme: "light" | "dark";
  syncState: PaletteSyncState;
  /** 直接写入一整套（会打时间戳并同步到账号） */
  apply: (next: AdminPaletteSet) => void;
  /** 自动配色：随机页面/卡片/按钮 + 随机明暗（和后台那个按钮一致） */
  shuffle: () => void;
  /** 套用一套预设：亮暗自动切到与它相配的那一边 */
  applyPreset: (palette: AdminPalette) => void;
  /** 回到「跟随站点」 */
  reset: () => void;
}

const PaletteContext = createContext<PaletteContextValue | null>(null);

export function usePalette(): PaletteContextValue {
  const value = useContext(PaletteContext);
  if (!value) throw new Error("usePalette 必须在 <PaletteProvider> 内使用");
  return value;
}

function hasSettings(value: unknown): value is CloudSettingsPayload {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}


export default function PaletteProvider({ children }: { children: React.ReactNode }) {
  const theme = useThemeMode();
  const [record, setRecord] = useState<AdminAppearanceRecord | null>(null);
  const [syncState, setSyncState] = useState<PaletteSyncState>("unknown");

  const recordRef = useRef<AdminAppearanceRecord | null>(null);
  const versionRef = useRef(0);
  const readyRef = useRef(false);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const applyRemote = useCallback((section: SettingsSection<AdminPaletteSet>) => {
    const next: AdminAppearanceRecord = { updatedAt: section.updatedAt, set: section.value };
    recordRef.current = next;
    setRecord(next);
    writeAdminAppearance(typeof window === "undefined" ? null : window.localStorage, next);
  }, []);

  /** 上行到账号设置（appearance 分区）；单飞 + while 循环，连点多次也只发一次 */
  const flush = useCallback(async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    let retries = 0;
    try {
      while (dirtyRef.current) {
        dirtyRef.current = false;
        const current = recordRef.current;
        if (!current) break;

        const response = await fetch("/api/me/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sections: { appearance: { updatedAt: current.updatedAt, value: current.set } },
            expectedVersion: versionRef.current,
          }),
        });
        const payload = (await response.json().catch(() => ({}))) as {
          settings?: CloudSettingsPayload | null;
        };

        if (response.ok && payload.settings) {
          versionRef.current = payload.settings.version;
          setSyncState("cloud");
          continue;
        }

        if (response.status === 409 && payload.settings) {
          versionRef.current = payload.settings.version;
          const remote = sanitizeSettingsData(payload.settings.data).appearance;
          const mine = recordRef.current;
          if (remote && mine && remote.updatedAt > mine.updatedAt) {
            applyRemote(remote);
            setSyncState("cloud");
            break;
          }
          if (retries < 2) {
            retries += 1;
            dirtyRef.current = true;
            continue;
          }
          setSyncState("local");
          break;
        }

        // 501（迁移未应用）/ 404（认证未启用）/ 其它 → 仅本机
        setSyncState("local");
        break;
      }
    } catch {
      setSyncState("local");
    } finally {
      savingRef.current = false;
    }
  }, [applyRemote]);

  const apply = useCallback(
    (next: AdminPaletteSet) => {
      const nextRecord: AdminAppearanceRecord = { updatedAt: Date.now(), set: next };
      recordRef.current = nextRecord;
      setRecord(nextRecord);
      writeAdminAppearance(typeof window === "undefined" ? null : window.localStorage, nextRecord);

      if (!readyRef.current) return;
      dirtyRef.current = true;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void flush();
      }, 800);
    },
    [flush],
  );

  // 首次挂载：本地 → 云端
  useEffect(() => {
    const storage = typeof window === "undefined" ? null : window.localStorage;
    const local = readAdminAppearance(storage);
    if (local) {
      recordRef.current = local;
      setRecord(local);
    }

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/me/settings", { cache: "no-store" });
        if (cancelled) return;
        const payload = (await response.json().catch(() => ({}))) as {
          settings?: CloudSettingsPayload | null;
        };
        if (!response.ok || !hasSettings(payload.settings)) {
          setSyncState("local");
          return;
        }

        versionRef.current = payload.settings.version;
        const remote = sanitizeSettingsData(payload.settings.data).appearance;
        const mine = recordRef.current;
        const winner = pickNewerSection(
          mine ? { updatedAt: mine.updatedAt, value: mine.set } : undefined,
          remote,
        );

        readyRef.current = true;
        setSyncState("cloud");

        if (winner === "remote" && remote) {
          applyRemote(remote);
          return;
        }
        if (winner === "local" && mine) {
          dirtyRef.current = true;
          void flush();
        }
      } catch {
        if (!cancelled) setSyncState("local");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyRemote, flush]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const set = record?.set ?? EMPTY_PALETTE_SET;
  const effective = useMemo(() => resolvePalette(set, theme), [set, theme]);

  // 把配色写到 <html>：整站（含 portal 出去的弹层）都会继承
  const appliedRef = useRef<string[]>([]);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const vars = effective ? buildAdminThemeVars(effective) : {};
    for (const key of appliedRef.current) {
      if (!(key in vars)) root.style.removeProperty(key);
    }
    for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
    appliedRef.current = Object.keys(vars);
  }, [effective]);

  const shuffle = useCallback(() => {
    const pair = randomPalettePair();
    apply({ shared: null, light: pair.light, dark: pair.dark });
    setThemeMode(pair.theme);
  }, [apply]);

  const applyPreset = useCallback(
    (palette: AdminPalette) => {
      apply({ shared: palette, light: null, dark: null });
      // 预设本身有明暗倾向（午夜蓝→深色、奶油→浅色），顺手切过去，省得用户自己找
      setThemeMode(isDarkColor(palette.card) ? "dark" : "light");
    },
    [apply],
  );

  const reset = useCallback(() => apply({ ...EMPTY_PALETTE_SET }), [apply]);

  const value = useMemo<PaletteContextValue>(
    () => ({ set, effective, theme, syncState, apply, shuffle, applyPreset, reset }),
    [set, effective, theme, syncState, apply, shuffle, applyPreset, reset],
  );

  return <PaletteContext.Provider value={value}>{children}</PaletteContext.Provider>;
}

