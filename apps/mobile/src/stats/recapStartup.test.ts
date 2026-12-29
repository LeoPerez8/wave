import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { recapStartup } from "./recapStartup.ts";

test("a transient startup failure recovers without a screen and starts just one observer", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  let observers = 0;
  const start = recapStartup(
    async () => {
      if (++attempts === 1) throw new Error("store unavailable");
      observers++;
    },
    () => assert.fail("unexpected startup warning"),
  );
  const first = start();
  const second = start();
  await setImmediate();
  assert.equal(attempts, 1);
  t.mock.timers.tick(60_000);
  await Promise.all([first, second]);
  await start();
  assert.equal(observers, 1);
});

test("startup recovers on its own after prolonged failure and stops retrying on success", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  let observers = 0;
  const reports: unknown[] = [];
  const unavailable = new Error("store unavailable");
  const start = recapStartup(
    async () => {
      if (++attempts <= 7) throw unavailable;
      observers++;
    },
    (error) => reports.push(error),
  );
  const ready = start();
  await setImmediate();
  for (const delay of [1000, 5000, 30_000, 60_000, 120_000, 300_000, 300_000]) {
    const before = attempts;
    t.mock.timers.tick(delay - 1);
    await setImmediate();
    assert.equal(attempts, before);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(attempts, before + 1);
  }
  await ready;
  await start();
  t.mock.timers.tick(3_600_000);
  await setImmediate();
  assert.equal(attempts, 8);
  assert.equal(observers, 1);
  assert.deepEqual(reports, [unavailable]);
});
