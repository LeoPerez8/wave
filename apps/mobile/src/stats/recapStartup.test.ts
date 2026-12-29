import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { recapStartup } from "./recapStartup.ts";

test("a transient startup failure recovers without a screen and starts just one observer", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  let observers = 0;
  const start = recapStartup(async () => {
    if (++attempts === 1) throw new Error("store unavailable");
    observers++;
  });
  const first = start();
  const second = start();
  await setImmediate();
  assert.equal(attempts, 1);
  t.mock.timers.tick(60_000);
  await Promise.all([first, second]);
  await start();
  assert.equal(observers, 1);
});

test("a persistent startup failure stops retrying and reaches the service logger", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  const start = recapStartup(async () => {
    attempts++;
    throw new Error("store unavailable");
  });
  const failed = assert.rejects(start(), /store unavailable/);
  for (let i = 0; i < 3; i++) {
    await setImmediate();
    t.mock.timers.tick(60_000);
  }
  await failed;
  assert.equal(attempts, 4);
});
