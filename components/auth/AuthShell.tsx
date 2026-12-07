"use client";

import Link from "next/link";

import BrandMark from "@/components/BrandMark";
import DisclaimerNotice from "@/components/DisclaimerNotice";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import { useI18n } from "@/lib/i18n";

/**
 * 登录 / 注册 / 找回密码共用的外壳。
 *
 * 布局：左侧品牌海报（lg 以上显示）+ 右侧表单列。
 * 海报是「深色印刷品」，不跟随明暗主题变色 —— 这样亮色下有一位沉稳的压舱石，
 * 暗色下也不会糊成一片；右侧表单继续用站点 CSS 变量，主题切换照常生效。
 */

const FEATURES = [
  {
    key: "quotes",
    title: "多周期行情",
    desc: "实时报价、分时到月线、技术摘要，一屏看完",
    icon: (
      <>
        <path d="M3 16.5 7.5 11l3.5 3 5-6.5 4 4.5" />
        <path d="M3 20.5h18" />
      </>
    ),
  },
  {
    key: "research",
    title: "量化研究",
    desc: "因子表、相关性矩阵、收益风险象限，全部本地计算",
    icon: (
      <>
        <path d="M4 19V5" />
        <path d="M4 19h16" />
        <path d="M8 15.5v-3M12 15.5V8M16 15.5v-5" />
      </>
    ),
  },
  {
    key: "backtest",
    title: "策略回测",
    desc: "21 个内置策略自由组合，含组合相关性与贡献拆解",
    icon: (
      <>
        <path d="M9 3h6M10.5 3v6.2L6 18.4A2 2 0 0 0 7.8 21h8.4a2 2 0 0 0 1.8-2.6L13.5 9.2V3" />
        <path d="M8 15.5h8" />
      </>
    ),
  },
] as const;

export default function AuthShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();

  return (
    <div className="tech-page min-h-screen bg-background lg:grid lg:grid-cols-[1.02fr_minmax(0,0.98fr)]">
      {/* ---------------------------- 左：品牌海报 ---------------------------- */}
      <aside className="relative hidden overflow-hidden bg-[#070a14] text-white lg:flex lg:flex-col lg:justify-between lg:px-10 lg:py-9 xl:px-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_120%_at_8%_-10%,#312e81_0%,#111634_42%,#070a14_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 top-1/4 h-[420px] w-[420px] rounded-full bg-[radial-gradient(circle_at_center,rgba(129,140,248,0.32),transparent_68%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-16 h-[360px] w-[360px] rounded-full bg-[radial-gradient(circle_at_center,rgba(52,223,170,0.22),transparent_66%)]"
        />
        {/* 细网格：像行情软件的坐标纸，压到几乎看不见，只提供质感 */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.05)_1px,transparent_1px)] bg-[size:52px_52px] [mask-image:radial-gradient(120%_90%_at_20%_0%,black,transparent_78%)]"
        />

        <div className="relative">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]">
              <BrandMark size={24} eye="#0b1020" />
            </span>
            <div className="leading-tight">
              <p className="text-[15px] font-medium tracking-tight">TideWhale</p>
              <p className="text-[11.5px] text-indigo-200/70">{t("潮鲸 · 美股研究台")}</p>
            </div>
          </div>

          <h1 className="mt-12 max-w-[15ch] text-[30px] font-semibold leading-[1.25] tracking-tight xl:text-[34px]">
            {t("把美股的潮起潮落，")}
            <br />
            <span className="bg-[linear-gradient(92deg,#c7d2fe_0%,#a5b4fc_38%,#5eead4_100%)] bg-clip-text text-transparent">
              {t("读成可执行的信号")}
            </span>
          </h1>
          <p className="mt-3.5 max-w-[34ch] text-[13.5px] leading-6 text-indigo-100/65">
            {t("行情、研究、回测三件事放在一个入口里：登录之后，自选股与策略参数跟着账号走。")}
          </p>

          <ul className="mt-9 space-y-4">
            {FEATURES.map((item) => (
              <li key={item.key} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.05] text-indigo-200">
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    {item.icon}
                  </svg>
                </span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-white/90">
                    {t(item.title)}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] leading-5 text-indigo-100/60">
                    {t(item.desc)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mt-10">
          <p className="text-[11.5px] leading-5 text-indigo-200/45">
            {t("所有指标都在浏览器本地计算，行情来自公开数据源，可能存在延迟。")}
          </p>
          {/* 潮汐曲线：两层波峰错开，缓慢横移（reduced-motion 下静止） */}
          <div aria-hidden="true" className="pointer-events-none mt-3 h-16 overflow-hidden opacity-70">
            <div className="auth-tide-track flex h-full w-[200%]">
              {[0, 1].map((copy) => (
                <svg
                  key={copy}
                  viewBox="0 0 1200 64"
                  preserveAspectRatio="none"
                  className="h-full w-1/2"
                  fill="none"
                >
                  <path
                    d="M0 44c60 0 90-18 150-18s90 18 150 18 90-18 150-18 90 18 150 18 90-18 150-18 90 18 150 18 60-8 100-12"
                    stroke="rgba(165,180,252,0.55)"
                    strokeWidth="1.4"
                  />
                  <path
                    d="M0 56c70 0 100-10 170-10s100 10 170 10 100-10 170-10 100 10 170 10 100-10 170-10 90 6 140 6"
                    stroke="rgba(94,234,212,0.32)"
                    strokeWidth="1.2"
                  />
                </svg>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* ---------------------------- 右：表单列 ------------------------------ */}
      <main className="relative flex min-h-screen flex-col">
        <div className="flex items-center justify-between gap-2 px-5 py-4 sm:px-8">
          <Link
            href="/login"
            aria-label="TideWhale"
            className="flex items-center gap-2 lg:pointer-events-none lg:invisible"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card text-foreground">
              <BrandMark />
            </span>
            <span className="text-[15px] font-medium tracking-tight">TideWhale</span>
          </Link>
          <div className="flex items-center gap-1">
            <LocaleSwitcher />
            <ThemeToggle />
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center px-5 pb-10 pt-2 sm:px-8">
          <div className="w-full max-w-[420px]">{children}</div>
        </div>

        {/* 登录 / 注册页也要有强免责声明（中英双语） */}
        <div className="px-5 sm:px-8">
          <DisclaimerNotice variant="plain" />
        </div>

        <p className="px-6 pb-6 pt-3 text-center text-[11.5px] leading-5 text-muted-foreground">
          {t("登录即表示同意仅将本产品用于个人研究；数据来自公开来源，不构成投资建议。")}
        </p>
      </main>
    </div>
  );
}
