type Tag = "SERVER" | "REDIS" | "PUBSUB" | "STREAM" | "WS" | "WORKER" | "SUPERVISOR";

// Tag first, then who is speaking, so the story is easy to follow in one terminal.
export function createLogger(who: string) {
  return (tag: Tag, message: string) =>
    console.log(`${`[${tag}]`.padEnd(12)} ${who.padEnd(10)} ${message}`);
}

export type Log = ReturnType<typeof createLogger>;
