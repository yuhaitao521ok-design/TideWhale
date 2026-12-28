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
    desc: "24 个内置策略自由组合，含组合相关性与贡献拆解",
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
      <aside className="relative hidden overflow-hidden bg-[#10303f] text-white lg:flex lg:flex-col lg:justify-between lg:px-10 lg:py-9 xl:px-14">
        <div className="relative">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center">
              <BrandMark size={36} accent="#8cc4e3" />
            </span>
            <div className="leading-tight">
              <p className="text-[15px] font-medium tracking-tight">TideWhale</p>
              <p className="text-[12px] text-[#a9c3cf]">{t("潮鲸 · 美股研究台")}</p>
            </div>
          </div>

          <h1 className="mt-12 text-[36px] font-bold leading-[1.25] tracking-tight xl:text-[42px]">
            {t("把美股的潮起潮落，")}
            <br />
            {t("读成可执行的信号")}
          </h1>
          <p className="mt-3.5 max-w-[34ch] text-[13.5px] leading-6 text-[#c3d5dd]">
            {t("行情、研究、回测三件事放在一个入口里：登录之后，自选股与策略参数跟着账号走。")}
          </p>

          <ul className="mt-9 space-y-4">
            {FEATURES.map((item) => (
              <li key={item.key} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center text-[#a9cfe0]">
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
                  <span className="mt-0.5 block text-[12.5px] leading-5 text-[#a9c3cf]">
                    {t(item.desc)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mt-10">
          <p className="text-[11.5px] leading-5 text-[#94b1bf]">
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
                    d="M0 44C75 44 75 26 150 26S225 44 300 44S375 26 450 26S525 44 600 44S675 26 750 26S825 44 900 44S975 26 1050 26S1125 44 1200 44"
                    stroke="rgba(140,196,227,0.7)"
                    strokeWidth="1.4"
                  />
                  <path
                    d="M0 56C100 56 100 46 200 46S300 56 400 56S500 46 600 46S700 56 800 56S900 46 1000 46S1100 56 1200 56"
                    stroke="rgba(140,196,227,0.35)"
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
            <span className="flex h-8 w-8 items-center justify-center text-foreground">
              <BrandMark size={28} />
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
