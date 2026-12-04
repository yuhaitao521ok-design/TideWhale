"use client";

import Link from "next/link";

import PageShell from "@/components/PageShell";
import { useI18n } from "@/lib/i18n";
import { roleLabelKey, type EffectiveRole } from "@/lib/platform-roles";

/**
 * 非会员看到的升级引导页（也用于「服务端没拿到会话」的情况）。
 *
 * 设计意图：不打白屏、不假装成错误，而是明确告诉用户「这是会员功能 + 能得到什么 + 怎么开通」。
 * 金色是这里唯一的强调色（站点其余地方用 accent 靛蓝），让「VIP」一眼可辨。
 */

const BENEFITS = [
  {
    key: "daily",
    title: "每日因子榜单",
    desc: "24 只高流动性标的的动量、波动、回撤、区间位置一次性摊开",
  },
  {
    key: "reason",
    title: "模型给出的理由",
    desc: "每只票都有评分、持有周期、催化剂与风险，不是只有一句「看多」",
  },
  {
    key: "audit",
    title: "原始数据可核对",
    desc: "喂给模型的因子表原样展示，结论对不对，你自己能复核",
  },
] as const;

export default function AiPicksLocked({
  reason,
  role = "user",
  email,
}: {
  reason: "login" | "vip";
  role?: EffectiveRole;
  email?: string;
}) {
  const { t } = useI18n();
  const isLogin = reason === "login";

  return (
    <PageShell
      title={t("AI 选股")}
      description={t("会员专享 · 把候选池的因子表交给模型做横向比较")}
    >
      <div className="mx-auto max-w-[760px]">
        <section className="relative overflow-hidden rounded-2xl border border-border bg-card p-6 sm:p-8">
          {/* 金色光斑 + 网格：只做质感，不抢内容 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[radial-gradient(circle_at_center,rgba(245,158,11,0.22),transparent_70%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,var(--overlay)_1px,transparent_1px),linear-gradient(to_bottom,var(--overlay)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(120%_80%_at_15%_0%,black,transparent_72%)]"
          />

          <div className="relative flex flex-col items-center text-center">
            <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/40 bg-[linear-gradient(160deg,rgba(251,191,36,0.22),rgba(245,158,11,0.06))] text-amber-500 shadow-[0_10px_30px_-12px_rgba(245,158,11,0.65)]">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect
                  x="4.5"
                  y="10"
                  width="15"
                  height="10"
                  rx="2.4"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
                <path
                  d="M8.2 10V7.6a3.8 3.8 0 0 1 7.6 0V10"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                />
                <circle cx="12" cy="15" r="1.5" fill="currentColor" />
              </svg>
              <span className="absolute -inset-1.5 -z-10 rounded-[20px] bg-amber-400/10 blur-md" />
            </span>

            <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-amber-300/50 bg-amber-400/10 px-2.5 py-1 text-[11.5px] font-medium text-amber-600 dark:text-amber-300">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2.6l2.6 5.7 6.2.7-4.6 4.2 1.3 6.1-5.5-3.1-5.5 3.1 1.3-6.1L3.2 9l6.2-.7L12 2.6Z" />
              </svg>
              {t("VIP 1 专属")}
            </span>

            <h2 className="mt-4 text-[20px] font-medium leading-tight tracking-tight text-foreground sm:text-[22px]">
              {isLogin ? t("登录后即可查看你的会员等级") : t("开通 VIP 1，解锁 AI 选股")}
            </h2>
            <p className="mt-2 max-w-[52ch] text-[13px] leading-6 text-muted-foreground">
              {isLogin
                ? t("AI 选股是会员功能：先登录，再确认你的账号是否有 VIP 权限。")
                : t(
                    "我们把你关注的高流动性标的压成一张因子表，交给模型横向比较，再给出评分、理由与回避清单 —— 结论可以逐条核对。",
                  )}
            </p>

            <div className="mt-6 grid w-full gap-2.5 sm:grid-cols-3">
              {BENEFITS.map((item) => (
                <div
                  key={item.key}
                  className="rounded-xl border border-border bg-background/60 p-3 text-left"
                >
                  <p className="text-[13px] font-medium text-foreground">{t(item.title)}</p>
                  <p className="mt-1 text-[12px] leading-5 text-muted-foreground">{t(item.desc)}</p>
                </div>
              ))}
            </div>

            {!isLogin && (
              <div className="mt-6 flex w-full flex-col items-center gap-2 rounded-xl border border-border bg-muted/40 px-4 py-3 text-center sm:flex-row sm:justify-between sm:text-left">
                <span className="flex flex-wrap items-center justify-center gap-2 text-[12.5px] text-muted-foreground">
                  {t("当前身份")}
                  <b className="rounded-md bg-card px-1.5 py-0.5 text-[12px] font-medium text-foreground ring-1 ring-inset ring-border">
                    {t(roleLabelKey(role))}
                  </b>
                  {email ? <span className="truncate text-[12px]">{email}</span> : null}
                </span>
                <span className="text-[12px] text-muted-foreground">
                  {t("升级请联系管理员开通（后台「用户与角色」授予 VIP 1）")}
                </span>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              {isLogin ? (
                <Link
                  href="/login?next=%2Fai-picks"
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-4 text-[13.5px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
                >
                  {t("去登录")}
                </Link>
              ) : (
                <a
                  href="mailto:yuhaitao521ok@gmail.com?subject=%E7%94%B3%E8%AF%B7%20TideWhale%20VIP%201"
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[linear-gradient(140deg,#fbbf24,#f59e0b)] px-4 text-[13.5px] font-medium text-[#3b2600] shadow-[0_8px_20px_-10px_rgba(245,158,11,0.8)] transition-opacity hover:opacity-90"
                >
                  {t("申请开通 VIP 1")}
                </a>
              )}
              <Link
                href="/"
                className="inline-flex h-9 items-center justify-center rounded-lg border border-border px-4 text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
              >
                {t("返回行情")}
              </Link>
            </div>

            <p className="mt-5 text-[11.5px] leading-5 text-muted-foreground">
              {t("AI 结论由模型生成，只作研究参考，不构成投资建议。")}
            </p>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
