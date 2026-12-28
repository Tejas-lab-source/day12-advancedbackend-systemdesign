// The WebSocket clients ("browsers") connected to THIS server only.
// One server can never reach the clients of another server directly. That is the Day 1 problem.
import type { WebSocket } from "ws";
import { isAfter, type Alert } from "./alerts.ts";

export type ServerMessage =
  | { type: "hello"; server: string; cursor: string } // the client's starting place in the stream
  | { type: "popup"; alert: Alert } // came through Pub/Sub
  | { type: "activity"; alert: Alert; caughtUp: boolean } // came from the stream
  | { type: "gap" }; // trimming may have removed something this client missed

export class Client {
  private catchingUp = true;
  private arrivedMeanwhile: Alert[] = [];
  private socket: WebSocket;
  cursor: string; // the last stream ID sent to this client

  constructor(socket: WebSocket, cursor: string) {
    this.socket = socket;
    this.cursor = cursor;
  }

  send(message: ServerMessage) {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(JSON.stringify(message));
  }

  sendActivity(alert: Alert, caughtUp: boolean) {
    if (!isAfter(alert.id, this.cursor)) return; // already sent
    this.cursor = alert.id;
    this.send({ type: "activity", alert, caughtUp });
  }

  /** A new stream entry. While old entries are still being sent, it must wait its turn. */
  onLiveActivity(alert: Alert) {
    if (this.catchingUp) this.arrivedMeanwhile.push(alert);
    else this.sendActivity(alert, false);
  }

  finishCatchUp() {
    this.catchingUp = false;
    for (const alert of this.arrivedMeanwhile) this.sendActivity(alert, false);
    this.arrivedMeanwhile = [];
  }
}

export class Hub {
  readonly clients = new Set<Client>();

  /** Sends a pop-up to every local client. Returns how many there were. */
  popup(alert: Alert) {
    for (const client of this.clients) client.send({ type: "popup", alert });
    return this.clients.size;
  }

  activity(alert: Alert) {
    for (const client of this.clients) client.onLiveActivity(alert);
  }
}
