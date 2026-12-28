# Redis Pub/Sub and Streams, from zero

## 1. The problem

You are in a classroom. The teacher shouts: "The exam moved to Monday!"

- If you are in the room, you know it at once.
- If you are outside, you never hear it. Nobody repeats it.

Now the teacher also writes it in the class WhatsApp group. You open the group later, and you read everything you missed.

An alert system needs both. People who are online want the alert **now**. People who were offline want to **catch up**.

There is a second problem. On Day 1, I had one server with WebSockets. A **WebSocket** is a connection that stays open, so the server can send data to the browser at any time. But each connection belongs to one server. If you are connected to server B, and the alert is created on server A, server A cannot reach you. It does not have your connection.

## 2. The simple idea

- **Redis** is a fast data store that keeps its data in memory. Many servers can share it.
- **Pub/Sub** is the shout. Redis passes a message to everyone who is listening now, and keeps nothing.
- A **Stream** is the group chat. Redis stores every message with an ID, and readers can come back later.
- We use Pub/Sub for pop-ups, and a Stream for the history.

## 3. How it works, step by step

### Pub/Sub: fire-and-forget

**Publish** means send. **Subscribe** means listen. A **channel** is a named place to send to.

1. Server A and server B run `SUBSCRIBE alerts:live`.
2. Server A runs `PUBLISH alerts:live "..."`.
3. Redis copies the message to every connected subscriber. Sending one message to many receivers is called **fan-out**.
4. Redis forgets the message.

This is called **fire-and-forget**. There is no storage, no retry and no confirmation from the receiver. The delivery is **at-most-once**: you get it one time or zero times.

### Streams: stored messages

A **stream** is a list where you only add at the end. One item is called an **entry**.

`XADD alerts:stream * title "Disk full"` adds an entry. The `*` asks Redis to create the ID.

An ID looks like `1798490704068-0`:

- The first part is the time in milliseconds.
- The second part is a counter, for entries created in the same millisecond.
- A new ID is always larger than all earlier ones. So "everything after this ID" is a clear question, and it is all we need to catch up.

There are two ways to read a stream:

| Way | Commands | Who gets an entry | We use it for |
|---|---|---|---|
| Plain read | `XRANGE`, `XREAD` | **Every** reader gets every entry | Browsers catching up |
| Consumer group | `XREADGROUP`, `XACK` | **One** consumer in the group gets each entry | Workers sharing the work |

### Consumer groups

A **consumer** is a program that reads and processes messages. A **consumer group** is a team of them. Redis gives each new entry to one member of the team.

1. A worker asks with `XREADGROUP ... >`. The `>` means "an entry that nobody in the group has received yet".
2. Redis gives it an entry. Redis also writes the entry into the **pending entries list** (PEL). This list says: this worker received this entry, but has not confirmed it.
3. The worker does the job.
4. The worker sends `XACK`. **Acknowledge** means "I am done". Redis removes the entry from the pending list. The entry itself stays in the stream.

If the worker dies before step 4, the entry stays pending. Another worker runs `XAUTOCLAIM`. It means: "give me entries that have been pending for longer than this time".

### The whole picture

```mermaid
sequenceDiagram
  participant BB as Browser B
  participant SB as Server B
  participant R as Redis
  participant SA as Server A
  participant W1 as worker-1
  participant W2 as worker-2

  BB->>SB: connect
  SB->>R: SUBSCRIBE alerts:live
  SA->>R: XADD (store it)
  SA->>R: PUBLISH (shout it)
  R-->>SB: message
  SB-->>BB: pop-up
  R-->>W1: entry (now pending for worker-1)
  W1->>R: XACK (done)

  Note over BB,SB: Browser B goes offline
  SA->>R: XADD + PUBLISH, 5 times
  Note over R: Pub/Sub: B is not listening, lost.<br/>Stream: stored.
  BB->>SB: connect, "my last ID was X"
  SB->>R: XRANGE from after X
  R-->>SB: 5 entries
  SB-->>BB: caught up

  SA->>R: XADD
  R-->>W1: entry (pending for worker-1)
  Note over W1: killed
  Note over R: 6 seconds without XACK
  W2->>R: XAUTOCLAIM
  R-->>W2: same entry, delivery 2
  W2->>R: XACK (done)
```

## 4. How our code does it

**One alert, two ways** (`server/src/server.ts`). The stream comes first. If the server crashes between the two lines, the alert is stored and only the pop-up is missing.

```ts
const id = await addToStream(commands, config, { ...input, server: name });
const alert = { id, ...input, server: name };
await bridge.shout(alert);
```

**The bridge** (`server/src/bridge.ts`). `PUBLISH` returns how many subscribers got the message at that moment.

```ts
const listeners = await this.commands.publish(this.config.channel, JSON.stringify(alert));
```

