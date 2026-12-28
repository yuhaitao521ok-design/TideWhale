"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  DISCLAIMER_EN,
  DISCLAIMER_LOGIN_KEY,
  DISCLAIMER_STORAGE_KEY,
  decideDisclaimer,
  disclaimerAckValue,
  disclaimerZh,
  type DisclaimerReason,
} from "@/lib/disclaimer";
import { useI18n } from "@/lib/i18n";
import { useSessionIdentity } from "@/lib/session-client";

/**
 * 免责声明弹窗（全站唯一入口，挂在根布局里）。
 *
 * 两种触发：
 *  - **已登录：每次登录提示一次**（sessionStorage 记「这次登录已确认」，登出即清，所以退出再登录会再弹）；
 *  - **未登录：首次访问提示一次**（localStorage 记已读版本，版本升级会再弹）。
 *
 * 只有点「我已阅读并知晓」才写记录；点遮罩 / 按 Esc 只关掉本次，下次仍会提示。
 * 弹窗默认不渲染、只在客户端判断，所以不会出现水合不一致。
 */
const POINTS = [
  "行情与财务数据来自公开数据源，可能延迟、缺失或有误，请自行核对后再使用。",
  "任何人依据本站内容做出的投资决策及其后果，均与本项目及作者无关。",
  "本站不售卖任何服务、不推荐个股、不代客理财，也不接受资金委托。",
] as const;

export default function DisclaimerGate() {
  const { locale, t } = useI18n();
  const { identity, loaded } = useSessionIdentity();
  const [reason, setReason] = useState<DisclaimerReason | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const userId = identity.user?.id ?? null;

  // 拿到登录态之后再决定要不要弹（等不到就直接走「首次访问」这条）
  useEffect(() => {
    if (!loaded) return;

    let ackRaw: string | null = null;
    let loginMarker: string | null = null;
    try {
      ackRaw = window.localStorage.getItem(DISCLAIMER_STORAGE_KEY);
      loginMarker = window.localStorage.getItem(DISCLAIMER_LOGIN_KEY);
    } catch {
      // 隐私模式下读不到，就当没读过（会多弹一次，不阻塞使用）
    }

    const decision = decideDisclaimer({ userId, ackRaw, loginMarker });

    // 已登出但本地还留着上次的登录标记：清掉，下次登录重新提示
    if (decision.clearLoginMarker) {
      try {
        window.localStorage.removeItem(DISCLAIMER_LOGIN_KEY);
      } catch {
        // 清不掉最坏是下一次登录不提示，可以接受
      }
    }

    if (decision.show) setReason(decision.reason);
  }, [loaded, userId]);

  const acknowledge = useCallback(() => {
    try {
      // 未登录那条也一并记下，免得登出后又弹一次「首次访问」
      window.localStorage.setItem(DISCLAIMER_STORAGE_KEY, disclaimerAckValue());
      // 登录那条：记住「这个账号这次登录已确认」，登出时会被清掉
      if (reason === "login" && userId) {
        window.localStorage.setItem(DISCLAIMER_LOGIN_KEY, userId);
      }
    } catch {
      // 写不进去（无痕模式 / 配额满）只影响下次是否再提示，不阻塞使用
    }
    setReason(null);
  }, [reason, userId]);

  // 本次先关掉：不写任何记录，下次访问继续提示
  const dismissForNow = useCallback(() => setReason(null), []);

  const open = reason !== null;

  useEffect(() => {
    if (!open) return;

    confirmRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setReason(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 px-4 py-6 backdrop-blur-[2px]"
      onClick={dismissForNow}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="disclaimer-title"
        aria-describedby="disclaimer-body"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[86vh] w-full max-w-[560px] overflow-y-auto rounded-xl border border-border bg-popover p-4 shadow-[var(--shadow-pop)] sm:p-5"
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/50 text-muted-foreground">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 9v4" />
              <path d="M12 16.5h.01" />
              <path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20.2h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
          </span>
          <div className="min-w-0">
            <h2 id="disclaimer-title" className="text-[15.5px] font-semibold leading-6 text-foreground">
              {t("免责声明")}
            </h2>
            <p className="text-[11.5px] leading-4 text-muted-foreground">
              {reason === "login" ? t("登录提示 · Disclaimer") : t("首次访问提示 · Disclaimer")}
            </p>
          </div>
        </div>

        <div id="disclaimer-body" className="mt-3 space-y-2.5">
          <p className="rounded-lg border border-[color:var(--tech-ring)] bg-muted/40 px-3 py-2.5 text-[13px] font-medium leading-[1.75] text-foreground">
            {disclaimerZh(locale)}
          </p>
          <p lang="en" className="px-0.5 text-[12px] italic leading-[1.7] text-foreground/75">
            {DISCLAIMER_EN}
          </p>
          <ul className="space-y-1.5 px-0.5">
            {POINTS.map((point) => (
              <li
                key={point}
                className="flex gap-2 text-[12.5px] leading-[1.7] text-muted-foreground"
              >
                <span aria-hidden="true" className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground" />
                <span className="min-w-0">{t(point)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3.5">
          <button
            ref={confirmRef}
            type="button"
            onClick={acknowledge}
            className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
          >
            {t("我已阅读并知晓")}
          </button>
          <span className="text-[11.5px] leading-4 text-muted-foreground">
            {reason === "login"
              ? t("每次登录都会提示一次，之后可在页面底部随时查看。")
              : t("该提示仅在首次访问时出现，之后可在页面底部随时查看。")}
          </span>
        </div>
      </div>
    </div>
  );
}
