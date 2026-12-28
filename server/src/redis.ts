import { createClient } from "redis";
import type { Log } from "./log.ts";

// Opens ONE connection. We call this once per job, because some jobs take over a connection:
//  - a connection that has subscribed should only listen for messages
//  - a connection waiting in a blocking read (XREAD BLOCK) can do nothing else meanwhile
export async function connectRedis(url: string, purpose: string, log: Log) {
  const client = createClient({
    url,
    // If Redis is down, fail at once instead of silently queueing commands in memory.
    disableOfflineQueue: true,
    socket: { reconnectStrategy: (retries) => Math.min(200 * (retries + 1), 2000) },
  });

  let down = false;
  client.on("error", (error: Error) => {
    if (!down) log("REDIS", `${purpose} connection lost: ${error.message || error.name}`);
    down = true;
  });
  client.on("ready", () => {
    log("REDIS", `${purpose} connection ${down ? "is back" : "ready"}`);
    down = false;
  });

  await client.connect();
  return client;
}

export type Redis = Awaited<ReturnType<typeof connectRedis>>;
