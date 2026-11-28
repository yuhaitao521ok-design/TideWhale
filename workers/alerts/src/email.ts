/**
 * Alert email rendering + Resend delivery (Phase 2c).
 *
 * Rendering is pure so it can be unit tested; delivery is a thin `fetch` wrapper
 * that is skipped entirely when the Resend secrets are not configured.
 */

import type { TriggeredAlert } from "./payload";

export interface EmailEnv {
  RESEND_API_KEY?: string;
  ALERT_EMAIL_FROM?: string;
  PUBLIC_APP_URL?: string;
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

export interface SendResult {
  sent: boolean;
  skipped?: boolean;
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatPrice(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function isChinese(locale: string | undefined): boolean {
  return (locale ?? "").toLowerCase().startsWith("zh");
}

/** Renders subject + HTML + text for one triggered alert. */
export function alertEmailContent(
  alert: TriggeredAlert,
  options: { appUrl: string; unsubscribeUrl: string; locale?: string },
): EmailContent {
  const zh = isChinese(options.locale);
  const price = formatPrice(alert.price);
  const target = formatPrice(alert.targetPrice);
  const direction = alert.direction === "above" ? "above" : "below";

  const subject = zh
    ? `[TideWhale] ${alert.symbol} ${direction === "above" ? "涨到" : "跌破"} ${price}，价格提醒已触发`
    : `[TideWhale] ${alert.symbol} alert triggered at ${price} (${direction})`;

  const heading = zh
    ? `${alert.symbol} ${direction === "above" ? "涨到" : "跌破"} ${price}`
    : `${alert.symbol} is ${direction} ${price}`;

  const intro = zh
    ? `你设置的价格提醒已触发：目标 ${target}，现价 ${price}。`
    : `Your price alert fired: target ${target}, current price ${price}.`;

  const noteLine = alert.note
    ? zh
      ? `<p style="margin:12px 0 0;color:#555">备注：${escapeHtml(alert.note)}</p>`
      : `<p style="margin:12px 0 0;color:#555">Note: ${escapeHtml(alert.note)}</p>`
    : "";

  const chartLabel = zh ? "查看行情" : "Open chart";
  const footer = zh
    ? `不想再收到这类邮件？<a href="${escapeHtml(options.unsubscribeUrl)}" style="color:#6d5efc">退订价格提醒邮件</a>`
    : `Don't want these emails? <a href="${escapeHtml(options.unsubscribeUrl)}" style="color:#6d5efc">Unsubscribe from alert emails</a>`;

  const chartUrl = `${options.appUrl}/?symbol=${encodeURIComponent(alert.symbol)}`;

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111">
    <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e5e5ea;border-radius:12px;padding:24px">
      <p style="margin:0 0 6px;font-size:12px;color:#6b7280;letter-spacing:.04em;text-transform:uppercase">TideWhale</p>
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.35">${escapeHtml(heading)}</h1>
      <p style="margin:0;font-size:14px;line-height:1.6;color:#333">${escapeHtml(intro)}</p>
      ${noteLine}
      <p style="margin:20px 0 0">
        <a href="${escapeHtml(chartUrl)}" style="display:inline-block;background:#6d5efc;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px">${chartLabel}</a>
      </p>
      <hr style="border:none;border-top:1px solid #eee;margin:24px 0 12px" />
      <p style="margin:0;font-size:12px;color:#8b8b93;line-height:1.6">${footer}</p>
    </div>
  </body>
</html>`;

  const text = [
    heading,
    "",
    intro,
    alert.note ? (zh ? `备注：${alert.note}` : `Note: ${alert.note}`) : "",
    "",
    `${chartLabel}: ${chartUrl}`,
    zh ? `退订: ${options.unsubscribeUrl}` : `Unsubscribe: ${options.unsubscribeUrl}`,
  ]
    .filter((line) => line !== null)
    .join("\n");

  return { subject, html, text };
}

/** Sends a plain-text system email (health watchdog); skipped without keys. */
export async function sendSystemEmail(
  env: EmailEnv,
  to: string,
  subject: string,
  text: string,
): Promise<SendResult> {
  if (!env.RESEND_API_KEY || !env.ALERT_EMAIL_FROM) return { sent: false, skipped: true };

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.ALERT_EMAIL_FROM,
        to: [to],
        subject,
        text,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) return { sent: false, error: `resend_${response.status}` };
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Sends one email through Resend; skipped when the keys are missing. */
export async function sendAlertEmail(
  env: EmailEnv,
  to: string,
  content: EmailContent,
  unsubscribeUrl: string,
): Promise<SendResult> {
  if (!env.RESEND_API_KEY || !env.ALERT_EMAIL_FROM) return { sent: false, skipped: true };

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.ALERT_EMAIL_FROM,
        to: [to],
        subject: content.subject,
        html: content.html,
        text: content.text,
        headers: { "List-Unsubscribe": `<${unsubscribeUrl}>` },
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) return { sent: false, error: `resend_${response.status}` };
    return { sent: true };
  } catch (error) {
    return { sent: false, error: error instanceof Error ? error.message : String(error) };
  }
}
