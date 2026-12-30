import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

// A song's menu reads twice before it opens (its row, then whether it lacks lyrics or a genre):
// a scroll that takes the touch during either read opens nothing.

const state = {
  opened: 0,
  done: Promise.resolve() as Promise<unknown>,
  sound: (_missing: boolean): void => {},
};
Object.assign(globalThis, { songMenuCancelledTest: state });

const url = import.meta.resolve("./ActionsMenu.tsx");
const pressed = import.meta.resolve("../motion/pressedRect.ts");
const [{ openTrackActionsById }, { runPressedAt }] = await loadWithStubs<
  [typeof import("./ActionsMenu.tsx"), typeof import("../motion/pressedRect.ts")]
>([url, pressed], {
  ...nativeStubs(),
  ...stubImports([url], /^react$|^@wave\/core$|pressedRect$/, {
    "@/overlay/overlay": {
      followUp:
        "(run) => { const work = run(); globalThis.songMenuCancelledTest.done = Promise.all([globalThis.songMenuCancelledTest.done, work]); return work; }",
      openOverlay: "() => { globalThis.songMenuCancelledTest.opened++; }",
    },
    "@/library/songStates": {
      songStatesRead: "() => true",
      readSongStates: "async () => {}",
    },
    "@/library/findLyricsAndGenre": {
      lyricsAndGenreLookupsEnabled: "() => true",
      readMenuSound:
        "() => new Promise((resolve) => { globalThis.songMenuCancelledTest.sound = resolve; })",
    },
    "@/library/sectionSongs": { songsWithIds: "async ([id]) => [{ id, title: 'Song' }]" },
    "./itemActions": { isSongMenu: "() => true", songMenuActions: "() => ({})" },
    "./actionTargets": { targetHeading: "() => undefined" },
  }),
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

for (const cancelled of [true, false]) {
  test(`a song's menu ${cancelled ? "stays closed when a scroll takes the touch" : "opens while the touch still allows it"} during its second read`, async () => {
    state.opened = 0;
    let allowed = true;
    runPressedAt(undefined, () => openTrackActionsById(1), { menuAllowed: () => allowed });
    await settle();
    assert.equal(state.opened, 0, "still reading");
    allowed = !cancelled;
    state.sound(false);
    await settle();
    await state.done;
    assert.equal(state.opened, cancelled ? 0 : 1);
  });
}
