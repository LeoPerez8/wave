import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { warmUp } from "./warmup.ts";

describe("the warm-up at an isolate's start", () => {
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const realWarn = console.warn;
  afterEach(() => {
    globalThis.fetch = realFetch;
    console.error = realError;
    console.warn = realWarn;
  });

  test("runs the routes a phone's sync calls, every one answered, nothing sent and nothing logged", async () => {
    let sent = 0;
    globalThis.fetch = (() => {
      sent++;
      return Promise.reject(new Error("the warm-up sends nothing"));
    }) as typeof fetch;
    const logged: unknown[] = [];
    console.error = (...line: unknown[]) => logged.push(line);
    console.warn = (...line: unknown[]) => logged.push(line);

    const statuses = await warmUp();

    // The pull, a collaborative playlist's pull (refused: the account isn't in it), invites,
    // Soulseek, the log upload (no content) and two rows pushed to each table, three times over.
    assert.ok(statuses.length >= 18);
    assert.deepEqual(
      statuses.filter((status) => ![200, 204, 403].includes(status)),
      [],
    );
    assert.equal(statuses.filter((status) => status === 403).length, 3);
    assert.equal(sent, 0);
    assert.deepEqual(logged, []);
  });
});
