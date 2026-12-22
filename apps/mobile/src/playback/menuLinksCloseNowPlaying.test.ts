import assert from "node:assert/strict";
import { itemActionStubs } from "../perf/itemActionStubs.ts";
import { test } from "node:test";
import type { SongRow } from "@wave/client";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

/**
 * The playing song's card opens over Now Playing (Play/Pause's hold, the header's ⋮), and so do
 * the Queue's and Related's row menus. Their Go to Artist and Go to Album open a page under the
 * sheet, so the sheet must leave as the slots and the artist line make it leave; else the page
 * opens out of sight and the tap looks like it did nothing.
 */

const events: string[] = [];
const scope = { shown: true, event: (name: string) => events.push(name) };
Object.assign(globalThis, { __menuLinks: scope });

const stubs = itemActionStubs();
stubs["@/library/ArtistChoice"] = stubModule(`
  export const followArtistLink = () => globalThis.__menuLinks.event("artist page");
  export const followStreamedArtistLink = () => globalThis.__menuLinks.event("artist page");
`);
stubs["@/library/routes"] = stubModule(`
  export const currentPath = () => "/";
  export const openAlbum = () => globalThis.__menuLinks.event("album page");
`);
// The rule itself runs for real, over the sheet below.
delete stubs["@/nowPlaying/leaveNowPlaying"];
stubs["@/nowPlaying/sheet"] = stubModule(`
  export const isNowPlayingShown = () => globalThis.__menuLinks.shown;
  export const closeNowPlayingForLink = (navigate) => {
    globalThis.__menuLinks.event("Now Playing closes");
    navigate();
  };
`);

const [{ itemActionPress }] = await loadWithStubs<[typeof import("./itemActions.ts")]>(
  [import.meta.resolve("./itemActions.ts")],
  stubs,
);

const song = { id: 7, albumId: 2, artistIds: [3] } as unknown as SongRow;
const press = () =>
  itemActionPress({
    target: { kind: "track", items: [{ song }] },
    surface: "menu",
    finish: () => scope.event("card closes"),
    here: "/",
    find: () => null,
  });
const goToArtist = {
  action: "goToArtist",
  artists: { kind: "open", artistId: 3 },
} as unknown as Parameters<ReturnType<typeof press>>[0];
const goToAlbum = { action: "goToAlbum", albumId: 2 } as unknown as Parameters<
  ReturnType<typeof press>
>[0];

test("a card's Go to Artist and Go to Album over Now Playing close it as they open the page", () => {
  scope.shown = true;
  for (const [entry, page] of [
    [goToArtist, "artist page"],
    [goToAlbum, "album page"],
  ] as const) {
    events.length = 0;
    press()(entry)();
    assert.deepEqual(events, ["card closes", "Now Playing closes", page]);
  }
});

test("with Now Playing closed they only open the page", () => {
  scope.shown = false;
  for (const [entry, page] of [
    [goToArtist, "artist page"],
    [goToAlbum, "album page"],
  ] as const) {
    events.length = 0;
    press()(entry)();
    assert.deepEqual(events, ["card closes", page]);
  }
});
