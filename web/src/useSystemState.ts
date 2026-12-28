// Asks both servers and the supervisor for their state twice a second.
import { useEffect, useState } from "react";
import { getServerState, getWorkers, type ServerState, type WorkerInfo } from "./api.ts";

export interface SystemState {
  a: ServerState | null; // null = this server does not answer
  b: ServerState | null;
  workers: WorkerInfo[];
}

export function useSystemState() {
  const [state, setState] = useState<SystemState>({ a: null, b: null, workers: [] });

  useEffect(() => {
    let stopped = false;
    async function poll() {
      while (!stopped) {
        const [a, b, workers] = await Promise.all([
          getServerState("server-a").catch(() => null),
          getServerState("server-b").catch(() => null),
          getWorkers().catch(() => []),
        ]);
        if (!stopped) setState({ a, b, workers });
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    void poll();
    return () => {
      stopped = true;
    };
  }, []);

  return state;
}
