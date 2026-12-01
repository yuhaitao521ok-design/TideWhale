"use client";


import { useI18n } from "@/lib/i18n";
import {
  CORRELATION_NOTES,
  FACTOR_DOCS,
  FACTOR_GROUPS,
  READING_STEPS,
  localize,
  type FactorGroup,
} from "@/lib/research-factors";

const GROUP_ORDER: FactorGroup[] = ["momentum", "risk", "relative", "correlation", "trend"];

interface FactorGuideProps {
  /** 从表头 i 点进来的因子 id，会高亮对应卡片 */
  highlight: string | null;
  open: boolean;
  onToggle: () => void;
}

/** 因子说明：每个因子是什么、怎么读，以及整张表的阅读顺序 */
export default function FactorGuide({ highlight, open, onToggle }: FactorGuideProps) {
  const { t, locale } = useI18n();

  return (
    <section id="factor-guide" className="overflow-hidden rounded-xl border border-border bg-card">
      {/* 整块头部就是展开/收起按钮：不再依赖右侧那个小按钮，
          点击标题、副标题、空白处都会展开（键盘 Enter / 空格同样可用） */}
      <h2 className="border-b border-border">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls="factor-guide-body"
          className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <span className="min-w-0">
            <span className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-[13px] font-medium text-foreground">{t("因子说明")}</span>
              {!open && (
                <span className="text-[10px] font-normal text-muted-foreground">
                  {t("（点击展开说明）")}
                </span>
              )}
            </span>
            <span className="mt-0.5 block truncate text-[10.5px] font-normal text-muted-foreground">
              {t("每个因子在算什么、怎么读、参考区间，以及整张表的阅读顺序")}
            </span>
          </span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className={`shrink-0 text-muted-foreground transition-transform duration-200 ${
              open ? "rotate-180" : ""
            }`}
          >
            <path
              d="m6 9.5 6 6 6-6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </h2>

      {open && (
        <div id="factor-guide-body" className="space-y-4 p-4">
          <div className="rounded-lg border border-border bg-muted/40 p-3">
            <p className="mb-2 text-[11.5px] font-medium text-foreground">{t("怎么看这张表")}</p>
            <ol className="space-y-1.5">
              {READING_STEPS.map((step, index) => (
                <li key={index} className="flex gap-2 text-[11.5px] leading-relaxed text-foreground/80">
                  <span className="num mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-accent/15 text-[9.5px] text-accent">
                    {index + 1}
                  </span>
                  <span>{localize(step, locale)}</span>
                </li>
              ))}
            </ol>
          </div>

          {GROUP_ORDER.map((group) => {
            const docs = FACTOR_DOCS.filter((doc) => doc.group === group);
            if (docs.length === 0) return null;
            return (
              <div key={group}>
                <p className="mb-2 flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
                  <span className="h-2.5 w-0.5 rounded-full bg-accent/70" />
                  {localize(FACTOR_GROUPS[group], locale)}
                </p>
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {docs.map((doc) => (
                    <article
                      key={doc.id}
                      id={`factor-${doc.id}`}
                      className={`rounded-lg border p-2.5 transition-colors ${
                        highlight === doc.id
                          ? "border-accent bg-accent/5"
                          : "border-border/70 bg-card"
                      }`}
                    >
                      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
                        <h3 className="text-[11.5px] font-semibold text-foreground">
                          {localize(doc.label, locale)}
                        </h3>
                        {doc.formula && (
                          <code className="num text-[9.5px] text-muted-foreground/80">
                            {localize(doc.formula, locale)}
                          </code>
                        )}
                      </div>
                      <p className="text-[11px] leading-relaxed text-foreground/80">
                        <span className="mr-1 text-muted-foreground">{t("是什么")}</span>
                        {localize(doc.what, locale)}
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-foreground/70">
                        <span className="mr-1 text-muted-foreground">{t("怎么读")}</span>
                        {localize(doc.how, locale)}
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            );
          })}

          <div className="rounded-lg border border-border/70 bg-muted/30 p-3">
            <p className="mb-1.5 text-[11.5px] font-medium text-foreground">
              {t("相关性矩阵怎么读")}
            </p>
            <ul className="space-y-1">
              {CORRELATION_NOTES.map((note, index) => (
                <li
                  key={index}
                  className="flex gap-2 text-[11px] leading-relaxed text-foreground/75"
                >
                  <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-accent" />
                  <span>{localize(note, locale)}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="text-[10.5px] text-muted-foreground">
            {t(
              "计算口径：日线收盘价、区间内全部交易日；夏普 / 索提诺 / 下行波动按 252 交易日年化，无风险利率与目标收益取 0；Alpha / Beta 以 SPY 为基准。",
            )}
          </p>
        </div>
      )}
    </section>
  );
}
