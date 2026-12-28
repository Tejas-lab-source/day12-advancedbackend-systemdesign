// The big "3 / 8" numbers: how many alerts exist, and how many this browser received.
export function countReceived(receivedIds: string[], allIds: Set<string>) {
  const received = new Set(receivedIds).size;
  return { received, total: allIds.size, missed: allIds.size - received };
}

/** Every alert this page knows about: the ones it sent, plus the ones any browser received. */
export function knownAlertIds(...lists: string[][]) {
  return new Set(lists.flat());
}
