// Real worker processes, killed with SIGKILL while they work.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { addToStream, readStreamState } from "../src/stream.ts";
import { startSupervisor } from "../src/supervisor.ts";
import { saveResult } from "../src/worker.ts";
import { openRedis, post, testEnv, waitFor } from "./helpers.ts";

const env = testEnv({ WORK_MS: "600", CLAIM_IDLE_MS: "1800" });
let context: Awaited<ReturnType<typeof openRedis>>;
let supervisor: Awaited<ReturnType<typeof startSupervisor>>;

const addAlert = (title: string) =>
  addToStream(context.redis, context.config, { title, severity: "critical", server: "test" });
const state = () => readStreamState(context.redis, context.config);

before(async () => {
  context = await openRedis(env);
  supervisor = await startSupervisor(env);
});
after(async () => {
  await supervisor?.stop();
  await context?.cleanUp();
});

test("the group shares the alerts: each one is processed once and acknowledged", async () => {
  const ids = [await addAlert("one"), await addAlert("two"), await addAlert("three"), await addAlert("four")];
  await waitFor("all four to be done", async () => {
    const { activity, pendingTotal } = await state();
    return pendingTotal === 0 && ids.every((id) => activity.find((a) => a.id === id)?.done);
  });
  const { activity } = await state();
  assert.ok(activity.every((a) => a.done?.deliveries === 1));
  assert.equal(new Set(activity.map((a) => a.done?.worker)).size, 2); // both workers helped
});

test("FAILURE CASE: a killed worker's message is claimed and finished by the other worker", async () => {
  const id = await addAlert("crash me");
  const { body: killed } = await post(supervisor.port, "/workers/kill-busy");
  assert.equal(killed.messageId, id);

  const [abandoned] = (await state()).pending;
  assert.equal(abandoned?.id, id); // not lost: Redis still lists it...
  assert.equal(abandoned?.consumer, killed.worker); // ...under the dead worker's name

  await waitFor("the other worker to finish it", async () => (await state()).pendingTotal === 0);
  const done = (await state()).activity.find((a) => a.id === id)?.done;
  assert.notEqual(done?.worker, killed.worker);
  assert.equal(done?.deliveries, 2);
});

test("saving a result twice keeps the first one, so a repeated delivery does no harm", async () => {
  const { redis, config } = context;
  assert.equal(await saveResult(redis, config, "1-0", { worker: "first", deliveries: 1 }), true);
  assert.equal(await saveResult(redis, config, "1-0", { worker: "second", deliveries: 2 }), false);
  assert.match((await redis.get(config.doneKey("1-0"))) ?? "", /first/);
});
