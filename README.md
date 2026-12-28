# Day 12: Alert & Activity System (Redis Pub/Sub + Streams)

Part of my series **21 Days of Advanced Backend & System Design**.

**Pub/Sub shouts to whoever is listening now. Streams remember, so late listeners can catch up.**

This project sends the same alert both ways and shows the two results side by side:

- **Redis Pub/Sub** carries instant pop-up alerts between two app servers.
- **Redis Streams** keep the activity history. Two workers share the processing, acknowledge each message, and take over from each other after a crash.

All alerts are simulated.

<!-- SCREENSHOT: put your dashboard screenshot here, for example ![Dashboard](docs/dashboard.png) -->
<!-- VIDEO: put your LinkedIn video link here -->
> 📸 Screenshot: _add here_  |  🎥 Video: _add link here_

## Architecture

```mermaid
flowchart LR
  BA["Browser A"] <-- WebSocket --> SA["server-a :4001"]
  BB["Browser B"] <-- WebSocket --> SB["server-b :4002"]

  subgraph Redis
    PS(["Pub/Sub channel<br/>alerts:live<br/>keeps nothing"])
    ST[("Stream<br/>alerts:stream<br/>keeps entries")]
  end

  SA -- "PUBLISH" --> PS
  SB -- "PUBLISH" --> PS
  PS -- "pop-ups" --> SA
  PS -- "pop-ups" --> SB

  SA -- "XADD" --> ST
  SB -- "XADD" --> ST
  ST -- "XREAD / XRANGE" --> SA
  ST -- "XREAD / XRANGE" --> SB

  ST -- "consumer group<br/>activity-workers" --> W1["worker-1"]
  ST --> W2["worker-2"]
  SUP["supervisor :4003"] -. "starts and kills" .-> W1
  SUP -.-> W2
```

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, macOS) or Docker Engine with the Compose plugin (Linux). Start Docker first.

The command is the same on Windows (PowerShell), macOS and Linux:

```bash
docker compose up --build
```

Then open **http://localhost:5173**. The terminal shows the backend logs.

Stop with `Ctrl+C`. To also delete the stored alerts:

```bash
docker compose down -v
```

If a port is already in use, copy `.env.example` to `.env`, change the port there, and run the command again.

## Try the demos

Reload the page to set the counters to zero.

**The multi-server problem (from Day 1)**

1. Click **Send alert from server-a**. The pop-up appears in Browser A and in Browser B.
2. Click **Pub/Sub bridge: ON** to switch it off. Send again. Browser B gets no pop-up, because server-a cannot reach the browsers of server-b.
3. Switch the bridge on again.

The stream still reaches Browser B in step 2. Each server reads the stream from Redis itself, so it does not need the bridge.

**Demo 1: Browser B goes offline.** The counters go back to zero. Browser B disconnects, 5 alerts are sent, Browser B reconnects. Pub/Sub lost all 5. The stream delivers all 5, with a "caught up" label.

**Demo 2: Kill a busy worker.** One alert is sent, and the worker that is processing it is killed with SIGKILL. The message stays pending under the dead worker's name. After 6 seconds without an acknowledgement, the other worker claims it and finishes it.

You can do every step by hand too: **Disconnect**, **Send alert**, **Reconnect**, **Kill** and **Start**.

## Real log lines

From a run of the demos:

```text
[STREAM]     server-a   XADD "Disk 90% full #3" stored with ID 1798490704068-0
[PUBSUB]     server-a   PUBLISH "Disk 90% full #3" -> 1 server(s) listening right now
[STREAM]     server-b   catch-up: sent 5 missed alert(s) to the returning browser
[SUPERVISOR] supervisor SIGKILL worker-2 while it is processing 1798490716063-0
[WORKER]     worker-1   XAUTOCLAIM took 1798490716063-0 from worker-2
[WORKER]     worker-1   done, XACK 1798490716063-0
```

## Tests

The server tests use a real Redis and real worker processes, and they include both failure cases. You need Node.js 22.18 or newer. Start only Redis:

```bash
docker compose up -d redis
```

Run the server tests:

```bash
npm --prefix server ci
```

```bash
npm --prefix server test
```

Run the dashboard test:

```bash
npm --prefix web ci
```

```bash
npm --prefix web test
```

GitHub Actions runs these tests, the type checks, and a start of the full Docker Compose stack.

## Folder structure

```text
docker-compose.yml     Redis, two app servers, the workers and the web page
server/src/
  server.ts            one app server: HTTP and WebSocket
  bridge.ts            Pub/Sub: carries pop-ups between the servers
  stream.ts            Streams: write, read back, trim, inspect
  hub.ts               the browsers connected to this server, and their catch-up
  worker.ts            one consumer: read, process, acknowledge, claim
  supervisor.ts        starts the worker processes and can kill them
  alerts.ts            the alert shape and stream ID helpers
  redis.ts             opens a Redis connection
  config.ts, http.ts, log.ts        settings, Express setup, logging
  *-main.ts            the start files
server/test/           tests, including both failure cases
web/src/
  App.tsx              the page
  useBrowser.ts        one simulated browser, remembers its last stream ID
  useSystemState.ts    asks the servers for their state twice a second
  demos.ts             the two demo buttons
  BrowserPanel.tsx, StreamPanels.tsx     the panels
docs/                  CONCEPT, SPEECH, DEMO, LINKEDIN_POST
```

## Choices

- **node-redis** (`redis` on npm), because the ioredis README recommends it for new projects.
- **Node.js 26 LTS runs the TypeScript files directly**, so the backend needs no build step. `tsc` only checks types.
- **A supervisor process** starts the workers. That way the Kill button is a real SIGKILL of a real process.

## Known limits

- No login. All ports listen on `127.0.0.1` only. Do not put this on the internet as it is.
- One Redis server. If it is down, no alert can be created, and the API answers with status 503.
- Redis flushes its log to disk once per second, so a power cut can lose about the last second of alerts.
- A worker's processing is simulated with a 2 second wait.
- A message that crashes every worker would be claimed again and again. A real system moves it to a "dead letter" stream after a few tries.
- A browser keeps its last stream ID in memory only, so a page reload starts from zero.
- Trimming does not wait for slow readers. The page shows a note if a browser may have missed trimmed alerts.
