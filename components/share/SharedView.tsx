"use client";

import Link from "next/link";

import { useI18n } from "@/lib/i18n";
import type { ShareSnapshot } from "@/lib/share";

function SymbolChips({ symbols }: { symbols: string[] }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {symbols.map((symbol) => (
        <Link
          key={symbol}
          href={`/?symbol=${encodeURIComponent(symbol)}`}
          className="num rounded-md border border-border bg-muted/50 px-2 py-1 text-[11.5px] text-foreground/85 transition-colors hover:border-accent/40 hover:text-accent"
        >
          {symbol}
        </Link>
      ))}
    </div>
  );
}

/** Read-only rendering of a frozen share snapshot. */
export default function SharedView({ snapshot }: { snapshot: ShareSnapshot }) {
  const { t } = useI18n();

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:py-14">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
        <p className="text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">
          {t("只读分享")}
        </p>
        <h1 className="mt-1 text-[22px] font-semibold leading-tight text-foreground">
          {snapshot.title}
        </h1>
        <p className="num mt-1 text-[11.5px] text-muted-foreground">
          {t("共")} {snapshot.symbols.length} {t("只")} · {snapshot.createdAt.slice(0, 10)}
        </p>

        <div className="mt-4">
          {snapshot.groups.length > 0 ? (
            <div className="space-y-3">
              {snapshot.groups.map((group) => (
                <div key={group.name}>
                  <p className="text-[11px] font-medium text-muted-foreground">{group.name}</p>
                  <SymbolChips symbols={group.symbols} />
                </div>
              ))}
            </div>
          ) : (
            <SymbolChips symbols={snapshot.symbols} />
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Link
            href="/"
            className="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90"
          >
            {t("打开 TideWhale")}
          </Link>
          <span className="text-[10.5px] text-muted-foreground">
            {t("快照内容不会随原列表变化")}
          </span>
        </div>
      </div>
    </div>
  );
}
