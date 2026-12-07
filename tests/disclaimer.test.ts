import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  DISCLAIMER_EN,
  DISCLAIMER_LOGIN_KEY,
  DISCLAIMER_STORAGE_KEY,
  DISCLAIMER_VERSION,
  DISCLAIMER_ZH_HANS,
  DISCLAIMER_ZH_HANT,
  decideDisclaimer,
  disclaimerAckValue,
  disclaimerZh,
  readDisclaimerAck,
  shouldShowDisclaimer,
} from "@/lib/disclaimer";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("免责声明：首次访问弹窗只在没确认过 / 版本落后时出现", () => {
  assert.equal(shouldShowDisclaimer(null), true);
  assert.equal(shouldShowDisclaimer(undefined), true);
  assert.equal(shouldShowDisclaimer(""), true);
  assert.equal(shouldShowDisclaimer("0"), true);
  // 脏数据（旧格式 / 手改）不能当成已读
  assert.equal(shouldShowDisclaimer("yes"), true);
  assert.equal(shouldShowDisclaimer("-1"), true);

  assert.equal(shouldShowDisclaimer(disclaimerAckValue()), false);
  assert.equal(shouldShowDisclaimer(String(DISCLAIMER_VERSION)), false);
  // 版本更高的记录（例如降级回旧构建）也算已读
  assert.equal(shouldShowDisclaimer(String(DISCLAIMER_VERSION + 1)), false);

  assert.ok(DISCLAIMER_STORAGE_KEY.startsWith("data-insider:"));
});

test("免责声明：已读版本解析成整数，非法值一律当 0", () => {
  assert.equal(readDisclaimerAck("1"), 1);
  assert.equal(readDisclaimerAck(" 3 "), 3);
  assert.equal(readDisclaimerAck(null), 0);
  assert.equal(readDisclaimerAck(""), 0);
  assert.equal(readDisclaimerAck("abc"), 0);
  assert.equal(readDisclaimerAck("0"), 0);
});

test("免责声明：已登录时每次登录都提示一次", () => {
  // 刚登录 / 换了账号：会话里没有标记或不匹配 → 弹
  assert.deepEqual(decideDisclaimer({ userId: "u1", ackRaw: null, loginMarker: null }), {
    show: true,
    reason: "login",
    clearLoginMarker: false,
  });
  // 哪怕本地已经点过「知晓」（首次访问那条），登录后仍要再弹一次
  assert.equal(decideDisclaimer({ userId: "u1", ackRaw: "1", loginMarker: null }).reason, "login");
  // 这次登录已经确认过 → 不再打扰
  assert.deepEqual(decideDisclaimer({ userId: "u1", ackRaw: "1", loginMarker: "u1" }), {
    show: false,
    reason: "none",
    clearLoginMarker: false,
  });
  // 换账号：标记还是上一个用户的 id → 弹
  assert.equal(decideDisclaimer({ userId: "u2", loginMarker: "u1" }).show, true);
});

test("免责声明：登出后清掉登录标记，未登录仍按「首次访问一次」", () => {
  // 没有用户但会话里留着标记 → 说明刚登出，要清标记 + 回到首次访问逻辑
  assert.deepEqual(decideDisclaimer({ userId: null, ackRaw: null, loginMarker: "u1" }), {
    show: true,
    reason: "first",
    clearLoginMarker: true,
  });
  assert.deepEqual(decideDisclaimer({ userId: null, ackRaw: "1", loginMarker: "u1" }), {
    show: false,
    reason: "none",
    clearLoginMarker: true,
  });
  // 空白 id 不算登录态
  assert.equal(decideDisclaimer({ userId: "   ", ackRaw: "1" }).reason, "none");
  assert.ok(DISCLAIMER_LOGIN_KEY.startsWith("data-insider:"));
  assert.notEqual(DISCLAIMER_LOGIN_KEY, DISCLAIMER_STORAGE_KEY);
});

