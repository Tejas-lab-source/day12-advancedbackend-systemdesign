// Everything the app servers do with the Redis Stream: write, read back, trim, inspect.
import { alertFromEntry, type Alert } from "./alerts.ts";
import type { Config } from "./config.ts";
import type { Redis } from "./redis.ts";

export async function addToStream(redis: Redis, config: Config, alert: Omit<Alert, "id">) {
  // "*" asks Redis to create the ID.
  // MAXLEN ~ keeps the stream near the limit. "~" lets Redis remove old entries in whole
  // blocks, which is cheaper than cutting to the exact number on every write.
  return redis.xAdd(config.stream, "*", { ...alert }, {
    TRIM: { strategy: "MAXLEN", strategyModifier: "~", threshold: config.streamMaxLen },
  });
}

/** Creates the consumer group. Safe to call many times and from many processes. */
export async function ensureGroup(redis: Redis, config: Config) {
  try {
    // "0" = the group starts from the oldest entry. MKSTREAM creates an empty stream if needed.
    await redis.xGroupCreate(config.stream, config.group, "0", { MKSTREAM: true });
  } catch (error) {
    if (!String(error).includes("BUSYGROUP")) throw error; // BUSYGROUP = it already exists
  }
}

export async function lastStreamId(redis: Redis, config: Config): Promise<string> {
  const newest = await redis.xRevRange(config.stream, "+", "-", { COUNT: 1 });
  return newest?.[0]?.id ?? "0-0";
}

/** Reads one page of alerts that come after `cursor`. "(" means "not including this ID". */
export async function readAfter(redis: Redis, config: Config, cursor: string, count = 100) {
  const entries = await redis.xRange(config.stream, `(${cursor}`, "+", { COUNT: count });
  return (entries ?? []).map(alertFromEntry);
}

/** True if trimming may have removed alerts that a client at `cursor` never saw. */
export async function mayHaveGap(redis: Redis, config: Config, cursor: string) {
  const info = await redis.xInfoStream(config.stream);
  const nothingWasEverRemoved = info["entries-added"] === info.length;
  if (nothingWasEverRemoved || info["last-generated-id"] === cursor) return false;
  const cursorEntry = await redis.xRange(config.stream, cursor, cursor);
  return !cursorEntry?.length;
}

/** Calls onAlert for every new entry, for ever. Needs its own connection because it blocks. */
export async function followStream(
  blocking: Redis,
  config: Config,
  startAfter: string,
  onAlert: (alert: Alert) => void,
  isStopped: () => boolean,
) {
  // We remember the last ID ourselves. Asking for "$" (only new) on every call would
  // lose entries that arrive between two calls.
  let cursor = startAfter;
  while (!isStopped()) {
    try {
      const reply = await blocking.xRead({ key: config.stream, id: cursor }, { BLOCK: 5000, COUNT: 100 });
      for (const entry of reply?.[0]?.messages ?? []) {
        cursor = entry.id;
        onAlert(alertFromEntry(entry));
      }
    } catch {
      // Redis is away. The cursor is safe, so wait a moment and continue from the same place.
      if (!isStopped()) await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

/** Written by a worker when an alert is processed. */
export interface DoneRecord {
  worker: string;
  deliveries: number;
}

/** One snapshot of the stream and the consumer group, for the dashboard. */
export async function readStreamState(redis: Redis, config: Config) {
  const [info, groups, consumers, pending, latest] = await Promise.all([
    redis.xInfoStream(config.stream),
    redis.xInfoGroups(config.stream),
    redis.xInfoConsumers(config.stream, config.group),
    redis.xPendingRange(config.stream, config.group, "-", "+", 100),
    redis.xRevRange(config.stream, "+", "-", { COUNT: 12 }),
  ]);
  const newest = latest ?? [];
  const done = newest.length ? await redis.mGet(newest.map((entry) => config.doneKey(entry.id))) : [];
  const group = groups.find((g) => g.name === config.group);

  return {
    length: info.length,
    maxLen: config.streamMaxLen,
    pendingTotal: group?.pending ?? 0,
    waiting: group?.lag ?? 0, // entries that no worker has received yet
    claimIdleMs: config.claimIdleMs,
    pendingPerConsumer: Object.fromEntries(consumers.map((c) => [c.name, c.pending])),
    pending: pending.map((p) => ({
      id: p.id,
      consumer: p.consumer,
      idleMs: p.millisecondsSinceLastDelivery,
      deliveries: p.deliveriesCounter,
    })),
    activity: newest.map((entry, i) => ({
      ...alertFromEntry(entry),
      done: done[i] ? (JSON.parse(done[i]) as DoneRecord) : null,
    })),
  };
}
