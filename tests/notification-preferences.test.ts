import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  parseNotificationPreferences,
  preferencesToRow,
  sanitizeQuietHour,
  sanitizeTimezone,
} from "@/lib/notification-preferences";

test("parseNotificationPreferences：坏数据回默认值", () => {
  assert.deepEqual(parseNotificationPreferences(null), DEFAULT_NOTIFICATION_PREFERENCES);
  assert.deepEqual(parseNotificationPreferences([]), DEFAULT_NOTIFICATION_PREFERENCES);
  assert.deepEqual(parseNotificationPreferences("x"), DEFAULT_NOTIFICATION_PREFERENCES);
});

test("parseNotificationPreferences：同时接受 snake_case 数据库行", () => {
  const prefs = parseNotificationPreferences({
    user_id: "u1",
    email_enabled: false,
    push_enabled: true,
    quiet_hours_start: "22:30",
    quiet_hours_end: "07:00",
    timezone: "Asia/Tokyo",
  });

  assert.deepEqual(prefs, {
    emailEnabled: false,
    pushEnabled: true,
    quietHoursStart: "22:30",
    quietHoursEnd: "07:00",
    timezone: "Asia/Tokyo",
  });
});

test("parseNotificationPreferences：免打扰必须两端齐全且不同", () => {
  assert.equal(
    parseNotificationPreferences({ quietHoursStart: "22:00", quietHoursEnd: null })
      .quietHoursStart,
    null,
  );
  assert.equal(
    parseNotificationPreferences({ quietHoursStart: "09:00", quietHoursEnd: "09:00" })
      .quietHoursEnd,
    null,
  );
});

test("sanitizeQuietHour：只接受 HH:MM", () => {
  assert.equal(sanitizeQuietHour("09:05"), "09:05");
  assert.equal(sanitizeQuietHour(" 23:59 "), "23:59");
  assert.equal(sanitizeQuietHour("9:05"), null);
  assert.equal(sanitizeQuietHour("24:00"), null);
  assert.equal(sanitizeQuietHour(""), null);
  assert.equal(sanitizeQuietHour(930), null);
});

test("sanitizeTimezone：非法值回默认时区", () => {
  assert.equal(sanitizeTimezone("America/New_York"), "America/New_York");
  assert.equal(sanitizeTimezone("UTC"), "UTC");
  assert.equal(sanitizeTimezone(""), DEFAULT_NOTIFICATION_PREFERENCES.timezone);
  assert.equal(sanitizeTimezone("Asia/"), DEFAULT_NOTIFICATION_PREFERENCES.timezone);
  assert.equal(sanitizeTimezone("x".repeat(80)), DEFAULT_NOTIFICATION_PREFERENCES.timezone);
  assert.equal(sanitizeTimezone(42), DEFAULT_NOTIFICATION_PREFERENCES.timezone);
});

test("preferencesToRow：写回数据库的 snake_case 行", () => {
  assert.deepEqual(
    preferencesToRow("u1", {
      emailEnabled: true,
      pushEnabled: false,
      quietHoursStart: "22:00",
      quietHoursEnd: "07:00",
      timezone: "Asia/Singapore",
    }),
    {
      user_id: "u1",
      email_enabled: true,
      push_enabled: false,
      quiet_hours_start: "22:00",
      quiet_hours_end: "07:00",
      timezone: "Asia/Singapore",
    },
  );
});
