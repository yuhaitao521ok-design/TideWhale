"use client";

import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

/** 功能页外壳：共用头部 / 页脚 / 容器宽度 */
export default function PageShell({
  title,
  description,
  children,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="tech-page min-h-screen bg-background">
      <SiteHeader />
      <main className="mx-auto max-w-[1440px] px-4 pb-24 pt-6 sm:pt-8 lg:px-6 lg:pb-6 xl:max-w-[1640px] 2xl:max-w-[2200px]">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[24px] font-bold leading-tight tracking-tight text-foreground">
              {title}
            </h1>
            {description && (
              <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">{description}</p>
            )}
          </div>
          {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
