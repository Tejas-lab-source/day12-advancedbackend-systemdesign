// One simulated "browser": a WebSocket client that remembers the last stream ID it saw.
import { useCallback, useEffect, useRef, useState } from "react";
import { serverUrls, type Alert, type ServerName } from "./api.ts";

type Message =
  | { type: "hello"; cursor: string }
  | { type: "popup"; alert: Alert }
  | { type: "activity"; alert: Alert; caughtUp: boolean }
  | { type: "gap" };

export function useBrowser(server: ServerName) {
  const [wanted, setWanted] = useState(true); // false after "Disconnect" is clicked
  const [connected, setConnected] = useState(false);
  const [popups, setPopups] = useState<Alert[]>([]);
  const [activity, setActivity] = useState<(Alert & { caughtUp: boolean })[]>([]);
  const [hasGap, setHasGap] = useState(false);
  const cursor = useRef<string | null>(null);

  useEffect(() => {
    if (!wanted) return;
    let socket: WebSocket;
    let retry: number | undefined;
    let closedByUs = false;

    function open() {
      const url = new URL("/ws", serverUrls[server].replace("http", "ws"));
      // This is the whole trick: "I already have everything up to this ID."
      if (cursor.current) url.searchParams.set("after", cursor.current);
      socket = new WebSocket(url);
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data) as Message;
        if (message.type === "hello") {
          cursor.current = message.cursor;
          setConnected(true);
        } else if (message.type === "popup") {
          setPopups((list) => [message.alert, ...list]);
        } else if (message.type === "activity") {
          cursor.current = message.alert.id;
          setActivity((list) => [{ ...message.alert, caughtUp: message.caughtUp }, ...list]);
        } else {
          setHasGap(true);
        }
      };
      socket.onclose = () => {
        setConnected(false);
        if (!closedByUs) retry = window.setTimeout(open, 1000); // the server went away: try again
      };
    }

    open();
    return () => {
      closedByUs = true;
      clearTimeout(retry);
      socket.close();
    };
  }, [server, wanted]);

  const connect = useCallback(() => setWanted(true), []);
  const disconnect = useCallback(() => setWanted(false), []);
  // Clears only the numbers on the page. The cursor stays, so no alert is skipped.
  const clearCounters = useCallback(() => {
    setPopups([]);
    setActivity([]);
  }, []);
  return { server, connected, wanted, popups, activity, hasGap, connect, disconnect, clearCounters };
}

export type Browser = ReturnType<typeof useBrowser>;
