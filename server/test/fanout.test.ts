// Two real app servers, two real WebSocket clients, one real Redis.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { startServer } from "../src/server.ts";
import { FakeBrowser, openRedis, post, sendAlert, testEnv, waitFor } from "./helpers.ts";

const env = testEnv();
let redis: Awaited<ReturnType<typeof openRedis>>;
let serverA: Awaited<ReturnType<typeof startServer>>;
let serverB: Awaited<ReturnType<typeof startServer>>;
let browserA: FakeBrowser;
let browserB: FakeBrowser;

const listeningServers = async () =>
  (await redis.redis.pubSubNumSub([redis.config.channel]))[redis.config.channel];

before(async () => {
  redis = await openRedis(env);
  serverA = await startServer({ ...env, SERVER_NAME: "server-a" });
  serverB = await startServer({ ...env, SERVER_NAME: "server-b" });
});
beforeEach(async () => {
  await browserA?.disconnect();
  await browserB?.disconnect();
  browserA = new FakeBrowser(serverA.port);
  browserB = new FakeBrowser(serverB.port);
  await browserA.connect();
  await browserB.connect();
});
after(async () => {
  await serverA?.stop();
  await serverB?.stop();
  await redis?.cleanUp();
});

test("an alert created on server A reaches a browser on server B, both ways, once", async () => {
  await sendAlert(serverA.port, "hello B");
  await waitFor("both messages on B", () => browserB.popups.length && browserB.activity.length);
  await waitFor("both messages on A", () => browserA.popups.length && browserA.activity.length);
  for (const browser of [browserA, browserB]) {
    assert.deepEqual(browser.popups, ["hello B"]);
    assert.deepEqual(browser.activity, ["hello B"]);
  }
});

test("with the bridge off, the pop-up stays on server A but the stream still reaches B", async () => {
  for (const server of [serverA, serverB]) await post(server.port, "/api/bridge", { enabled: false });
  await sendAlert(serverA.port, "local only");
  await waitFor("the stream entry on B", () => browserB.activity.length);
  await waitFor("the pop-up on A", () => browserA.popups.length);
  assert.deepEqual(browserB.popups, []);

  // Switch it on again. If the old pop-up was only slow, it would arrive before this one.
  for (const server of [serverA, serverB]) await post(server.port, "/api/bridge", { enabled: true });
  await sendAlert(serverA.port, "bridge is back");
  await waitFor("the new pop-up on B", () => browserB.popups.length);
  assert.deepEqual(browserB.popups, ["bridge is back"]);
});

test("FAILURE CASE: 5 alerts while B is offline are lost by Pub/Sub and delivered by the stream", async () => {
  await sendAlert(serverA.port, "before");
  await waitFor("B to see the first alert", () => browserB.popups.length && browserB.activity.length);

  await browserB.disconnect();
  await waitFor("server B to unsubscribe", async () => (await listeningServers()) === 1);
  const missed = ["m1", "m2", "m3", "m4", "m5"];
  for (const title of missed) await sendAlert(serverA.port, title);

  await browserB.connect();
  await waitFor("B to catch up", () => browserB.activity.length >= 6);
  assert.deepEqual(browserB.caughtUp, missed); // all five, in order

  await sendAlert(serverA.port, "after");
  await waitFor("B to be live again", () => browserB.popups.length >= 2);
  assert.deepEqual(browserB.popups, ["before", "after"]); // m1 to m5 never came
  await waitFor("the last stream entry", () => browserB.activity.length >= 7);
  assert.deepEqual(browserB.activity, ["before", ...missed, "after"]); // no gap, no duplicate
  assert.equal(browserB.sawGap, false);
});

test("no alert is lost or repeated when a browser catches up while new alerts arrive", async () => {
  await browserB.disconnect();
  const titles = Array.from({ length: 300 }, (_, i) => `n${i}`);
  for (const title of titles.slice(0, 150)) await sendAlert(serverA.port, title);
  const reconnecting = browserB.connect();
  for (const title of titles.slice(150)) await sendAlert(serverA.port, title);
  await reconnecting;
  await waitFor("all 300 alerts", () => browserB.activity.length >= 300);
  assert.deepEqual(browserB.activity, titles);
});

test("a browser is told when trimming removed alerts it never saw", async () => {
  await browserB.disconnect();
  for (let i = 0; i < 15; i++) await sendAlert(serverA.port, `t${i}`);
  await post(serverA.port, "/api/trim"); // keeps the newest 10
  await browserB.connect();
  await waitFor("the 10 entries that are left", () => browserB.activity.length >= 10);
  assert.equal(browserB.sawGap, true);
  assert.equal(browserB.activity[0], "t5");
});

test("bad input is refused", async () => {
  assert.equal((await post(serverA.port, "/api/alerts", { title: "", severity: "info" })).status, 400);
  const foreign = await fetch(`http://localhost:${serverA.port}/api/state`, {
    headers: { Origin: "http://evil.example" },
  });
  assert.equal(foreign.status, 403);
});