A server subscribes only while it has browsers. So when Browser B leaves, server B unsubscribes, and you see the number go from 2 to 1 in the log.

When the bridge is off, the server shows the pop-up only to its own browsers. That is the Day 1 problem.

**Separate connections** (`server/src/redis.ts`). Each server opens three:

- One for normal commands.
- One for subscribing. In the older Redis protocol (RESP2), a subscribed connection may send almost no other commands. The newer one (RESP3) allows it, but a separate connection is still the simple and safe choice.
- One for `XREAD BLOCK`. A blocking read waits for new entries, and everything else on that connection waits too.

**Catching up** (`web/src/useBrowser.ts` and `server/src/server.ts`). The browser remembers the last ID and sends it when it reconnects. The server reads everything after it.

```ts
if (cursor.current) url.searchParams.set("after", cursor.current);
```

New alerts can arrive while old ones are still being sent. `Client` in `server/src/hub.ts` keeps them until the catch-up is finished, and skips IDs it has already sent. So there is no gap and no duplicate.

**The worker** (`server/src/worker.ts`). First look for abandoned messages, then for new ones:

```ts
const job = (await claimAbandoned()) ?? (await readNew());
```

**Saving safely** (`saveResult` in `server/src/worker.ts`). Saving the result and `XACK` happen in one Redis transaction. `NX` means "only if it is not there yet", so doing it twice does no harm. An action that is safe to repeat is called **idempotent**.

**Trimming** (`server/src/stream.ts`). A stream grows for ever if you let it. `MAXLEN ~ 1000` tells Redis to remove the oldest entries.

```ts
TRIM: { strategy: "MAXLEN", strategyModifier: "~", threshold: config.streamMaxLen },
```

The `~` means "about". Redis stores entries in blocks (100 entries by default) and removes only whole blocks. This is cheaper, so the stream may be a little longer than 1000. The button **Trim to newest 10** uses the exact form.

## 5. What happens when things fail

| Failure | Pub/Sub | Streams |
|---|---|---|
| Browser is offline | Alerts are lost | Browser catches up from its last ID |
| Worker is killed during work | Not covered, there is no acknowledgement | Entry stays pending, another worker claims it |
| App server restarts | Its browsers miss pop-ups meanwhile | Its browsers reconnect and catch up |
| Subscriber is too slow | Redis cuts the connection when its buffer is too full (by default 32 MB, or 8 MB for 60 seconds) | Entries wait in the stream |
| Reader is away for too long | Lost | Old entries may be trimmed. We detect this and show a note |
| Redis is down | Nothing works | Nothing works. Our API answers 503 |

**Pending entries can be trimmed too.** By default, trimming does not look at the pending list. If a pending entry is trimmed, its data is gone. `XAUTOCLAIM` then reports the ID as deleted, and our worker writes it to the log. So keep the stream long enough for your slowest worker.

**Claiming gives at-least-once delivery.** Imagine a worker is slow but alive. After 6 seconds, another worker takes its message. Now both do the work. That is why the claim time (6 s) is much longer than the work time (2 s), and why the work must be idempotent.

### What if Redis itself crashes?

Redis works in memory. **Persistence** means also saving to disk. There are two ways:

- **RDB** is a snapshot, a full photo of the data at one moment. It is small and quick to load. After a crash, you lose everything since the last photo.
- **AOF** (append-only file) is a diary. Redis writes every change to it. `appendfsync everysec` flushes the diary to disk once per second. After a power cut, you can lose about one second of changes. `appendfsync always` is safer but slower.

We use both (see `docker-compose.yml`). I tested it: I killed Redis with SIGKILL and started it again, and the stream still had all its entries.

What can still be lost:

- About the last second of writes, if the machine loses power.
- Writes that did not reach the copy yet. With a **replica** (a second Redis that copies the first), copying is asynchronous. If the first one dies, the newest writes may be missing on the second.
- All Pub/Sub messages. They are never saved, so persistence does not help them.

## 6. Many servers, many users

- **More app servers:** each one subscribes to the same channel. A user can connect to any server.
- **Fan-out costs work:** with 50 servers, every `PUBLISH` is copied 50 times, even to servers whose users do not need it. The usual fix is more channels, for example one per team or chat room.
- **Redis Cluster** (data split over many Redis nodes): normal Pub/Sub sends every message to all nodes. Sharded Pub/Sub (`SSUBSCRIBE`, `SPUBLISH`, since Redis 7) keeps a channel on one part of the cluster.
- **One stream is one key, and it lives on one node.** To grow further, split it into several streams, for example by user ID. Order is then only guaranteed inside each stream.
- **More workers:** add consumers to the group. Entries are given out in order, but they may finish in a different order.
- **Memory:** a stream uses RAM. Trim it, and move old history to a database.
- **Poison messages:** a message that crashes every worker comes back again and again. Count the deliveries, and move it to a separate **dead letter** stream after a few tries. We do not do this in the project.

