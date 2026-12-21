import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { nowPlayingSlotShow } from "@wave/core";
import type { SongRow } from "@wave/client";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const events: string[] = [];
const song = { id: 7, albumId: 2, artistIds: [3] } as unknown as SongRow;
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __songMenuSlots: { song, ytMusic: true, event: (action: string) => events.push(action) },
});

const [{ usePlayingSongMenu }] = await loadWithStubs<[typeof import("./songMenuSlots.ts")]>(
  [import.meta.resolve("./songMenuSlots.ts")],
  {
    "@/lib/timing": stubModule(`export const beginTiming = () => {};`),
    "@/library/ArtistChoice": stubModule(`
      export const followArtistLink = () => globalThis.__songMenuSlots.event("library artist");
      export const followStreamedArtistLink = () => globalThis.__songMenuSlots.event("stream artist");
    `),
    "@/library/pageOpening": stubModule(
      `export const openStreamedSongAlbum = () => globalThis.__songMenuSlots.event("stream album");`,
    ),
    "@/library/hooks": stubModule(
      `export const useLinkRows = () => ({ album: null, artist: null });`,
    ),
    "@/library/routes": stubModule(`
      export const useCurrentPath = () => "/library";
      export const openAlbum = () => globalThis.__songMenuSlots.event("library album");
    `),
    "@/playback/actionTargets": stubModule(
      `export const targetFacts = () => [{ albumId: 2, artistIds: [3] }];`,
    ),
    "@/playback/goToArtistPress": stubModule(
      `export const goToArtistPress = (entry, ports) => ports.run(() => ports.follow(entry.artists));`,
    ),
    "@/playback/itemActions": stubModule(
      `export const itemActionPress = () => entry => () => globalThis.__songMenuSlots.event(entry.action);`,
    ),
    "@/settings/ytMusic": stubModule(
      `export const useYtMusicEnabled = () => globalThis.__songMenuSlots.ytMusic;`,
    ),
    "@/ytmusic/routes": stubModule(`
      export const ytAlbumPageHere = () => null;
    `),
    "@/ytmusic/streamedArtist": stubModule(
      `export const useStreamedArtistLink = () => ({ kind: "open", target: { kind: "yt", name: "Kate Bush" } });`,
    ),
    "@/ytmusic/YtSongActions": stubModule(
      `export const runYtSongSwipe = (song, action) => globalThis.__songMenuSlots.event(action);`,
    ),
    "./playingSong": stubModule(`
      export const usePlayingSongTarget = () => null;
      export const usePlayingSongAnswer = () => ({ track: globalThis.__songMenuSlots.song });
    `),
    "./sheet": stubModule(`export const closeNowPlayingForLink = go => go();`),
  },
);

test("all three menu-entry slots remain enabled and run for Library and streamed songs after the menu is shortened", async () => {
  const stream = {
    videoId: "one",
    title: "Running Up That Hill",
    artists: ["Kate Bush"],
    albumId: "MPREb_hounds",
    album: "Hounds of Love",
    durationMs: 300000,
    artworkUrl: null,
    explicit: false,
  };
  for (const source of ["library", "stream"] as const) {
    events.length = 0;
    const menus: ReturnType<typeof usePlayingSongMenu>[] = [];
    function Probe() {
      menus.push(
        usePlayingSongMenu(
          source === "library" ? "7" : "yt:one",
          source === "stream" ? stream : null,
          true,
        ),
      );
      return null;
    }
    let host!: ReturnType<typeof create>;
    await act(() => {
      host = create(createElement(Probe));
    });
    const menu = menus.at(-1)!;
    assert.ok(menu.actions.includes("editSong"));
    assert.ok(!menu.actions.includes("favorite"));
    for (const action of ["magicQueue", "goToArtist", "goToAlbum"] as const) {
      assert.equal(nowPlayingSlotShow(action, "song", menu.actions), "on");
      menu.run(action);
    }
    assert.deepEqual(events, ["magicQueue", `${source} artist`, `${source} album`]);
    await act(() => host.unmount());
  }
});
