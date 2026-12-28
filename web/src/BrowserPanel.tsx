import type { Alert } from "./api.ts";
import { countReceived } from "./score.ts";
import type { Browser } from "./useBrowser.ts";

interface Props {
  title: string;
  port: string;
  browser: Browser;
  allIds: Set<string>;
  onSend: () => void;
}

export function BrowserPanel({ title, port, browser, allIds, onSend }: Props) {
  const { server, connected, wanted, popups, activity } = browser;
  const newest = popups[0];
  return (
    <section className={`panel browser ${connected ? "" : "offline"}`}>
      <header>
        <h2>{title}</h2>
        <span className="muted">
          {server} :{port}
        </span>
        <span className={`status ${connected ? "good" : "bad"}`}>{connected ? "● Connected" : "○ Offline"}</span>
        <button onClick={onSend}>Send alert from {server}</button>
        <button onClick={wanted ? browser.disconnect : browser.connect}>{wanted ? "Disconnect" : "Reconnect"}</button>
      </header>

      <div className="toast-slot">
        {newest && connected ? (
          // The key restarts the animation for every new pop-up.
          <div className={`toast ${newest.severity}`} key={newest.id}>
            🔔 <strong>{newest.title}</strong> created on {newest.server}
          </div>
        ) : null}
      </div>

      <div className="lanes">
        <Lane kind="pubsub" name="Pub/Sub" hint="instant pop-ups" alerts={popups} allIds={allIds} offline={!connected} />
        <Lane
          kind="stream"
          name="Streams"
          hint={browser.hasGap ? "some old entries were trimmed" : "activity history"}
          alerts={activity}
          allIds={allIds}
          offline={!connected}
        />
      </div>
    </section>
  );
}

interface LaneProps {
  kind: "pubsub" | "stream";
  name: string;
  hint: string;
  alerts: (Alert & { caughtUp?: boolean })[];
  allIds: Set<string>;
  offline: boolean;
}

function Lane({ kind, name, hint, alerts, allIds, offline }: LaneProps) {
  const { received, total, missed } = countReceived(alerts.map((a) => a.id), allIds);
  // While offline, a missing stream entry is not lost: it waits in Redis for the reconnect.
  const waiting = kind === "stream" && offline && missed > 0;
  return (
    <div className={`lane ${kind}`}>
      <h3>
        {name} <span className="muted">{hint}</span>
      </h3>
      <p className="score">
        <span className="big">
          {received} / {total}
        </span>
        {waiting ? (
          <span className="verdict warn">{missed} waiting in Redis</span>
        ) : (
          <span className={`verdict ${missed > 0 ? "bad" : "good"}`}>
            {missed > 0 ? `${missed} missed` : total > 0 ? "all received" : "no alerts yet"}
          </span>
        )}
      </p>
      <ul>
        {alerts.slice(0, 5).map((alert) => (
          <li key={alert.id}>
            <span className={`dot ${alert.severity}`} />
            {alert.title}
            {alert.caughtUp && <span className="tag">caught up</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
