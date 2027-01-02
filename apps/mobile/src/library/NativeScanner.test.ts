/** When the native scan is said to start: the log counts reading files from there (#3444). */
import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import { runTestPromise } from "../lib/steppedTesting.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const events: string[] = [];
Object.assign(globalThis, { __scanner: events });

const [{ NativeScanner, layer }] = await loadWithStubs<[typeof import("./NativeScanner.ts")]>(
  [import.meta.resolve("./NativeScanner.ts")],
  {
    "@/native/waveNative": stubModule(`
      const listeners = {};
      export const WaveNative = {
        addListener(name, listener) {
          listeners[name] = listener;
          return { remove() { delete listeners[name]; } };
        },
        startScan(scanId) {
          globalThis.__scanner.push("native scan");
          setImmediate(() => listeners.onScanComplete({ scanId, cancelled: false }));
          return Promise.resolve();
        },
        cancelScan() {},
      };
    `),
  },
);

test("the native scan is announced once its input is built, right before it starts", async () => {
  await runTestPromise(
    Effect.gen(function* () {
      const scanner = yield* NativeScanner;
      yield* Stream.runDrain(
        scanner.scan(
          ["/Music"],
          [],
          [{ path: "/Music/a.mp3", sizeBytes: 1, modifiedAt: 1 }],
          Effect.sync(() => void events.push("turn")),
          () => events.push("announced"),
        ),
      );
    }).pipe(Effect.provide(layer)),
  );
  assert.ok(events.indexOf("turn") !== -1);
  assert.deepEqual(events.slice(-2), ["announced", "native scan"]);
});
