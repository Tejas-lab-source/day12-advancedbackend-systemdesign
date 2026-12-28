import assert from "node:assert/strict";
import { test } from "node:test";
import { countReceived, knownAlertIds } from "./score.ts";

test("missed = alerts that exist but never reached this browser", () => {
  const all = knownAlertIds(["1-0", "2-0", "3-0"], ["3-0", "4-0"]);
  assert.deepEqual(countReceived(["1-0"], all), { received: 1, total: 4, missed: 3 });
  assert.deepEqual(countReceived(["1-0", "2-0", "3-0", "4-0"], all), { received: 4, total: 4, missed: 0 });
});
