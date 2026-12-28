"use client";

import SegmentedControl from "@/components/SegmentedControl";
import { useI18n } from "@/lib/i18n";
import { NAV_MOBILE_ONLY_CLASS, useNavStyle, type NavStyle } from "@/lib/nav-style";

/**
 * 底部导航风格（头像菜单里的一行）：水晶滑块 / 胶囊徽标，选择持久化。
 *
 * 只在手机 / 平板出现（与 `MobileTabBar` 同一个断点 `NAV_MOBILE_ONLY_CLASS`）：
 * 桌面端没有底部标签栏，切了也看不到任何效果，所以直接用 CSS 隐藏。
 */
export default function NavStyleSwitcher() {
  const { t } = useI18n();
  const [style, setStyle] = useNavStyle();

  return (
    <div className={NAV_MOBILE_ONLY_CLASS}>
      <p className="mb-1.5 text-[12px] text-muted-foreground">{t("导航风格")}</p>
      <SegmentedControl<NavStyle>
        label={t("导航风格")}
        value={style}
        onChange={setStyle}
        options={[
          { value: "crystal", label: t("水晶滑块") },
          { value: "capsule", label: t("胶囊徽标") },
        ]}
      />
    </div>
  );
}
