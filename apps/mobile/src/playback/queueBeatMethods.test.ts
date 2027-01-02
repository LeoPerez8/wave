/** The real queue asks the Library which songs to measure under both of native's beat versions (#3455). */
import assert from "node:assert/strict";
import { test } from "node:test";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import { queueStubs } from "../perf/queueStubs.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const asked = Promise.withResolvers<readonly unknown[]>();
const store = {
  libraryGains: Effect.succeed([]),
  libraryToMeasure: (...args: readonly unknown[]) =>
    Effect.sync(() => {
      asked.resolve(args);
      return [];
    }),
};
(globalThis as Record<string, unknown>)["__queueBeatMethods"] = {
  LibraryStore: Context.Reference("queueBeatMethods/LibraryStore", { defaultValue: () => store }),
};

const base = new URL(".", import.meta.url);
const [queue, player] = await loadWithStubs<
  [typeof import("./Queue.ts"), typeof import("./Player.ts")]
>([new URL("Queue.ts", base).href, new URL("Player.ts", base).href], {
  ...queueStubs,
  "@/lib/backgroundWork": stubModule(
    `export const afterFirstSettled = (_, run) => { run(); return () => {}; };`,
  ),
  "@/native/waveNative": stubModule(`
    const answers = {
      addListener: () => ({ remove() {} }),
      beatMethod: () => 2,
      m4aBeatMethod: () => 3,
      failedBeatEdge: () => "failed",
      libraryMeasurements: async () => [],
    };
    export const WaveNative = new Proxy({}, { get: (_, key) => answers[key] ?? (async () => null) });`),
  "@/native/wavePlayer": stubModule(`
    const answers = {
      addListener: () => ({ remove() {} }),
      getItemIds: async () => ({ keys: [], currentKey: null }),
      savedQueueSource: () => null,
      takeResumed: () => false,
    };
    export const WavePlayer = new Proxy({}, { get: (_, key) => answers[key] ?? (async () => null) });`),
  "@/library/LibraryStore": stubModule(
    `export const LibraryStore = globalThis.__queueBeatMethods.LibraryStore;`,
  ),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });`),
  "./playingSearch": stubModule(`export const searchPlaying = async () => null;`),
  "./savedYtTracks": stubModule(`export const savedYtQueueTracks = () => [];`),
});

test("M4A ends are asked for under their own version", { timeout: 10_000 }, async () => {
  const layer = queue.layer.pipe(Layer.provideMerge(player.layer));
  const runtime = ManagedRuntime.make(layer as unknown as Layer.Layer<unknown>);
  await runtime.runPromise(Effect.void);
  assert.deepEqual(await asked.promise, [2, "failed", false, 3]);
  await runtime.dispose();
});
