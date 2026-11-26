import { test } from "node:test";
import assert from "node:assert/strict";

import { signUnsubscribeToken, verifyUnsubscribeToken } from "@/lib/unsubscribe";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const SECRET = "test-unsubscribe-secret";

test("退订令牌：签发后能验回同一个用户", async () => {
  const token = await signUnsubscribeToken(USER_ID, SECRET);
  assert.ok(token);
  assert.equal(await verifyUnsubscribeToken(token, SECRET), USER_ID);
});

test("退订令牌：错误密钥 / 篡改 / 缺段都拒绝", async () => {
  const token = (await signUnsubscribeToken(USER_ID, SECRET))!;

  assert.equal(await verifyUnsubscribeToken(token, "other-secret"), null);
  assert.equal(await verifyUnsubscribeToken(`${token}x`, SECRET), null);
  assert.equal(await verifyUnsubscribeToken(token.split(".")[0], SECRET), null);
  assert.equal(await verifyUnsubscribeToken(`bad.${token.split(".")[1]}`, SECRET), null);
  assert.equal(await verifyUnsubscribeToken("", SECRET), null);
  assert.equal(await verifyUnsubscribeToken(null, SECRET), null);
});

test("退订令牌：未配置密钥时既不签发也不验证", async () => {
  assert.equal(await signUnsubscribeToken(USER_ID, ""), null);
  assert.equal(await verifyUnsubscribeToken("a.b", ""), null);
});

test("退订令牌：payload 里必须是 v1 + uuid", async () => {
  const badUser = await signUnsubscribeToken("not-a-uuid", SECRET);
  assert.ok(badUser);
  assert.equal(await verifyUnsubscribeToken(badUser, SECRET), null);
});
