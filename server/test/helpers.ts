// The tests use a real Redis. Each test file gets its own key prefix, so nothing collides.
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import type { Alert } from "../src/alerts.ts";
import { loadConfig, type Env } from "../src/config.ts";
import type { ServerMessage } from "../src/hub.ts";
import { connectRedis } from "../src/redis.ts";

export function testEnv(extra: Env = {}): Env {
  return { ...process.env, PORT: "0", KEY_PREFIX: `test:${randomUUID()}`, ...extra };
}

export async function openRedis(env: Env) {
  const config = loadConfig(env);
  const redis = await connectRedis(config.redisUrl, "test", () => {});
  async function cleanUp() {
    const keys = await redis.keys(`${env.KEY_PREFIX}:*`);
    if (keys.length) await redis.del(keys);
    redis.destroy();
  }
  return { config, redis, cleanUp };
}

export async function waitFor(what: string, check: () => unknown, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export async function post(port: number, path: string, body: unknown = {}) {
  const response = await fetch(`http://localhost:${port}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

export async function sendAlert(port: number, title: string): Promise<Alert> {
  return (await post(port, "/api/alerts", { title, severity: "info" })).body as Alert;
}

/** Does what one dashboard browser does: listens, and remembers the last stream ID. */
export class FakeBrowser {
  popups: string[] = [];
  activity: string[] = [];
  caughtUp: string[] = [];
  sawGap = false;
  cursor: string | null = null;
  private socket?: WebSocket;
  private port: number;

  constructor(port: number) {
    this.port = port;
  }

  async connect() {
    const query = this.cursor ? `?after=${this.cursor}` : "";
    this.socket = new WebSocket(`ws://localhost:${this.port}/ws${query}`);
    let ready = false;
    this.socket.on("message", (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === "hello") {
        ready = true;
        this.cursor = message.cursor;
      } else if (message.type === "popup") {
        this.popups.push(message.alert.title);
      } else if (message.type === "activity") {
        this.cursor = message.alert.id;
        this.activity.push(message.alert.title);
        if (message.caughtUp) this.caughtUp.push(message.alert.title);
      } else {
        this.sawGap = true;
      }
    });
    await waitFor("hello", () => ready);
  }

  async disconnect() {
    const socket = this.socket!;
    socket.close();
    await waitFor("socket to close", () => socket.readyState === WebSocket.CLOSED);
  }
}
