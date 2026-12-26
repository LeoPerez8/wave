/** The week's fixes in Library Health: counted off the tap path, and only when they may have changed (#2925). */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

test("opening Library Health counts the week on a free turn, and only when it may have changed", async (t) => {
  const boundary =
    "data:text/javascript," +
    encodeURIComponent(`
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    export const seen = {waiting: [], changed: [], counts: 0, week: 3};
    export const whenFree = (run) => { seen.waiting.push(run); };
    export const onLibraryChange = (listener) => { seen.changed.push(listener); };
    export const LibraryStore = {use: (use) => use({autoFixedSince: () => Effect.sync(() => {
      seen.counts += 1;
      return seen.week;
    })})};
    export const appRuntime = Effect;
    export const createAutoFixTurns = () => ({going: () => false, stop: async () => {}, run: async () => "done"});
    export const fixedFiles = {flush: async () => {}}, WaveNative = {}, AppState = {}, healthMarks = {};
    const nothing = () => {};
    export const freeTurnAlone = nothing, appLog = nothing, connectivityNow = nothing, runAutoFix = nothing,
      lyricsAndGenreLookupsEnabled = nothing, onLyricsAndGenreLookupsChange = nothing, countFixedFile = nothing,
      endAutoFixWith = nothing, fixSongsRun = nothing, replaceGenre = nothing, startGenreUpdates = nothing, fixSongAlone = nothing;
  `);
  const file = new URL("./autoFix.ts", import.meta.url).href;
  const hooks = registerHooks({
    resolve: (name, ctx, next) =>
      ctx.parentURL === file && /^(@\/|\.\/|react-native$)/.test(name)
        ? { url: boundary, shortCircuit: true }
        : next(name, ctx),
  });
  t.after(() => hooks.deregister());
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const { seen } = (await import(boundary)) as {
    seen: { waiting: (() => void)[]; changed: (() => void)[]; counts: number; week: number };
  };
  const { autoFixWeek, ensureAutoFixWeek, startAutoFix } = await import("./autoFix.ts");
  const counted = async () => {
    for (const run of seen.waiting.splice(0)) run();
    await new Promise(setImmediate);
    return [seen.counts, autoFixWeek.get()];
  };

  ensureAutoFixWeek();
  assert.equal(seen.counts, 0, "nothing is read on the tap path");
  assert.deepEqual(await counted(), [1, 3]);
  ensureAutoFixWeek();
  assert.deepEqual(await counted(), [1, 3]);

  startAutoFix();
  assert.deepEqual(await counted(), [2, 3]);
  seen.week = 2;
  for (const changed of seen.changed) changed();
  ensureAutoFixWeek();
  assert.deepEqual(await counted(), [3, 2]);

  // Songs leave the week as time passes.
  seen.week = 0;
  t.mock.timers.setTime(1_000_000 + 60 * 60_000);
  ensureAutoFixWeek();
  assert.deepEqual(await counted(), [4, 0]);
});
