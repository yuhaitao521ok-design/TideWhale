"use client";

import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";

/**
 * 认证表单的共用零件。
 *
 * 视觉口径：卡片圆角 16px、输入框 40px 高，聚焦时一圈 4px 的 accent 光晕
 * （比单纯换边框色更容易看出焦点在哪）；错误 / 成功提示只用两套既有软色底。
 */

export const authInputClass =
  "h-10 w-full rounded-lg border border-border bg-background px-3 text-[14px] text-foreground outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/60 focus:border-accent focus:ring-4 focus:ring-accent/10 disabled:opacity-60";

export const authButtonClass =
  "flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-[14px] font-medium text-accent-foreground shadow-[0_1px_2px_rgba(9,9,11,0.12)] transition-[opacity,transform] hover:opacity-90 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50";

/** 卡片：轻投影 + 细边框，亮暗两套主题下都能「浮」起来 */
export default function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-6 shadow-[0_1px_2px_rgba(9,9,11,0.04),0_24px_48px_-28px_rgba(9,9,11,0.35)] sm:p-7">
      {children}
    </div>
  );
}

/** 卡片标题：主标题 + 一句说明 */
export function AuthHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-5">
      <h2 className="text-[21px] font-medium leading-tight tracking-tight text-foreground">
        {title}
      </h2>
      {subtitle ? (
        <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">{subtitle}</p>
      ) : null}
    </div>
  );
}

/** 带标签的输入行（hint 走右侧，用来放「忘记密码？」这类次要动作） */
export function AuthField({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: ReactNode;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={htmlFor} className="text-[13px] font-medium text-foreground">
          {label}
        </label>
        {hint}
      </div>
      {children}
    </div>
  );
}

/** 邮箱 / 文本输入 */
export function AuthInput({
  label,
  hint,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  const generated = useId();
  const inputId = props.id ?? generated;
  return (
    <AuthField label={label} hint={hint} htmlFor={inputId}>
      <input {...props} id={inputId} className={authInputClass} />
    </AuthField>
  );
}

/** 密码输入：右侧「显示 / 隐藏」按钮，避免手机上输错看不到 */
export function AuthPassword({
  label,
  hint,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: string; hint?: ReactNode }) {
  const { t } = useI18n();
  const generated = useId();
  const inputId = props.id ?? generated;
  const [visible, setVisible] = useState(false);

  return (
    <AuthField label={label} hint={hint} htmlFor={inputId}>
      <div className="relative">
        <input
          {...props}
          id={inputId}
          type={visible ? "text" : "password"}
          className={`${authInputClass} pr-10`}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? t("隐藏密码") : t("显示密码")}
          aria-pressed={visible}
          title={visible ? t("隐藏密码") : t("显示密码")}
          className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
        >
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
            {visible ? (
              <>
                <path d="M3 3l18 18" />
                <path d="M10.6 6.3A9.7 9.7 0 0 1 12 6c5 0 9 4.5 9 6 0 .8-1 2.4-2.7 3.8" />
                <path d="M6.3 8.1C4.4 9.5 3 11.3 3 12c0 1.5 4 6 9 6 1.3 0 2.5-.3 3.6-.8" />
              </>
            ) : (
              <>
                <path d="M3 12c0-1.5 4-6 9-6s9 4.5 9 6-4 6-9 6-9-4.5-9-6Z" />
                <circle cx="12" cy="12" r="2.5" />
              </>
            )}
          </svg>
        </button>
      </div>
    </AuthField>
  );
}

export function AuthMessage({
  tone,
  children,
}: {
  tone: "error" | "success";
  children: ReactNode;
}) {
  const className =
    tone === "error"
      ? "border-negative/30 bg-negative-soft text-negative-text"
      : "border-positive/30 bg-positive-soft text-positive-text";
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-lg border px-3 py-2 text-[13px] leading-5 ${className}`}
    >
      {children}
    </p>
  );
}

export function GoogleButton({ label }: { label: string }) {
  return (
    <a
      href="/api/auth/google"
      className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 text-[14px] font-medium text-foreground transition-colors hover:bg-hover"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M21.6 12.2c0-.7-.1-1.3-.2-1.9H12v3.6h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.2Z"
        />
        <path
          fill="#34A853"
          d="M12 22c2.7 0 4.9-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1a5.9 5.9 0 0 1-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z"
        />
        <path fill="#FBBC05" d="M6.4 14a6 6 0 0 1 0-3.8V7.6H3.1a10 10 0 0 0 0 8.9L6.4 14Z" />
        <path
          fill="#EA4335"
          d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8A10 10 0 0 0 3.1 7.6l3.3 2.6A5.9 5.9 0 0 1 12 5.9Z"
        />
      </svg>
      {label}
    </a>
  );
}

/** 分隔线（带「或」字，比纯一条横线更清楚这里有两条登录路径） */
export function AuthDivider({ label = "或" }: { label?: string }) {
  return (
    <div aria-hidden="true" className="my-4 flex items-center gap-3">
      <span className="h-px flex-1 bg-border" />
      <span className="text-[11.5px] text-muted-foreground">{label}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
