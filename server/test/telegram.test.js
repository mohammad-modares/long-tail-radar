import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { validateInitData, startReply } from "../src/telegram.js";

const TOKEN = "123456:test-bot-token-for-unit-tests";

function makeInitData(fields) {
  const params = new URLSearchParams(fields);
  const checkString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  const hash = createHmac("sha256", secret).update(checkString).digest("hex");
  params.set("hash", hash);
  return params.toString();
}

test("validateInitData accepts a correctly signed payload", () => {
  const initData = makeInitData({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
    user: JSON.stringify({ id: 424242, first_name: "Test" }),
  });
  const { ok, user } = validateInitData(initData, TOKEN);
  assert.equal(ok, true);
  assert.equal(user.id, 424242);
});

test("validateInitData rejects tampering and wrong tokens", () => {
  const initData = makeInitData({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 424242 }),
  });
  assert.equal(validateInitData(initData, "999999:wrong-token").ok, false);
  const tampered = initData.replace("424242", "111111");
  assert.equal(validateInitData(tampered, TOKEN).ok, false);
  assert.equal(validateInitData("", TOKEN).ok, false);
  assert.equal(validateInitData(initData, "").ok, false);
});

test("startReply answers /start with a Mini App button and ignores the rest", () => {
  const reply = startReply(
    { message: { chat: { id: 55 }, text: "/start" } },
    "https://radar.example.com"
  );
  assert.equal(reply.chat_id, 55);
  assert.equal(reply.reply_markup.inline_keyboard[0][0].web_app.url, "https://radar.example.com");
  assert.equal(startReply({ message: { chat: { id: 55 }, text: "hello" } }, "x"), null);
  assert.equal(startReply({}, "x"), null);
});

test("validateInitData rejects stale payloads", () => {
  const initData = makeInitData({
    auth_date: String(Math.floor(Date.now() / 1000) - 48 * 3600),
    user: JSON.stringify({ id: 424242 }),
  });
  const { ok, reason } = validateInitData(initData, TOKEN);
  assert.equal(ok, false);
  assert.equal(reason, "stale");
});
