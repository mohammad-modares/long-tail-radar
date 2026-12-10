import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store.js";
import { runAlertPass } from "../src/alerts.js";

function fakeCoinGecko(prices) {
  return {
    sampleMode: false,
    async getPoolPrices(addrs) {
      const out = new Map();
      for (const a of addrs) if (prices[a] != null) out.set(a, prices[a]);
      return out;
    },
  };
}

test("alert engine fires once when threshold crossed and marks fired", async () => {
  const store = createStore(":memory:");
  const a = store.createAlert({
    userId: "777", poolAddress: "PoolAAA111111111111111111111111111111111",
    tokenSymbol: "TEST", baselinePrice: 100, thresholdPct: 10, direction: "any",
  });
  const sent = [];
  const fetchFn = async (url, opts) => {
    sent.push(JSON.parse(opts.body));
    return { ok: true, json: async () => ({ ok: true }) };
  };
  // Below threshold: no fire.
  let r = await runAlertPass({
    store, coingecko: fakeCoinGecko({ PoolAAA111111111111111111111111111111111: 105 }),
    botToken: "x", fetchFn,
  });
  assert.deepEqual(r, { checked: 1, fired: 0 });
  // Above threshold: fires and sends one message.
  r = await runAlertPass({
    store, coingecko: fakeCoinGecko({ PoolAAA111111111111111111111111111111111: 115 }),
    botToken: "x", fetchFn,
  });
  assert.deepEqual(r, { checked: 1, fired: 1 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, "777");
  assert.match(sent[0].text, /TEST/);
  assert.match(sent[0].text, /not financial advice/);
  // Already fired: not checked again.
  r = await runAlertPass({
    store, coingecko: fakeCoinGecko({ PoolAAA111111111111111111111111111111111: 200 }),
    botToken: "x", fetchFn,
  });
  assert.deepEqual(r, { checked: 0, fired: 0 });
  const [listed] = store.listAlerts("777");
  assert.equal(listed.id, a.id);
  assert.equal(listed.status, "fired");
});

test("store CRUD: create, list, delete scoped to owner", () => {
  const store = createStore(":memory:");
  const a = store.createAlert({
    userId: "1", poolAddress: "PoolBBB111111111111111111111111111111111",
    tokenSymbol: "BBB", baselinePrice: 2, thresholdPct: 25, direction: "up",
  });
  assert.equal(store.listAlerts("1").length, 1);
  assert.equal(store.listAlerts("2").length, 0);
  assert.equal(store.deleteAlert(a.id, "2"), false); // not the owner
  assert.equal(store.deleteAlert(a.id, "1"), true);
  assert.equal(store.listAlerts("1").length, 0);
});
