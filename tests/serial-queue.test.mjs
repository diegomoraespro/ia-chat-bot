import test from "node:test";
import assert from "node:assert/strict";
import { createSerialQueue } from "../lib/serial-queue.mjs";

test("serial queue processes tasks in order without overlapping them", async () => {
  const queue = createSerialQueue();
  const events = [];
  let releaseFirst;
  let signalFirstStarted;
  const firstStarted = new Promise((resolve) => {
    signalFirstStarted = resolve;
  });
  const firstGate = new Promise((resolve) => {
    releaseFirst = resolve;
  });

  const first = queue.enqueue(async () => {
    events.push("first-start");
    signalFirstStarted();
    await firstGate;
    events.push("first-end");
  });
  const second = queue.enqueue(async () => {
    events.push("second");
  });

  await firstStarted;
  assert.deepEqual(events, ["first-start"]);
  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(events, ["first-start", "first-end", "second"]);
});

test("serial queue continues after a task rejects", async () => {
  const queue = createSerialQueue();
  const events = [];
  const failed = queue.enqueue(async () => {
    events.push("failed");
    throw new Error("request failed");
  });
  const next = queue.enqueue(async () => {
    events.push("next");
  });

  await assert.rejects(failed, /request failed/);
  await next;
  assert.deepEqual(events, ["failed", "next"]);
});
