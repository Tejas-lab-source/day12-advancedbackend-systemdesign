// The shape of one alert, and the two ways it is stored and read back.
export type Severity = "info" | "warning" | "critical";

export interface Alert {
  id: string; // the stream entry ID, for example 1735689600000-0
  title: string;
  severity: Severity;
  server: string; // the app server that created it
}

const severities: string[] = ["info", "warning", "critical"];

export function parseNewAlert(body: unknown): { title: string; severity: Severity } | null {
  const { title, severity } = (body ?? {}) as Record<string, unknown>;
  if (typeof title !== "string" || !title.trim() || title.length > 100) return null;
  if (typeof severity !== "string" || !severities.includes(severity)) return null;
  return { title: title.trim(), severity: severity as Severity };
}

// A stream entry is an ID plus a flat list of text fields.
export function alertFromEntry(entry: { id: string; message: Record<string, string> }): Alert {
  const { title = "", severity = "info", server = "" } = entry.message;
  return { id: entry.id, title, severity: severity as Severity, server };
}

export const isStreamId = (id: string) => /^\d{1,15}-\d{1,15}$/.test(id);

// An ID is "<milliseconds>-<counter>". Compare the parts as numbers, never as text:
// as text, "5-10" would come before "5-9".
export function isAfter(a: string, b: string): boolean {
  const [aMs = 0, aCount = 0] = a.split("-").map(Number);
  const [bMs = 0, bCount = 0] = b.split("-").map(Number);
  return aMs !== bMs ? aMs > bMs : aCount > bCount;
}
