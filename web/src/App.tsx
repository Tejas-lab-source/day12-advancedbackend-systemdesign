import { useState } from "react";
import { sendAlert, serverUrls, setBridge, type Alert, type ServerName } from "./api.ts";
import { BrowserPanel } from "./BrowserPanel.tsx";
import { crashDemo, offlineDemo } from "./demos.ts";
import { knownAlertIds } from "./score.ts";
import { ActivityTable, WorkerCard } from "./StreamPanels.tsx";
import { useBrowser } from "./useBrowser.ts";
import { useSystemState } from "./useSystemState.ts";

const startText = "Send an alert from either server, or start a demo.";

export function App() {
  const browserA = useBrowser("server-a");
  const browserB = useBrowser("server-b");
  const system = useSystemState();
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [caption, setCaption] = useState(startText);
  const [demoRunning, setDemoRunning] = useState(false);

  const allIds = knownAlertIds(
    sentIds,
    ...[browserA, browserB].flatMap((b) => [b.popups.map((a) => a.id), b.activity.map((a) => a.id)]),
  );
  const onSent = (alert: Alert) => setSentIds((ids) => [...ids, alert.id]);
  function clearCounters() {
    setSentIds([]);
    browserA.clearCounters();
    browserB.clearCounters();
  }
  const showError = (error: Error) => setCaption(`Problem: ${error.message}`);
  const send = (server: ServerName) => sendAlert(server).then(onSent).catch(showError);

  async function run(demo: () => Promise<void>) {
    setDemoRunning(true);
    await demo().catch(showError);
    setDemoRunning(false);
  }

  const main = system.a ?? system.b; // both servers read the same stream
  const bridgeOn = Boolean(system.a?.bridgeEnabled && system.b?.bridgeEnabled);

  return (
    <main>
      <header className="top">
        <h1>
          Alert &amp; Activity System <span className="muted">Redis Pub/Sub + Streams</span>
        </h1>
        <span className="tag">Simulated alerts</span>
        <button
          className={`bridge ${bridgeOn ? "on" : "off"}`}
          disabled={!main}
          onClick={() => void setBridge(!bridgeOn).catch(showError)}
        >
          Pub/Sub bridge: {bridgeOn ? "ON" : "OFF"}
        </button>
        <span className="muted">Servers listening: {main?.listeningServers ?? 0}</span>
        <button onClick={toggleTheme}>Light / Dark</button>
      </header>

      <section className="panel demo">
        <button className="primary" disabled={demoRunning} onClick={() => run(() => offlineDemo(browserB, clearCounters, onSent, setCaption))}>
          Demo 1: Browser B goes offline
        </button>
        <button className="primary" disabled={demoRunning} onClick={() => run(() => crashDemo(onSent, setCaption))}>
          Demo 2: Kill a busy worker
        </button>
        <p className="caption" aria-live="polite">
          {main ? caption : "Waiting for the app servers and Redis..."}
        </p>
      </section>

      <div className="browsers">
        <BrowserPanel
          title="Browser A"
          port={new URL(serverUrls["server-a"]).port}
          browser={browserA}
          allIds={allIds}
          onSend={() => void send("server-a")}
        />
        <BrowserPanel
          title="Browser B"
          port={new URL(serverUrls["server-b"]).port}
          browser={browserB}
          allIds={allIds}
          onSend={() => void send("server-b")}
        />
      </div>

      {main && (
        <div className="bottom">
          {system.workers.map((worker) => (
            <WorkerCard key={worker.name} worker={worker} stream={main.stream} />
          ))}
          <ActivityTable stream={main.stream} />
        </div>
      )}
    </main>
  );
}

function toggleTheme() {
  const root = document.documentElement;
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", root.dataset.theme);
}
