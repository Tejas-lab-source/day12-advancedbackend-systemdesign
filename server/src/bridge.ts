// The Pub/Sub bridge: it carries pop-up alerts from one app server to all the others.
import type { Alert } from "./alerts.ts";
import type { Config } from "./config.ts";
import type { Hub } from "./hub.ts";
import type { Log } from "./log.ts";
import type { Redis } from "./redis.ts";

export class Bridge {
  enabled = true;
  private subscribed = false;
  private lastSync = Promise.resolve();
  private commands: Redis;
  private subscriber: Redis; // its own connection: a subscribed connection only listens
  private config: Config;
  private hub: Hub;
  private log: Log;

  constructor(commands: Redis, subscriber: Redis, config: Config, hub: Hub, log: Log) {
    this.commands = commands;
    this.subscriber = subscriber;
    this.config = config;
    this.hub = hub;
    this.log = log;
  }

  /** Sends one pop-up alert to everyone who is listening right now. */
  async shout(alert: Alert) {
    if (!this.enabled) {
      const count = this.hub.popup(alert);
      this.log("PUBSUB", `bridge OFF: "${alert.title}" shown to ${count} local browser(s) only`);
      return;
    }
    // Our own browsers also get it through the subscription, so there is only one path.
    const listeners = await this.commands.publish(this.config.channel, JSON.stringify(alert));
    this.log("PUBSUB", `PUBLISH "${alert.title}" -> ${listeners} server(s) listening right now`);
  }

  async setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.log("PUBSUB", `bridge switched ${enabled ? "ON" : "OFF"}`);
    await this.sync();
  }

  /**
   * Subscribes when it is useful, and unsubscribes when it is not: a server with no browsers
   * has nobody to show alerts to. Calls run one after another, so quick connects and
   * disconnects cannot overlap.
   */
  sync() {
    this.lastSync = this.lastSync.then(() => this.applySubscription()).catch((error: Error) => {
      this.log("PUBSUB", `could not change the subscription: ${error.message}`);
    });
    return this.lastSync;
  }

  private async applySubscription() {
    const wanted = this.enabled && this.hub.clients.size > 0;
    if (wanted === this.subscribed) return;
    const { channel } = this.config;
    if (wanted) {
      await this.subscriber.subscribe(channel, (text) => {
        const alert = JSON.parse(text) as Alert;
        const count = this.hub.popup(alert);
        this.log("PUBSUB", `heard "${alert.title}" from ${alert.server} -> ${count} browser(s)`);
      });
    } else {
      await this.subscriber.unsubscribe(channel);
    }
    this.subscribed = wanted;
    this.log("PUBSUB", `${wanted ? "SUBSCRIBE" : "UNSUBSCRIBE"} ${channel}`);
  }
}
