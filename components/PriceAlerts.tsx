"use client";

import { useI18n } from "@/lib/i18n";

import { useEffect, useRef, useState } from "react";
import { describeAlert, type AlertDirection, type PriceAlert } from "@/lib/alerts";
import { formatPrice, formatTimeInZone } from "@/lib/format";
import {
  isQuietHoursAt,
  parseNotificationPreferences,
  type NotificationPreferences,
} from "@/lib/notification-preferences";

interface PriceAlertsProps {
  symbol: string;
  currency: string;
  currentPrice: number | null;
  /** 全部提醒（组件内只展示当前标的的） */
  alerts: PriceAlert[];
  notificationState: NotificationPermission | "unsupported";
  onCreate: (direction: AlertDirection, price: number) => void;
  onRemove: (id: string) => void;
  onReenable: (id: string) => void;
  onRequestPermission: () => void;
}

/** 价格提醒入口：图表工具栏的铃铛 + 弹层（新增 / 查看 / 删除 / 重新启用） */
export default function PriceAlerts({
  symbol,
  currency,
  currentPrice,
  alerts,
  notificationState,
  onCreate,
  onRemove,
  onReenable,
  onRequestPermission,
}: PriceAlertsProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<AlertDirection>("above");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  /* --------------------------- 通知设置（邮件 / 免打扰） --------------------------- */
  const [authEnabled, setAuthEnabled] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [prefsStatus, setPrefsStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const prefsLoadedRef = useRef(false);
  const prefsSkipRef = useRef(true);
  const prefsTimerRef = useRef<number | null>(null);

  const symbolAlerts = alerts.filter((alert) => alert.symbol === symbol);
  const activeCount = alerts.filter((alert) => !alert.triggeredAt).length;

  useEffect(() => {
    if (!open) return;

    function handleClick(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handleClick);
    window.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  // 打开弹层时用现价做默认值，减少手输
  useEffect(() => {
    if (!open || draft) return;
    if (currentPrice && Number.isFinite(currentPrice)) setDraft(currentPrice.toFixed(2));
  }, [open, currentPrice, draft]);

  // 第一次打开且已登录时加载通知偏好（每个页面只请求一次）
  useEffect(() => {
    if (!open || authChecked) return;
    let cancelled = false;

    void (async () => {
      try {
        const sessionRes = await fetch("/api/auth/session", { cache: "no-store" });
        const session = (await sessionRes.json().catch(() => ({}))) as {
          authEnabled?: boolean;
          user?: { id: string } | null;
        };
        if (cancelled) return;
        setAuthEnabled(Boolean(session.authEnabled));
        if (!session.authEnabled || !session.user) return;

        setSignedIn(true);
        const response = await fetch("/api/me/notification-preferences", { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as { preferences?: unknown };
        if (cancelled) return;
        if (!response.ok || !payload.preferences) return;

        prefsLoadedRef.current = true;
        prefsSkipRef.current = true;
        setPrefs(parseNotificationPreferences(payload.preferences));
      } catch {
        // 未登录 / 接口失败：保持隐藏，不影响本地提醒
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, authChecked]);

  // 偏好变更后 700ms 防抖保存（保存时带上浏览器时区）
  useEffect(() => {
    if (!prefs || !signedIn || !prefsLoadedRef.current) return;
    if (prefsSkipRef.current) {
      prefsSkipRef.current = false;
      return;
    }

    setPrefsStatus("saving");
    if (prefsTimerRef.current) window.clearTimeout(prefsTimerRef.current);
    prefsTimerRef.current = window.setTimeout(() => {
      prefsTimerRef.current = null;
      void (async () => {
        try {
          const timezone =
            Intl.DateTimeFormat().resolvedOptions().timeZone || prefs.timezone;
          const response = await fetch("/api/me/notification-preferences", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...prefs, timezone }),
          });
          const payload = (await response.json().catch(() => ({}))) as {
            preferences?: unknown;
          };
          if (!response.ok) {
            setPrefsStatus("error");
            return;
          }
          if (payload.preferences) {
            prefsSkipRef.current = true;
            setPrefs(parseNotificationPreferences(payload.preferences));
          }
          setPrefsStatus("saved");
        } catch {
          setPrefsStatus("error");
        }
      })();
    }, 700);

    return () => {
      if (prefsTimerRef.current) {
        window.clearTimeout(prefsTimerRef.current);
        prefsTimerRef.current = null;
      }
    };
  }, [prefs, signedIn]);

  function submit() {
    const price = Number.parseFloat(draft);
    if (!Number.isFinite(price) || price <= 0) {
      setError("请输入有效的目标价");
      return;
    }
    setError(null);
    onCreate(direction, price);
    setDraft("");
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex h-7 items-center gap-1 rounded-lg border bg-card px-2 text-[11px] transition-colors hover:bg-hover hover:text-foreground ${
          activeCount > 0 ? "border-accent/40 text-foreground" : "border-border text-muted-foreground"
        }`}
        title={t("价格提醒")}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 4a5 5 0 0 0-5 5v3.5L5.5 16h13L17 12.5V9a5 5 0 0 0-5-5Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M10 19a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        {t("提醒")}
        {activeCount > 0 && (
          <span className="num rounded-full bg-accent-soft px-1 text-[10px] leading-4 text-accent">
            {activeCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`${symbol} 价格提醒`}
          className="absolute right-0 top-full z-50 mt-1.5 w-[290px] rounded-lg border border-border bg-popover p-2.5 shadow-[var(--shadow-pop)] rise"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-medium">{symbol} {t("价格提醒")}</span>
            <span className="text-[10px] text-muted-foreground">{t("仅本地保存")}</span>
          </div>

          <div className="flex items-center gap-1">
            <div className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
              {([
                { key: "above", label: t("涨到") },
                { key: "below", label: t("跌破") },
              ] as const).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setDirection(item.key)}
                  aria-pressed={direction === item.key}
                  className={`h-6 rounded-md px-1.5 text-[11px] transition-colors ${
                    direction === item.key
                      ? "bg-card font-medium text-foreground shadow-sm dark:bg-overlay dark:shadow-none"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submit();
              }}
              inputMode="decimal"
              placeholder={t("目标价")}
              aria-label={t("目标价")}
              className="num h-7 min-w-0 flex-1 rounded-md border border-border bg-card px-2 text-[11px] outline-none focus:border-accent/60"
            />

            <button
              type="button"
              onClick={submit}
              className="h-7 rounded-md bg-foreground px-2 text-[11px] font-medium text-background transition-opacity hover:opacity-90"
            >
              {t("添加")}
            </button>
          </div>

          {error && <p className="mt-1 text-[10.5px] text-negative-text">{error}</p>}

          {notificationState === "default" && (
            <button
              type="button"
              onClick={onRequestPermission}
              className="mt-2 w-full rounded-md border border-border px-2 py-1 text-[10.5px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
            >
              {t("开启浏览器通知（页面在后台时也能收到）")}
            </button>
          )}
          {notificationState === "denied" && (
            <p className="mt-2 text-[10.5px] text-muted-foreground">
              {t("浏览器通知已被拒绝，触发时仍会显示页面提示")}
            </p>
          )}

          <div className="scroll-thin mt-2 max-h-[190px] space-y-1 overflow-y-auto">
            {symbolAlerts.length === 0 ? (
              <p className="rounded-md bg-muted px-2 py-2 text-[10.5px] leading-4 text-muted-foreground">
                {t("还没有提醒。设定目标价后，价格穿越时会弹出提示（可配合浏览器通知）")}
              </p>
            ) : (
              symbolAlerts.map((alert) => {
                const triggered = Boolean(alert.triggeredAt);
                return (
                  <div
                    key={alert.id}
                    className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5"
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        triggered ? "bg-muted-foreground/40" : "bg-accent"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="num truncate text-[11px] text-foreground/85">
                        {describeAlert(alert, (value) => formatPrice(value, currency))}
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {triggered && alert.triggeredAt
                          ? `已触发 · 现价 ${formatPrice(alert.triggeredPrice, currency)} · ${formatTimeInZone(
                              alert.triggeredAt,
                              "Asia/Shanghai",
                              { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" },
                            )}`
                          : t("生效中")}
                      </p>
                    </div>
                    {triggered && (
                      <button
                        type="button"
                        onClick={() => onReenable(alert.id)}
                        className="shrink-0 rounded border border-border px-1 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                        title={t("重新启用")}
                      >
                        {t("重开")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemove(alert.id)}
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[12px] leading-none text-muted-foreground transition-colors hover:bg-hover hover:text-negative-text"
                      title={t("删除提醒")}
                      aria-label={t("删除提醒")}
                    >
                      ×
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-2 border-t border-border pt-2">
            {authChecked && !authEnabled ? null : (
              <>
                <div className="mb-1 flex items-center justify-between">
              <span className="text-[10.5px] font-medium text-foreground/80">
                {t("通知设置")}
              </span>
              {prefs && isQuietHoursAt(prefs) && (
                <span className="rounded-full bg-accent-soft px-1.5 text-[9.5px] leading-4 text-accent">
                  {t("免打扰生效中")}
                </span>
              )}
            </div>

            {authChecked && !signedIn ? (
              <p className="text-[10.5px] leading-4 text-muted-foreground">
                {t("登录后可开启邮件与免打扰")}
              </p>
            ) : prefs ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] text-muted-foreground">{t("邮件提醒")}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={prefs.emailEnabled}
                    aria-label={t("邮件提醒")}
                    onClick={() =>
                      setPrefs((prev) =>
                        prev ? { ...prev, emailEnabled: !prev.emailEnabled } : prev,
                      )
                    }
                    className={`relative h-4 w-7 rounded-full transition-colors ${
                      prefs.emailEnabled ? "bg-accent" : "bg-border"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-all ${
                        prefs.emailEnabled ? "left-3.5" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] text-muted-foreground">{t("免打扰")}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(prefs.quietHoursStart && prefs.quietHoursEnd)}
                    aria-label={t("免打扰")}
                    onClick={() =>
                      setPrefs((prev) => {
                        if (!prev) return prev;
                        const on = Boolean(prev.quietHoursStart && prev.quietHoursEnd);
                        return on
                          ? { ...prev, quietHoursStart: null, quietHoursEnd: null }
                          : { ...prev, quietHoursStart: "22:00", quietHoursEnd: "07:00" };
                      })
                    }
                    className={`relative h-4 w-7 rounded-full transition-colors ${
                      prefs.quietHoursStart && prefs.quietHoursEnd ? "bg-accent" : "bg-border"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-all ${
                        prefs.quietHoursStart && prefs.quietHoursEnd ? "left-3.5" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                {prefs.quietHoursStart && prefs.quietHoursEnd && (
                  <div className="flex items-center gap-1">
                    <input
                      type="time"
                      value={prefs.quietHoursStart}
                      aria-label={t("免打扰开始时间")}
                      onChange={(event) =>
                        setPrefs((prev) =>
                          prev
                            ? { ...prev, quietHoursStart: event.target.value || null }
                            : prev,
                        )
                      }
                      className="num h-6 min-w-0 flex-1 rounded-md border border-border bg-card px-1 text-[10.5px] outline-none focus:border-accent/60"
                    />
                    <span className="text-[10px] text-muted-foreground">–</span>
                    <input
                      type="time"
                      value={prefs.quietHoursEnd}
                      aria-label={t("免打扰结束时间")}
                      onChange={(event) =>
                        setPrefs((prev) =>
                          prev ? { ...prev, quietHoursEnd: event.target.value || null } : prev,
                        )
                      }
                      className="num h-6 min-w-0 flex-1 rounded-md border border-border bg-card px-1 text-[10.5px] outline-none focus:border-accent/60"
                    />
                  </div>
                )}

                <p className="text-[9.5px] leading-4 text-muted-foreground">
                  {t("窗口内不发送邮件，结束后按最新价格补一次判断")} · {prefs.timezone}
                </p>
                {prefsStatus === "error" && (
                  <p className="text-[9.5px] text-negative-text">{t("设置保存失败")}</p>
                )}
              </div>
            ) : signedIn ? (
              <p className="text-[9.5px] leading-4 text-negative-text">
                {t("设置读取失败")}
              </p>
            ) : (
              <div className="skeleton h-8 rounded-md" />
            )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
