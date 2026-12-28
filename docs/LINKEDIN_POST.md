🚀 Day 12/21 (Advanced Backend & System Design) — Redis Pub/Sub + Streams → Alert & Activity System

Problem:
On Day 1, my WebSocket alerts worked on one server only. With two servers, server A cannot reach the users of server B. And a user who is offline misses the alert.

Server A → alert → Browser A ✅
Server A → alert → Browser B (on server B) ❌
Browser offline → alert → gone ❌

The concept:
1. Pub/Sub is a shout. Everyone listening now hears it. Redis stores nothing.
2. Streams are like a group chat. Every message is stored with an ID, so you can come back and read what you missed.
3. Pub/Sub connects the servers: server A publishes, server B receives and shows the pop-up.
4. In a consumer group, each message goes to one worker. It stays pending until the worker confirms it.
5. If a worker dies, another worker claims its pending message.

Definitions:
Fan-out → one message sent to many receivers
XACK → "I finished this message"
XAUTOCLAIM → take over a message that waited too long
Trimming → remove old entries, because a stream uses memory

The Project:
Two app servers, two browsers, two workers and one Redis. Every alert (simulated) goes both ways, side by side.

Failure test 1: Browser B goes offline, I send 5 alerts, it comes back.
Pub/Sub: 0 of 5. Streams: 5 of 5.

Failure test 2: I kill a worker in the middle of its job. The other worker claims the message after 6 seconds and finishes it.

Real log lines:
[PUBSUB] server-a PUBLISH "Disk 90% full #3" -> 1 server(s) listening right now
[STREAM] server-b catch-up: sent 5 missed alert(s) to the returning browser
[SUPERVISOR] supervisor SIGKILL worker-2 while it is processing 1798490716063-0
[WORKER] worker-1 XAUTOCLAIM took 1798490716063-0 from worker-2
[WORKER] worker-1 done, XACK 1798490716063-0

Streams are not magic: a message can be processed twice, so the work must be safe to repeat.

Built with Node.js, TypeScript, React, Redis and Docker.

💼 Open to Backend & Distributed Systems opportunities

Code -> https://github.com/Tejas-lab-source/day12-advancedbackend-systemdesign

#Redis #SystemDesign #BackendDevelopment #DistributedSystems #NodeJS #21DaysOfSystemDesign
