// One app server: HTTP + WebSocket for browsers on one side, Redis on the other side.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
import { isStreamId, parseNewAlert } from "./alerts.ts";
import { Bridge } from "./bridge.ts";
import { loadConfig, type Env } from "./config.ts";
import { addErrorHandler, createHttpApp } from "./http.ts";
import { Client, Hub } from "./hub.ts";
import { createLogger } from "./log.ts";
import { connectRedis } from "./redis.ts";
import { addToStream, ensureGroup, followStream, lastStreamId, mayHaveGap, readAfter, readStreamState } from "./stream.ts";

export async function startServer(env: Env) {
  const config = loadConfig(env);
  const name = env.SERVER_NAME ?? "server-a";
  const log = createLogger(name);

  // Three connections, because two of the jobs take over their connection (see redis.ts).
  const commands = await connectRedis(config.redisUrl, "command", log);
  const subscriber = await connectRedis(config.redisUrl, "subscriber", log);
  const blocking = await connectRedis(config.redisUrl, "stream-reader", log);

  const hub = new Hub();
  const bridge = new Bridge(commands, subscriber, config, hub, log);
  await ensureGroup(commands, config);

  let stopped = false;
  const startAfter = await lastStreamId(commands, config);
  void followStream(blocking, config, startAfter, (alert) => hub.activity(alert), () => stopped);

  // ---------- HTTP ----------
  const app = createHttpApp(config);

  app.get("/health", async (_req, res) => {
    await commands.ping();
    res.json({ status: "ok", server: name });
  });

  // The same alert goes both ways. Stream first: if we crash in between, the alert is
  // stored and only the pop-up is missing.
  app.post("/api/alerts", async (req, res) => {
    const input = parseNewAlert(req.body);
    if (!input) {
      res.status(400).json({ error: "title (1-100 letters) and severity (info, warning, critical) are required" });
      return;
    }
    const id = await addToStream(commands, config, { ...input, server: name });
    log("STREAM", `XADD "${input.title}" stored with ID ${id}`);
    const alert = { id, ...input, server: name };
    await bridge.shout(alert);
    res.status(201).json(alert);
  });

  app.post("/api/bridge", async (req, res) => {
    await bridge.setEnabled(req.body?.enabled === true);
    res.json({ enabled: bridge.enabled });
  });

  app.post("/api/trim", async (_req, res) => {
    const removed = await commands.xTrim(config.stream, "MAXLEN", 10);
    log("STREAM", `XTRIM MAXLEN 10 removed ${removed} old entries`);
    res.json({ removed });
  });

  app.get("/api/state", async (_req, res) => {
    const [stream, listening] = await Promise.all([
      readStreamState(commands, config),
      commands.pubSubNumSub([config.channel]),
    ]);
    res.json({
      server: name,
      bridgeEnabled: bridge.enabled,
      listeningServers: listening[config.channel] ?? 0,
      stream,
    });
  });
  addErrorHandler(app, log);

  // ---------- WebSocket ----------
  const http = createServer(app);
  const sockets = new WebSocketServer({
    server: http,
    path: "/ws",
    verifyClient: ({ origin }: { origin?: string }) => !origin || config.webOrigins.includes(origin),
  });

  async function onConnect(socket: WebSocket, requestedCursor: string | null) {
    // A returning browser tells us the last stream ID it saw. A new one starts at the end.
    const isReturning = requestedCursor !== null && isStreamId(requestedCursor);
    const client = new Client(socket, isReturning ? requestedCursor : await lastStreamId(commands, config));

    hub.clients.add(client); // from here on, live entries wait inside the client
    socket.on("close", () => {
      hub.clients.delete(client);
      log("WS", `browser disconnected (${hub.clients.size} left)`);
      void bridge.sync();
    });
    if (socket.readyState !== socket.OPEN) hub.clients.delete(client); // it left while we waited
    log("WS", `browser connected${isReturning ? `, last saw ${client.cursor}` : ""}`);
    await bridge.sync();
    client.send({ type: "hello", server: name, cursor: client.cursor });

    if (isReturning) {
      if (await mayHaveGap(commands, config, client.cursor)) client.send({ type: "gap" });
      let total = 0;
      for (;;) {
        const missed = await readAfter(commands, config, client.cursor);
        if (missed.length === 0) break;
        for (const alert of missed) client.sendActivity(alert, true);
        total += missed.length;
      }
      log("STREAM", `catch-up: sent ${total} missed alert(s) to the returning browser`);
    }
    client.finishCatchUp();
  }

  sockets.on("connection", (socket, request) => {
    const cursor = new URL(request.url ?? "/", "http://localhost").searchParams.get("after");
    socket.on("error", () => socket.terminate());
    onConnect(socket, cursor).catch((error: Error) => {
      log("WS", `could not serve a browser: ${error.message}`);
      socket.close(1011, "try again"); // the browser reconnects with its cursor
    });
  });

  const port = Number(env.PORT ?? 4001);
  await new Promise<void>((resolve) => http.listen(port, resolve));
  const actualPort = (http.address() as AddressInfo).port;
  log("SERVER", `ready on port ${actualPort}`);

  async function stop() {
    stopped = true;
    for (const socket of sockets.clients) socket.terminate();
    http.closeAllConnections();
    await new Promise((resolve) => http.close(resolve));
    for (const connection of [blocking, subscriber, commands]) connection.destroy();
  }
  return { port: actualPort, stop };
}
