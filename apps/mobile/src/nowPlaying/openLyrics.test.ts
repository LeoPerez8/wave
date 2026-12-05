import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const globalName = "__wavePlayingLyrics";
const events = ((globalThis as unknown as Record<string, string[]>)[globalName] ??= []);

const [{ onPlayingLyricsRequested, openPlayingLyrics, showPlayingLyrics }] = await loadWithStubs<
  [typeof import("./openLyrics.ts")]
>([import.meta.resolve("./openLyrics.ts")], {
  "./sheet": stubModule(`
    export const openNowPlaying = () => (globalThis.${globalName} ??= []).push("open Now Playing");
  `),
});

test("a Lyrics card entry toggles the sheet before it opens, including from the mini player", () => {
  events.length = 0;
  const stop = onPlayingLyricsRequested(() => events.push("toggle Lyrics"));
  openPlayingLyrics();
  assert.deepEqual(events, ["toggle Lyrics", "open Now Playing"]);
  stop();
});

test("a request made before the sheet listener mounts is applied on registration", () => {
  events.length = 0;
  openPlayingLyrics();
  assert.deepEqual(events, ["open Now Playing"]);
  const stop = onPlayingLyricsRequested(() => events.push("toggle Lyrics"));
  assert.deepEqual(events, ["open Now Playing", "toggle Lyrics"]);
  stop();
});

test("a Lyrics request from Queue shows the player page before opening Lyrics", () => {
  const events: string[] = [];
  let screen = "queue";
  let view = "player";
  showPlayingLyrics(
    "queue",
    () => {
      screen = "player";
      events.push("show player");
    },
    () => {
      view = view === "lyrics" ? "player" : "lyrics";
      events.push("toggle Lyrics");
    },
  );
  assert.deepEqual(events, ["show player", "toggle Lyrics"]);
  assert.equal(screen, "player");
  assert.equal(view, "lyrics");
});
