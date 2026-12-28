import express, { type NextFunction, type Request, type Response } from "express";
import type { Config } from "./config.ts";
import type { Log } from "./log.ts";

/** An Express app that accepts browser calls only from our dashboard page. */
export function createHttpApp(config: Config) {
  const app = express();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !config.webOrigins.includes(origin)) {
      res.status(403).json({ error: "This origin is not allowed" });
      return;
    }
    if (origin) res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") res.sendStatus(204);
    else next();
  });
  app.use(express.json({ limit: "10kb" }));
  return app;
}

/** Add this after all routes. Express 5 sends errors from async routes here. */
export function addErrorHandler(app: express.Express, log: Log) {
  app.use((error: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
    const status = error.status ?? 503; // no status = it came from Redis
    log("SERVER", `request failed (${status}): ${error.message || error.name}`);
    res.status(status).json({ error: status === 503 ? "Redis is not available" : "Bad request" });
  });
}
