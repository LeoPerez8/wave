import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";
import type { LoadedRecap } from "./Stats.ts";

// A Recap closed while its song is still being looked up (Shuffle Favorites picked just after it
// opened) leaves the queue to what plays next (#2670).

const phone = { events: [] as string[], found: Promise.withResolvers<void>() };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __recapMusic: phone });
const p = "globalThis.__recapMusic";
const says = (what: string) => `Effect.sync(() => { ${p}.events.push("${what}"); })`;

const url = import.meta.resolve("./recapMusic.ts");
const [{ useRecapMusic }] = await loadWithStubs<[typeof import("./recapMusic.ts")]>(
  [url],
  stubImports([url], /^(react|effect\/.*|@wave\/core|\.\/recapMusic.*)$/, {
    "@wave/client": { songHasFile: "() => true" },
    "@/native/waveNative": { online: "() => true", subscribeConnectivity: "() => () => {}" },
    "@/lib/persistedSetting": {
      persistedSetting: "() => ({ useValue: () => false, get: () => false, set: () => {} })",
    },
    "@/settings/ytMusic": { useYtMusicEnabled: "() => true" },
    "@/library/runtime": { appRuntime: "{ runPromise: Effect.runPromise }" },
    "@/playback/Player": {
      playbackState: "{ get: () => ({ playWhenReady: false }) }",
      Player: `Effect.succeed({
        setMuted: () => ${says("mute")}, pause: ${says("pause")}, play: ${says("resume")},
      })`,
    },
    "@/playback/Queue": {
      Queue: `Effect.succeed({ borrow: Effect.sync(() => {
        ${p}.events.push("borrow");
        return { play: () => ${says("play")}, giveBack: ${says("give back")} };
      }) })`,
    },
    "@/playback/ytQueueTracks": {
      ytQueueTrack: `(song) => Effect.promise(() => ${p}.found.promise.then(() => song))`,
    },
  }),
);

const song = { videoId: "tide", title: "Glass Tide", artists: ["Night Ferry"], album: null };
const recap = {
  slides: [{ kind: "topSongs", songs: [{ item: { source: "stream", song }, plays: 3 }] }],
} as unknown as LoadedRecap;

function Screen() {
  useRecapMusic(recap, false);
  return null;
}
const open = async (): Promise<ReactTestRenderer> => {
  phone.events.length = 0;
  phone.found = Promise.withResolvers();
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Screen));
  });
  return tree;
};
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn++) await setImmediate();
};

test("a Recap's song plays once found, and closing gives the queue back", async () => {
  const tree = await open();
  phone.found.resolve();
  await settle();
  assert.deepEqual(phone.events, ["borrow", "mute", "play"]);
  await act(async () => tree.unmount());
  await settle();
  assert.deepEqual(phone.events, ["borrow", "mute", "play", "give back", "mute"]);
});

test("a song found after the Recap closed leaves the queue alone", async () => {
  const tree = await open();
  await act(async () => tree.unmount());
  phone.found.resolve();
  await settle();
  assert.deepEqual(phone.events, []);
});