## 7. When to use it, and when not

**Use Pub/Sub** when only "now" matters: live pop-ups, typing signs, online status, "clear your cache" signals.

**Use Streams** when a message must wait for its reader: activity history, background jobs, events between a few services. Best when you already run Redis and the data fits in memory.

**Do not use Pub/Sub alone** for payments, orders, or anything you must not miss.

**Do not use Streams** for months of large history, or when losing one second of data in a crash is not acceptable.

| | Redis Pub/Sub | Redis Streams | Kafka | RabbitMQ (queues) |
|---|---|---|---|---|
| Keeps messages | No | Yes, in memory, until trimmed | Yes, on disk, for a set time or size | Yes, until acknowledged |
| Read old messages again | No | Yes | Yes | No, for normal queues |
| Delivery | At most once | At least once, with a group | At least once by default | At least once, with acks |
| Share work | No | Consumer groups | Consumer groups, by partition | Many consumers on one queue |
| After a consumer crash | Lost | You claim it with `XAUTOCLAIM` | The partition moves to another consumer | Redelivered automatically |
| Special strength | Very simple and fast | History and groups in the Redis you already have | Very large volume, long history, many teams | Smart routing, retries, dead letter queues |
| Extra system to run | No, if you have Redis | No, if you have Redis | Yes | Yes |

A simple rule:

- You have Redis, and the volume is medium: **Redis Streams**.
- You need long history, very high volume, or many teams reading the same events: **Kafka**.
- You need a job queue with routing rules, retries and priorities: **RabbitMQ**.

## 8. Common mistakes and wrong beliefs

- **"PUBLISH returned 2, so two users saw it."** No. Redis passed it to two subscribers. It does not know if they processed it.
- **"Persistence makes Pub/Sub safe."** No. Pub/Sub messages are never stored.
- **"XACK deletes the entry."** No. It only removes it from the pending list. Trimming removes entries.
- **"Redis gives a dead worker's message to another one by itself."** No. A worker must ask for it, with `XAUTOCLAIM` or a similar command.
- **"Streams give exactly-once."** No. A message can be processed twice. Make the work idempotent.
- **"A consumer group sends every message to every worker."** No. Inside one group, each entry goes to one worker. If two teams both need all entries, make two groups.
- **Using `$` in every `XREAD`.** `$` means "only entries from now on". Entries that arrive between two calls are lost. Remember the last ID.
- **Comparing IDs as text.** As text, `5-10` comes before `5-9`. Compare the numbers.
- **A claim time shorter than the work time.** Then healthy workers steal from each other.
- **Never trimming.** The memory grows until Redis is full.

## 9. Interview questions

**1. What is the main difference between Pub/Sub and Streams?**
Pub/Sub delivers to connected subscribers and stores nothing. Streams store entries with IDs, so readers can come back, acknowledge and retry.

**2. A user on server B must see an alert created on server A. How?**
Both servers subscribe to one Redis channel. Server A publishes, server B receives it and sends it over its own WebSocket connections.

**3. Why does a subscriber need its own connection?**
In RESP2, a subscribed connection can run almost no other commands. RESP3 allows it, but a separate connection keeps listening and commands independent.

**4. What does a stream ID tell you?**
The time in milliseconds and a counter. IDs always increase, so a reader only needs its last ID to continue.

**5. A consumer crashes after reading a message. What happens?**
The message stays in the pending entries list under its name. Another consumer uses `XAUTOCLAIM` after an idle time, processes it, and sends `XACK`.

**6. How do you avoid doing the work twice?**
You cannot fully avoid a second delivery. Make the work idempotent. We save the result under the entry ID with `NX`, in the same transaction as `XACK`.

**7. Can Redis Streams lose data?**
Yes. With AOF `everysec`, about one second in a power cut. In a failover, writes that were not copied to the replica. And trimming can remove entries nobody has read.

**8. When would you choose Kafka instead?**
For very high volume, history that is too large for memory, or many separate teams reading the same events. For a smaller system that already has Redis, Streams are simpler to run.

## 10. Read this just before recording

1. Pub/Sub is a shout. Streams are a group chat you can read later.
2. Pub/Sub stores nothing: at most once.
3. Streams store entries. Each entry has an ID: time, then counter.
4. A WebSocket belongs to one server. The Pub/Sub bridge connects the servers.
5. Bridge off: Browser B gets no pop-up. The stream still works, because each server reads it from Redis.
6. Browser B returns with its last ID and gets the 5 missed alerts from the stream.
7. In a consumer group, each entry goes to one worker. It stays pending until `XACK`.
8. A killed worker's message waits. After 6 seconds, the other worker claims it with `XAUTOCLAIM`.
9. A message can be processed twice, so the work must be safe to repeat.
10. Streams live in memory, so trim them. AOF can still lose about one second.
