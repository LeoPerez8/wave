/** When the taste profile is derived again from the play history (`TasteProfile.ts`, #2632). */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const harness = {
  derived: 0,
  LibraryStore: Context.Reference<object>("tasteProfileEdits/store", { defaultValue: () => ({}) }),
};
Object.assign(globalThis, { tasteProfileEditsTest: harness });

const modules = ["./TasteProfile.ts", "../library/libraryChanges.ts"].map((path) =>
  import.meta.resolve(path),
);
const derive = `() => Effect.sync(() => ({ number: ++globalThis.tasteProfileEditsTest.derived }))`;
const [{ layer, latestTasteProfile, tasteProfileForBatch }, { publishLibraryChange }] =
  await loadWithStubs<
    [typeof import("./TasteProfile.ts"), typeof import("../library/libraryChanges.ts")]
  >(
    modules as never,
    stubImports(
      modules,
      /^(effect\/|@wave\/core$|\.\/liveTaste$|@\/lib\/stepped$|@\/library\/(libraryChanges|backgroundReads)$)/,
      {
        "@/library/LibraryStore": { LibraryStore: "globalThis.tasteProfileEditsTest.LibraryStore" },
        "@/lib/recommendationWork": { recommendationTurnEffect: "Effect.void" },
        "./tasteDerivation": { deriveTaste: derive, deriveTasteFromLibrary: derive },
        "./PlayHistory": { onPlayEnded: "() => () => {}" },
      },
    ),
  );
const running = Effect.runFork(Layer.launch(layer as Layer.Layer<never>));
after(() => Effect.runPromise(Fiber.interrupt(running)));
const forBatch = () => Effect.runPromise(tasteProfileForBatch(null) as Effect.Effect<unknown>);

test("only an edit of the history puts the profile out of date, and the next batch gets a new one", async () => {
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(await forBatch(), null, "a batch doesn't wait for a cold profile");
  for (const [at, edited] of (
    ["any", { removed: true, plays: [1] }, { removed: false, plays: [1] }] as const
  ).entries()) {
    publishLibraryChange({ kind: "plays", edited });
    assert.equal(latestTasteProfile(), null);
    assert.deepEqual(await forBatch(), { number: at + 1 });
  }
  // A play ending, and a song given its video: no play left or came back.
  publishLibraryChange({ kind: "plays", burst: true });
  publishLibraryChange({ kind: "plays" });
  assert.deepEqual(latestTasteProfile(), { number: 3 });
  assert.deepEqual(await forBatch(), { number: 3 });
});
