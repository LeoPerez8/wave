/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { EMPTY_QUEUE, reduceQueue, type QueueCommand, type QueueState } from "@wave/core";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

const harness = {
  state: EMPTY_QUEUE,
  covers: "",
  dispatch(command: QueueCommand): void {
    harness.state = reduceQueue(harness.state, command).state;
  },
};
Object.assign(globalThis, { __queueRemovalTest: harness });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const actionsUrl = import.meta.resolve("./actions.ts");
const [{ removeQueueEntries }, { currentToast, runToastAction }] = await loadWithStubs<
  [typeof import("./actions.ts"), typeof import("../overlay/toast.ts")]
>([actionsUrl, import.meta.resolve("../overlay/toast.ts")], {
  ...stubImports([actionsUrl], /^(@wave\/|effect\/|@\/overlay\/undoToast)/, {
    "@/library/runtime": { appRuntime: "{ runPromise: (work) => Effect.runPromise(work) }" },
    "./Queue": {
      Queue: `Effect.succeed({
        dispatch: (command) => Effect.sync(() => globalThis.__queueRemovalTest.dispatch(command)),
      })`,
      queueState: "{ get: () => globalThis.__queueRemovalTest.state }",
    },
  }),
  "@/nowPlaying/removedCovers": stubModule(`
    import { showUndoToast } from "@/overlay/undoToast";
    export const coversOf = (entries) => entries.map(({ trackId }) => trackId).join(" ");
    export const showRemoved = (text, _keys, covers, undo) => {
      globalThis.__queueRemovalTest.covers = covers;
      void showUndoToast(text, undo);
    };
  `),
  "@/overlay/alert": stubModule(`export const showError = async () => {};`),
  "@/localisation/localisation": stubModule(
    `import { catalogueOf } from ${core};
     export const currentLocalisation = () => ({ language: "pt-BR", strings: catalogueOf("pt-BR") });`,
  ),
});

const songs = (state: QueueState): string => state.entries.map(({ trackId }) => trackId).join(" ");
const keysOf = (trackIds: string): string[] =>
  harness.state.entries.flatMap(({ key, trackId }) =>
    trackIds.split(" ").includes(trackId) ? [key] : [],
  );
/** Taps Undo on the toast showing, and lets what it starts run. */
const undo = async (): Promise<void> => {
  runToastAction(currentToast.get()!.id);
  await new Promise((resolve) => setImmediate(resolve));
};

beforeEach(() => {
  currentToast.set(null);
  harness.state = EMPTY_QUEUE;
  harness.dispatch({
    type: "play",
    trackIds: ["a", "b", "c", "d"],
    context: { kind: "songs", id: null },
  });
});

test("a song removed from Up Next says so, and Undo puts it back", async () => {
  await removeQueueEntries(keysOf("b"));
  assert.equal(songs(harness.state), "a c d");
  assert.equal(currentToast.get()?.text, "Removida da fila");
  assert.equal(currentToast.get()?.action?.label, "Desfazer");
  assert.equal(harness.covers, "b", "its cover was read before it left");
  await undo();
  assert.equal(songs(harness.state), "a b c d");
});

test("songs removed together get one toast that counts them, the playing one left out", async () => {
  await removeQueueEntries(keysOf("a b d"));
  assert.equal(songs(harness.state), "a c");
  assert.equal(currentToast.get()?.text, "2 músicas removidas da fila");
  await undo();
  assert.equal(songs(harness.state), "a b c d");
});

test("a second tap on the same song's × leaves its Undo working", async () => {
  const keys = keysOf("b");
  await Promise.all([removeQueueEntries(keys), removeQueueEntries(keys)]);
  await removeQueueEntries(keys);
  await undo();
  assert.equal(songs(harness.state), "a b c d");
});

test("nothing removed shows no toast", async () => {
  await removeQueueEntries(keysOf("a"));
  assert.equal(currentToast.get(), null);
});
