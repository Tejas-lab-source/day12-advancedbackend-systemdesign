import { loadConfig } from "./config.ts";
import { createLogger } from "./log.ts";
import { runWorker } from "./worker.ts";

const name = process.env.WORKER_NAME ?? "worker-1";
process.on("disconnect", () => process.exit()); // the supervisor is gone, so stop too
await runWorker(name, loadConfig(process.env), createLogger(name));
