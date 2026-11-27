/**
 * Notification preferences (Phase 2c).
 *
 * Pure data + sanitizers shared by the API route (server) and, later, the jobs
 * Worker (email / push decisions). The database row is snake_case; the client
 * shape is camelCase, so parsing accepts both spellings.
 */

export interface NotificationPreferences {
  emailEnabled: boolean;
  pushEnabled: boolean;
  /** `HH:MM` in the user's timezone；为 null 表示免打扰关闭 */
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  timezone: string;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  emailEnabled: true,
  pushEnabled: false,
  quietHoursStart: null,
  quietHoursEnd: null,
  timezone: "Asia/Singapore",
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const TIMEZONE_RE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/;

/** Returns `HH:MM` or null; empty / malformed values disable quiet hours. */
export function sanitizeQuietHour(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  return `${match[1]}:${match[2]}`;
}

/** Keeps simple IANA-looking names, falls back to the default otherwise. */
export function sanitizeTimezone(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_NOTIFICATION_PREFERENCES.timezone;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64 || !TIMEZONE_RE.test(trimmed)) {
    return DEFAULT_NOTIFICATION_PREFERENCES.timezone;
  }
  return trimmed;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readRaw(source: Record<string, unknown>, camel: string, snake: string): unknown {
  return source[camel] !== undefined ? source[camel] : source[snake];
}

/**
 * Normalizes a database row or request body. Quiet hours require both ends and
 * a non-empty window (start == end is treated as "off").
 */
export function parseNotificationPreferences(raw: unknown): NotificationPreferences {
  const source =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const start = sanitizeQuietHour(readRaw(source, "quietHoursStart", "quiet_hours_start"));
  const end = sanitizeQuietHour(readRaw(source, "quietHoursEnd", "quiet_hours_end"));
  const hasQuietHours = Boolean(start && end && start !== end);

  return {
    emailEnabled: readBoolean(
      readRaw(source, "emailEnabled", "email_enabled"),
      DEFAULT_NOTIFICATION_PREFERENCES.emailEnabled,
    ),
    pushEnabled: readBoolean(
      readRaw(source, "pushEnabled", "push_enabled"),
      DEFAULT_NOTIFICATION_PREFERENCES.pushEnabled,
    ),
    quietHoursStart: hasQuietHours ? start : null,
    quietHoursEnd: hasQuietHours ? end : null,
    timezone: sanitizeTimezone(readRaw(source, "timezone", "timezone")),
  };
}

/** Returns `HH:MM` in the given timezone, or null for invalid zones. */
function localHHMM(date: Date, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);

    const hour = parts.find((part) => part.type === "hour")?.value;
    const minute = parts.find((part) => part.type === "minute")?.value;
    if (!hour || !minute) return null;

    // Some ICU builds report midnight as 24:00.
    return `${hour === "24" ? "00" : hour}:${minute}`;
  } catch {
    return null;
  }
}

/**
 * Mirrors `public.is_quiet_hours` in SQL: local time inside [start, end),
 * overnight windows supported, invalid / empty config fails open.
 *
 * Used by the UI to show "免打扰生效中"; the server remains the source of truth.
 */
export function isQuietHoursAt(
  preferences: Pick<NotificationPreferences, "quietHoursStart" | "quietHoursEnd" | "timezone">,
  date: Date = new Date(),
): boolean {
  const start = sanitizeQuietHour(preferences.quietHoursStart);
  const end = sanitizeQuietHour(preferences.quietHoursEnd);
  if (!start || !end || start === end) return false;

  const local = localHHMM(date, preferences.timezone);
  if (!local) return false;

  if (start < end) return local >= start && local < end;
  return local >= start || local < end;
}

/** Client shape -> database row (used by the PUT route). */
export function preferencesToRow(
  userId: string,
  preferences: NotificationPreferences,
): Record<string, unknown> {
  return {
    user_id: userId,
    email_enabled: preferences.emailEnabled,
    push_enabled: preferences.pushEnabled,
    quiet_hours_start: preferences.quietHoursStart,
    quiet_hours_end: preferences.quietHoursEnd,
    timezone: preferences.timezone,
  };
}
