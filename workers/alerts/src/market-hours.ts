/**
 * 交易时段门控：价格提醒只在美股有成交的时段评估。
 *
 * Cron 无论几点都会触发，但收盘后价格不再变化：继续拉上游报价既没有信息增益，
 * 又会把 Yahoo / Nasdaq 这两个非官方接口打到限流（线上实测 24h 内 35.6% 的
 * `partial` 就是这么来的）。门控把上游请求集中在开市时段，延迟不变。
 *
 * 纯函数 + `Intl.DateTimeFormat` 处理夏令时（美东），可直接单测。
 * 节假日不单独判断：节假日会照常评估，只是价格不动，不会误触发。
 */

/** 常规时段 09:30–16:00 ET */
export const MARKET_OPEN_MINUTES = 9 * 60 + 30;
export const MARKET_CLOSE_MINUTES = 16 * 60;

/** 扩展时段 04:00–20:00 ET（盘前 + 盘中 + 盘后） */
export const EXTENDED_OPEN_MINUTES = 4 * 60;
export const EXTENDED_CLOSE_MINUTES = 20 * 60;

/** `off` = 每分钟都评估（旧行为）；`regular` = 只盘中；`extended` = 盘前盘后也评估 */
export type MarketMode = "off" | "regular" | "extended";

export const DEFAULT_MARKET_MODE: MarketMode = "regular";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const EASTERN_CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export interface EasternClock {
  /** 0 = 周日 … 6 = 周六 */
  weekday: number;
  /** 当天已过的分钟数（美东时间 0–1439） */
  minutes: number;
}

export function easternClock(now: Date): EasternClock {
  const parts = EASTERN_CLOCK.formatToParts(now);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";

  const index = WEEKDAYS.indexOf(read("weekday").slice(0, 3));
  const weekday = index >= 0 ? index : now.getUTCDay();
  const hour = Number(read("hour")) % 24;
  const minute = Number(read("minute"));

  return {
    weekday,
    minutes: (Number.isFinite(hour) ? hour : 0) * 60 + (Number.isFinite(minute) ? minute : 0),
  };
}

/** 任意输入 → 合法模式，非法值回落 `regular`。 */
export function normalizeMarketMode(value: unknown): MarketMode {
  if (value === "off" || value === "extended" || value === "regular") return value;
  return DEFAULT_MARKET_MODE;
}

/** 模式对应的评估窗口；`off` 返回 null（不限时段）。 */
export function marketWindow(mode: MarketMode): { open: number; close: number } | null {
  if (mode === "off") return null;
  if (mode === "extended") {
    return { open: EXTENDED_OPEN_MINUTES, close: EXTENDED_CLOSE_MINUTES };
  }
  return { open: MARKET_OPEN_MINUTES, close: MARKET_CLOSE_MINUTES };
}

/** 当前时刻是否应该真的拉报价 / 评估提醒。 */
export function shouldEvaluate(now: Date, mode: MarketMode = DEFAULT_MARKET_MODE): boolean {
  const window = marketWindow(mode);
  if (!window) return true;

  const { weekday, minutes } = easternClock(now);
  if (weekday === 0 || weekday === 6) return false;
  return minutes >= window.open && minutes < window.close;
}

/** 门控原因，写进 `job_runs.detail`，方便事后解释「为什么这轮没评估」。 */
export function skipReason(mode: MarketMode): string {
  return `market_${mode}_closed`;
}
