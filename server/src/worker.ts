// One consumer in the group "activity-workers". It runs as its own process,
// so killing it is a real crash. The supervisor starts it.
import { alertFromEntry, type Alert } from "./alerts.ts";
import type { Config } from "./config.ts";
import type { Log } from "./log.ts";
import { connectRedis, type Redis } from "./redis.ts";
import { ensureGroup, type DoneRecord } from "./stream.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const DONE_RECORD_SECONDS = 24 * 60 * 60;

/**
 * Saves the result and acknowledges the message in ONE transaction.
 * A message can be delivered twice (at-least-once), so saving must be safe to repeat:
 * NX means "only if it is not there yet". Returns false if it was already done.
 */
export async function saveResult(redis: Redis, config: Config, id: string, record: DoneRecord) {
  const [saved] = await redis
    .multi()
    .set(config.doneKey(id), JSON.stringify(record), {
      condition: "NX",
      expiration: { type: "EX", value: DONE_RECORD_SECONDS },
    })
    .xAck(config.stream, config.group, id)
    .exec();
  return saved !== null;
}

export async function runWorker(name: string, config: Config, log: Log) {
  const redis = await connectRedis(config.redisUrl, "worker", log);
  const { stream, group, claimIdleMs, workMs } = config;
  let claimCursor = "0-0";

  /** Takes over one message that its owner has not acknowledged for claimIdleMs. */
  async function claimAbandoned() {
    // Looked up only to know the old owner and the delivery count. XAUTOCLAIM does the real work.
    const [before] = await redis.xPendingRange(stream, group, "-", "+", 1, { IDLE: claimIdleMs });
    const reply = await redis.xAutoClaim(stream, group, name, claimIdleMs, claimCursor, { COUNT: 1 });
    claimCursor = reply.nextId; // continue the scan here next time; "0-0" = start again
    if (reply.deletedMessages.length > 0) {
      log("WORKER", `pending ${reply.deletedMessages.join(", ")} was already trimmed: data lost`);
    }
    const entry = reply.messages[0];
    if (!entry) return null;
    const known = before?.id === entry.id ? before : null;
    log("WORKER", `XAUTOCLAIM took ${entry.id} from ${known?.consumer ?? "another worker"}`);
    return { alert: alertFromEntry(entry), deliveries: (known?.deliveriesCounter ?? 1) + 1 };
  }

  /** Waits up to one second for a message that no worker has received yet (">"). */
  async function readNew() {
    // COUNT 1: a worker holds one message at a time, so a crash leaves at most one behind.
    const reply = await redis.xReadGroup(group, name, { key: stream, id: ">" }, { COUNT: 1, BLOCK: 1000 });
    const entry = reply?.[0]?.messages[0];
    return entry ? { alert: alertFromEntry(entry), deliveries: 1 } : null;
  }

  async function handle(alert: Alert, deliveries: number) {
    log("WORKER", `processing "${alert.title}" ${alert.id} (delivery ${deliveries})`);
    await sleep(workMs); // simulated work, for example writing a report or sending an email
    const saved = await saveResult(redis, config, alert.id, { worker: name, deliveries });
    log("WORKER", saved ? `done, XACK ${alert.id}` : `${alert.id} was already done, only XACK`);
  }

  await ensureGroup(redis, config);
  log("WORKER", `waiting for messages`);
  for (;;) {
    try {
      const job = (await claimAbandoned()) ?? (await readNew());
      if (job) await handle(job.alert, job.deliveries);
    } catch (error) {
      log("WORKER", `Redis problem, trying again: ${(error as Error).message}`);
      await sleep(1000);
      // The group is gone if Redis lost its data, so make sure it exists.
      await ensureGroup(redis, config).catch(() => {});
    }
  }
}
