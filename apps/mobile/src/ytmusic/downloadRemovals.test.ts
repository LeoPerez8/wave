import assert from "node:assert/strict";
import { test } from "node:test";

import { catalogueOf } from "@wave/core";

import type { NativeDownloadJob } from "../native/waveDownloads.ts";
import { createDownloadRemovals, type DownloadRemovalNative } from "./downloadRemovals.ts";

const job = (
  id: string,
  title = id,
  phase: NativeDownloadJob["phase"] = "queued",
): NativeDownloadJob =>
  ({
    id,
    phase,
    generation: 1,
    policy: "youtube-m4a",
    song: { videoId: id, title, artists: ["Artist"], album: null, durationMs: 200_000 },
  }) as unknown as NativeDownloadJob;

const setUp = (native: Partial<DownloadRemovalNative>, jobs: readonly NativeDownloadJob[] = []) => {
  const calls: unknown[][] = [];
  const toasts: { text: string; undo: () => void }[] = [];
  const errors: unknown[] = [];
  let now = jobs;
  let chain = Promise.resolve();
  const removals = createDownloadRemovals({
    native: {
      cancelJob: async (id) => void calls.push(["cancelJob", id]),
      cancelAllDownloads: async (ids) => void calls.push(["cancelAll", ...ids]),
      jobsSnapshot: async () => now,
      ...native,
    },
    queue: (work) => {
      chain = chain.then(work);
    },
    jobs: () => now,
    landed: async () => void calls.push(["landed"]),
    showUndoToast: (text, undo) => toasts.push({ text: text(catalogueOf("en")), undo }),
    couldntRestore: (error) => errors.push(error),
  });
  return {
    removals,
    calls,
    toasts,
    errors,
    journal: (jobsNow: readonly NativeDownloadJob[]) => (now = jobsNow),
    settled: () => chain,
  };
};

/** A build whose journal takes [count] songs and answers Undo with [restored]. */
const journalThat = (count: number, restored: () => Promise<number | null> = async () => count) => {
  const left: (readonly string[])[] = [];
  const removal = async () => (count === 0 ? null : { token: "t", count });
  return {
    left,
    native: {
      cancelAllDownloads: removal,
      clearFailedDownloads: removal,
      restoreDownloads: async (token: string, leave: readonly string[]) => {
        assert.equal(token, "t");
        left.push(leave);
        return restored();
      },
    },
  };
};

test("the toast counts what the journal took, not what was asked", async () => {
  const cancel = setUp(journalThat(2).native);
  cancel.removals.cancelAll(["a", "b", "c"]);
  await cancel.settled();
  assert.deepEqual(
    cancel.toasts.map(({ text }) => text),
    ["2 downloads cancelled"],
  );
  const clear = setUp(journalThat(1).native);
  clear.removals.clearFailed([
    { id: "a", clear: ["a"] },
    { id: "b", clear: ["b"] },
  ]);
  await clear.settled();
  assert.deepEqual(
    clear.toasts.map(({ text }) => text),
    ["1 failed download cleared"],
  );
});

test("an action that took nothing shows no toast", async () => {
  const { removals, toasts, settled } = setUp(journalThat(0).native);
  removals.cancelAll(["a"]);
  removals.clearFailed([{ id: "a", clear: ["a"] }]);
  removals.cancelAll([]);
  await settled();
  assert.deepEqual(toasts, []);
});

test("Undo leaves out a recording asked for since under another id", async () => {
  const { native, left } = journalThat(2);
  const run = setUp(native, [job("a", "Harbor"), job("b", "Tide")]);
  run.removals.cancelAll(["a", "b"]);
  await run.settled();
  run.journal([
    job("a", "Harbor", "cancelled"),
    job("b", "Tide", "cancelled"),
    job("a2", "Harbor"),
  ]);
  run.toasts[0]!.undo();
  await run.settled();
  assert.deepEqual(left, [["a"]]);
  assert.deepEqual(run.errors, []);
  assert.deepEqual(run.calls, [["landed"], ["landed"]]);
});

test("an Undo with nothing left to bring back is quiet; one the journal can't do says so", async () => {
  const failure = new Error("disk full");
  for (const [restored, errors] of [
    [async () => 0, []],
    [async () => null, [undefined]],
    [() => Promise.reject(failure), [failure]],
  ] as const) {
    const run = setUp(journalThat(1, restored).native);
    run.removals.cancelAll(["a"]);
    await run.settled();
    run.toasts[0]!.undo();
    await run.settled();
    assert.deepEqual(run.errors, errors);
  }
});

test("an APK without the journal's Undo cancels and clears as before, with no toast", async () => {
  const { removals, calls, toasts, settled } = setUp({});
  removals.cancelAll(["a", "b"]);
  removals.clearFailed([{ id: "c", clear: ["c", "c2"] }]);
  await settled();
  assert.deepEqual(calls, [
    ["cancelAll", "a", "b"],
    ["landed"],
    ["cancelJob", "c"],
    ["cancelJob", "c2"],
    ["landed"],
  ]);
  assert.deepEqual(toasts, []);
});
