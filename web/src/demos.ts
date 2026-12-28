// The two failure demos. They only press the same buttons that you can press by hand.
import { controlWorker, getServerState, getWorkers, killBusyWorker, sendAlert, type Alert } from "./api.ts";
import type { Browser } from "./useBrowser.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Say = (text: string) => void;

export async function offlineDemo(browserB: Browser, clearCounters: () => void, onSent: (alert: Alert) => void, say: Say) {
  clearCounters(); // start from 0, so the result is easy to read
  say("Browser B goes offline.");
  browserB.disconnect();
  await sleep(2000);
  for (let i = 1; i <= 5; i++) {
    onSent(await sendAlert("server-a"));
    say(`Browser B is offline. Sent ${i} of 5 alerts from server A.`);
    await sleep(700);
  }
  await sleep(1500);
  say("Browser B comes back and says: this is the last stream ID I saw.");
  browserB.connect();
  await sleep(2000);
  say("Look at Browser B: Pub/Sub lost the 5 alerts. The stream delivered them.");
}

export async function crashDemo(onSent: (alert: Alert) => void, say: Say) {
  for (const worker of await getWorkers()) {
    if (!worker.alive) await controlWorker(worker.name, "start");
  }
  say("Both workers are alive. Sending one alert.");
  await sleep(1500);
  onSent(await sendAlert("server-a"));
  const { worker, messageId } = await killBusyWorker();
  say(`${worker} was killed in the middle of its work. Its message is still pending in Redis.`);

  for (let i = 0; i < 120; i++) {
    await sleep(250);
    const { stream } = await getServerState("server-a");
    const claimed = stream.pending.find((p) => p.id === messageId && p.consumer !== worker);
    if (claimed) say(`${claimed.consumer} claimed the message of ${worker} and is processing it again.`);
    const done = stream.activity.find((a) => a.id === messageId)?.done;
    if (done) {
      say(`${done.worker} finished the message that ${worker} left behind. Nothing was lost.`);
      return;
    }
  }
  throw new Error("The message was not claimed within 30 seconds");
}
