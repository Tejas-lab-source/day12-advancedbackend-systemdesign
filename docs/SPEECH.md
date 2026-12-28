# Speech

Word count: 228 words

Imagine an alert says your payment failed. But your phone was offline at that moment. Is the alert waiting for you, or is it gone?

It depends on how the server sent it. Redis gives us two ways.

Pub/Sub is like a teacher shouting in a classroom. If you are in the room, you hear it. If you are outside, you miss it. A stream is like the class WhatsApp group. You come back later, and you read what you missed.

My project sends every alert both ways. There are two servers, with one browser on each. I send an alert on server A, and it pops up on browser B too. If I turn off the Pub/Sub bridge, browser B gets no pop-up.

Now browser B goes offline, and I send five alerts. When it comes back, Pub/Sub has lost all five. The stream delivers all five.

Next, I kill a worker in the middle of its job. Its message is not lost. Redis still shows it as pending. After six seconds, the other worker claims it and finishes it.

With more servers, each one listens to Redis, so a user can connect to any of them. But a stream uses memory, so I trim the old entries.

What I learned is simple. Use Pub/Sub for right now. Use streams when the message must wait for you.

## 30-second version

Word count: 79 words

If your phone is offline when an alert is sent, is the alert gone?

With Redis Pub/Sub, yes. It is like a shout in a classroom. With Redis Streams, no. It is like a group chat you can read later.

Here, browser B goes offline and I send five alerts. Pub/Sub lost all five. The stream delivered all five.

And when I kill a worker during its job, another worker finishes it.

Pub/Sub is for right now. Streams remember.
