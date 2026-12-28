// Starts the worker processes and can kill them. It exists so the crash demo is real:
// the button sends SIGKILL, and the worker gets no chance to clean up.
import { fork, type ChildProcess } from "node:child_process";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { loadConfig, type Env } from "./config.ts";
import { addErrorHandler, createHttpApp } from "./http.ts";
import { createLogger } from "./log.ts";
import { connectRedis } from "./redis.ts";
import { ensureGroup } from "./stream.ts";

const workerFile = fileURLToPath(new URL("./worker-main.ts", import.meta.url));
const workerNames = ["worker-1", "worker-2"];

export async function startSupervisor(env: Env) {
  const config = loadConfig(env);
  const log = createLogger("supervisor");
  const redis = await connectRedis(config.redisUrl, "command", log);
  await ensureGroup(redis, config);
  const running = new Map<string, ChildProcess>();

  function startWorker(name: string) {
    if (running.has(name)) return;
    const child = fork(workerFile, { env: { ...env, WORKER_NAME: name } });
    running.set(name, child);
    log("SUPERVISOR", `started ${name} (process ${child.pid})`);
    child.on("exit", (code, signal) => {
      running.delete(name);
      log("SUPERVISOR", `${name} is dead (${signal ?? `exit code ${code}`})`);
    });
  }

  async function killWorker(name: string) {
    const child = running.get(name);
    if (!child) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGKILL");
    await exited;
  }

  /** Waits until a living worker has just started a message, then kills that worker. */
  async function killBusyWorker() {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const pending = await redis.xPendingRange(config.stream, config.group, "-", "+", 100);
      // Only the first half of the work time counts, so the worker cannot finish before the kill.
      const victim = pending.find(
        (p) => running.has(p.consumer) && p.millisecondsSinceLastDelivery < config.workMs / 2,
      );
      if (victim) {
        log("SUPERVISOR", `SIGKILL ${victim.consumer} while it is processing ${victim.id}`);
        await killWorker(victim.consumer);
        return { worker: victim.consumer, messageId: victim.id };
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  }

  const listWorkers = () => workerNames.map((name) => ({ name, alive: running.has(name) }));

  const app = createHttpApp(config);
  app.get("/health", async (_req, res) => {
    await redis.ping();
    res.json({ status: "ok" });
  });
  app.get("/workers", (_req, res) => {
    res.json(listWorkers());
  });
  app.post("/workers/kill-busy", async (_req, res) => {
    const killed = await killBusyWorker();
    if (killed) res.json(killed);
    else res.status(409).json({ error: "No worker was busy. Send an alert first." });
  });
  app.post("/workers/:name/:action", async (req, res) => {
    const { name, action } = req.params;
    if (!workerNames.includes(name) || !["start", "kill"].includes(action)) {
      res.status(404).json({ error: "Unknown worker or action" });
      return;
    }
    if (action === "start") startWorker(name);
    else await killWorker(name);
    res.json(listWorkers());
  });
  addErrorHandler(app, log);

  const http = app.listen(Number(env.PORT ?? 4003));
  await new Promise((resolve) => http.once("listening", resolve));
  workerNames.forEach(startWorker);

  async function stop() {
    await Promise.all(workerNames.map(killWorker));
    http.closeAllConnections();
    await new Promise((resolve) => http.close(resolve));
    redis.destroy();
  }
  return { port: (http.address() as AddressInfo).port, stop };
}