test("免责声明：中文按语言给简体 / 繁体，英文始终是同一句", () => {
  assert.equal(disclaimerZh("zh-Hans"), DISCLAIMER_ZH_HANS);
  assert.equal(disclaimerZh("zh-Hant"), DISCLAIMER_ZH_HANT);
  assert.equal(disclaimerZh("en"), DISCLAIMER_ZH_HANS);
  assert.equal(disclaimerZh(null), DISCLAIMER_ZH_HANS);

  // 核心承诺必须写清楚：个人项目 + 仅供参考 + 不构成投资建议
  for (const text of [DISCLAIMER_ZH_HANS, DISCLAIMER_ZH_HANT]) {
    assert.match(text, /仅供参考|僅供參考/);
    assert.match(text, /不构成任何财务、投资或交易建议|不構成任何財務、投資或交易建議/);
    assert.match(text, /个人技术实验与学习展示|個人技術實驗與學習展示/);
  }
  assert.match(DISCLAIMER_EN, /personal technical experiment and learning showcase/);
  assert.match(DISCLAIMER_EN, /do not constitute any financial, investment, or trading advice/);
});

test("免责声明：页脚与弹窗都是中英双语（中文一段 + 英文一段同时出现）", () => {
  const notice = read(join("components", "DisclaimerNotice.tsx"));
  assert.ok(notice.includes("disclaimerZh(locale)"), "页脚必须渲染中文声明");
  assert.ok(notice.includes("DISCLAIMER_EN"), "页脚必须同时渲染英文声明");

  const gate = read(join("components", "DisclaimerGate.tsx"));
  assert.ok(gate.includes("disclaimerZh(locale)"), "弹窗必须渲染中文声明");
  assert.ok(gate.includes("DISCLAIMER_EN"), "弹窗必须同时渲染英文声明");
  assert.ok(gate.includes("localStorage.setItem"), "确认按钮要把已读版本写进本地");
  assert.ok(gate.includes("shouldShowDisclaimer") || gate.includes("decideDisclaimer"), "弹窗要判断是否需要提示");
  // 每次登录都提示：要读登录态 + 用本地标记记住「这个账号这次登录已确认」
  assert.ok(gate.includes("useSessionIdentity"), "弹窗要读登录态，否则认不出「刚登录」");
  assert.ok(gate.includes("DISCLAIMER_LOGIN_KEY"), "弹窗要用账号标记区分「这次登录是否已确认」");
  assert.ok(gate.includes("removeItem(DISCLAIMER_LOGIN_KEY)"), "登出后要清掉账号标记，下次登录才会再弹");
  assert.ok(gate.includes("clearLoginMarker"), "decision 里的清理标记要落地");
});

test("免责声明：每个页面的外壳都挂了页脚声明，根布局挂了首次访问弹窗", () => {
  // 站点页脚（首页 + PageShell 覆盖 research / backtest / news / earnings 等）
  assert.ok(read(join("components", "SiteFooter.tsx")).includes("<DisclaimerNotice"));
  // 登录 / 注册 / 找回密码
  assert.ok(read(join("components", "auth", "AuthShell.tsx")).includes("<DisclaimerNotice"));
  // 后台
  assert.ok(read(join("components", "admin", "AdminDashboard.tsx")).includes("<DisclaimerNotice"));
  // 公开分享页（有内容 / 不可用两态）
  assert.ok(read(join("components", "share", "SharedView.tsx")).includes("<DisclaimerNotice"));
  assert.ok(read(join("components", "share", "ShareUnavailable.tsx")).includes("<DisclaimerNotice"));
  // 团队邀请（有内容 / 不可用两态）
  const invite = read(join("components", "team", "InviteAccept.tsx"));
  assert.equal(invite.match(/<DisclaimerNotice/g)?.length, 2, "邀请页两种状态都要有声明");
  // 退订页
  assert.ok(read(join("app", "unsubscribe", "page.tsx")).includes("<DisclaimerNotice"));
  // 根布局：弹窗一次，全站生效（含登录页）
  assert.ok(read(join("app", "layout.tsx")).includes("<DisclaimerGate"));
});
