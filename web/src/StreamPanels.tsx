import { controlWorker, trimStream, type StreamState, type WorkerInfo } from "./api.ts";

/** One card per consumer: alive or dead, and how many messages are pending under its name. */
export function WorkerCard({ worker, stream }: { worker: WorkerInfo; stream: StreamState }) {
  const count = stream.pendingPerConsumer[worker.name] ?? 0;
  const message = stream.pending.find((p) => p.consumer === worker.name);
  const title = stream.activity.find((a) => a.id === message?.id)?.title;
  const idlePercent = message ? Math.min(100, (message.idleMs / stream.claimIdleMs) * 100) : 0;

  return (
    <section className={`panel worker ${worker.alive ? "" : "dead"}`}>
      <header>
        <h2>{worker.name}</h2>
        <span className={`status ${worker.alive ? "good" : "bad"}`}>{worker.alive ? "● Alive" : "✖ Killed"}</span>
        <button onClick={() => void controlWorker(worker.name, worker.alive ? "kill" : "start")}>
          {worker.alive ? "Kill" : "Start"}
        </button>
      </header>
      <p className="score">
        <span className="big">{count}</span>
        <span className="muted">pending</span>
      </p>
      {message ? (
        <>
          <p>
            {worker.alive ? "Processing" : "Left behind"}: <strong>{title ?? message.id}</strong>
            {message.deliveries > 1 && <span className="tag">delivery {message.deliveries}</span>}
          </p>
          <div className="bar">
            <div style={{ width: `${idlePercent}%` }} />
          </div>
          <p className="muted">
            Idle {(message.idleMs / 1000).toFixed(1)} s. Others may claim it at {stream.claimIdleMs / 1000} s.
          </p>
        </>
      ) : (
        <p className="muted">{worker.alive ? "Waiting for messages" : "Nothing was left behind"}</p>
      )}
    </section>
  );
}

export function ActivityTable({ stream }: { stream: StreamState }) {
  return (
    <section className="panel activity">
      <header>
        <h2>Activity stream</h2>
        <span className="muted">
          {stream.length} stored (limit about {stream.maxLen}) · {stream.pendingTotal} pending · {stream.waiting} waiting
        </span>
        <button onClick={() => void trimStream()}>Trim to newest 10</button>
      </header>
      <table>
        <thead>
          <tr>
            <th>Stream entry ID</th>
            <th>Alert</th>
            <th>From</th>
            <th>Consumer group</th>
          </tr>
        </thead>
        <tbody>
          {stream.activity.slice(0, 6).map((entry) => (
            <tr key={entry.id}>
              <td className="mono">{entry.id}</td>
              <td>
                <span className={`dot ${entry.severity}`} />
                {entry.title}
              </td>
              <td>{entry.server}</td>
              <td>{describe(entry, stream)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function describe(entry: StreamState["activity"][number], stream: StreamState) {
  const { done } = entry;
  if (done) {
    return (
      <>
        <span className="good">✔ {done.worker}</span>
        {done.deliveries > 1 && <span className="tag">delivery {done.deliveries}</span>}
      </>
    );
  }
  const pending = stream.pending.find((p) => p.id === entry.id);
  return pending ? <span className="warn">pending: {pending.consumer}</span> : <span className="muted">waiting</span>;
}
