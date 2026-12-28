// All settings come from environment variables, with defaults that suit the demo.
export type Env = Record<string, string | undefined>;

export function loadConfig(env: Env) {
  const prefix = env.KEY_PREFIX ?? "alerts";
  return {
    redisUrl: env.REDIS_URL ?? "redis://localhost:6379",
    // Pages allowed to call our HTTP and WebSocket endpoints.
    webOrigins: (env.WEB_ORIGINS ?? "http://localhost:5173,http://127.0.0.1:5173").split(","),

    channel: `${prefix}:live`, // the Pub/Sub channel
    stream: `${prefix}:stream`, // the stream key
    group: "activity-workers", // the consumer group
    doneKey: (id: string) => `${prefix}:done:${id}`, // one result per processed alert

    streamMaxLen: Number(env.STREAM_MAXLEN ?? 1000),
    workMs: Number(env.WORK_MS ?? 2000), // simulated work per alert
    // Must be clearly longer than workMs. Otherwise a healthy, slow worker gets its message taken.
    claimIdleMs: Number(env.CLAIM_IDLE_MS ?? 6000),
  };
}

export type Config = ReturnType<typeof loadConfig>;
