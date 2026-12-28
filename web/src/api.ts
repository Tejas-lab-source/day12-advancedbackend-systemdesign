// Calls to the two app servers and the worker supervisor.
export type Severity = "info" | "warning" | "critical";
export type ServerName = "server-a" | "server-b";

export interface Alert {
  id: string;
  title: string;
  severity: Severity;
  server: string;
}

export interface StreamState {
  length: number;
  maxLen: number;
  pendingTotal: number;
  waiting: number;
  claimIdleMs: number;
  pendingPerConsumer: Record<string, number>;
  pending: { id: string; consumer: string; idleMs: number; deliveries: number }[];
  activity: (Alert & { done: { worker: string; deliveries: number } | null })[];
}

export interface ServerState {
  bridgeEnabled: boolean;
  listeningServers: number;
  stream: StreamState;
}

export interface WorkerInfo {
  name: string;
  alive: boolean;
}

export const serverUrls: Record<ServerName, string> = {
  "server-a": import.meta.env.VITE_SERVER_A_URL ?? "http://localhost:4001",
  "server-b": import.meta.env.VITE_SERVER_B_URL ?? "http://localhost:4002",
};
const workersUrl: string = import.meta.env.VITE_WORKERS_URL ?? "http://localhost:4003";

async function call<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body === undefined
      ? {}
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data as T;
}

// Simulated alerts. Nothing here comes from a real system.
const samples: [string, Severity][] = [
  ["Payment failed", "critical"],
  ["New login from Pune", "info"],
  ["Disk 90% full", "warning"],
  ["Order shipped", "info"],
  ["API error rate is high", "critical"],
  ["Password changed", "warning"],
];
let nextSample = 0;

export function sendAlert(server: ServerName) {
  const [title, severity] = samples[nextSample++ % samples.length]!;
  return call<Alert>(`${serverUrls[server]}/api/alerts`, { title: `${title} #${nextSample}`, severity });
}

export const getServerState = (server: ServerName) => call<ServerState>(`${serverUrls[server]}/api/state`);
export const getWorkers = () => call<WorkerInfo[]>(`${workersUrl}/workers`);
export const trimStream = () => call(`${serverUrls["server-a"]}/api/trim`, {});
export const setBridge = (enabled: boolean) =>
  Promise.all(Object.values(serverUrls).map((url) => call(`${url}/api/bridge`, { enabled })));
export const controlWorker = (name: string, action: "start" | "kill") =>
  call(`${workersUrl}/workers/${name}/${action}`, {});
export const killBusyWorker = () =>
  call<{ worker: string; messageId: string }>(`${workersUrl}/workers/kill-busy`, {});
