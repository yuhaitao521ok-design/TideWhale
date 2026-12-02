import type { ReactNode } from "react";

export const authInputClass =
  "h-10 w-full rounded-lg border border-border bg-background px-3 text-[14px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-accent";

export const authButtonClass =
  "flex h-10 w-full items-center justify-center rounded-lg bg-accent px-4 text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

export default function AuthCard({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[420px]">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        {children}
      </div>
    </div>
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
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-[13px] leading-5 ${className}`}>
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
      <span
        aria-hidden="true"
        className="flex h-4 w-4 items-center justify-center rounded-full border border-border text-[11.5px] font-bold text-[#4285f4]"
      >
        G
      </span>
      {label}
    </a>
  );
}

export function AuthDivider() {
  return <div aria-hidden="true" className="my-4 h-px bg-border" />;
}
