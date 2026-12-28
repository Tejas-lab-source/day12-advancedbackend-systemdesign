import assert from "node:assert/strict";
import { test } from "node:test";
import { isAfter, isStreamId, parseNewAlert } from "../src/alerts.ts";

test("stream IDs are compared as numbers, not as text", () => {
  assert.equal(isAfter("5-10", "5-9"), true);
  assert.equal(isAfter("1000-0", "999-5"), true);
  assert.equal(isAfter("5-9", "5-9"), false);
  assert.equal(isAfter("5-0", "5-1"), false);
});

test("only real stream IDs are accepted from a browser", () => {
  assert.equal(isStreamId("1735689600000-0"), true);
  for (const bad of ["", "$", "+", "(5-0", "5", "5-0 COUNT"]) assert.equal(isStreamId(bad), false);
});

test("a new alert needs a title and a known severity", () => {
  assert.deepEqual(parseNewAlert({ title: " Disk full ", severity: "critical" }), {
    title: "Disk full",
    severity: "critical",
  });
  assert.equal(parseNewAlert({ title: "", severity: "info" }), null);
  assert.equal(parseNewAlert({ title: "x", severity: "loud" }), null);
  assert.equal(parseNewAlert(undefined), null);
});
