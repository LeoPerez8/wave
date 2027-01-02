import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

// Related's loaded songs stay for the song playing while Related or Now Playing is closed (#3495):
// the next open shows them instead of building them again, and nothing in them runs meanwhile.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

interface Scope {
  /** The first song of each carousel mounted. */
  mounts: string[];
  /** Effects running in the carousel: its subscriptions. */
  live: number;
  /** What each carousel render got as its first song. */
  drawn: string[];
  inUse: boolean | undefined;
  /** Each read of a song's related songs. */
  reads: string[];
  status: Record<string, "loading" | "failed">;
  finderFollows: boolean;
  memory: Set<() => void>;
}
const KEY = "__waveRelatedKept";
const shared = `globalThis.${KEY}`;
const fresh = (): Scope => ({
  mounts: [],
  live: 0,
  drawn: [],
  inUse: undefined,
  reads: [],
  status: {},
  finderFollows: false,
  memory: new Set(),
});
const scope = (): Scope => (globalThis as unknown as Record<string, Scope>)[KEY]!;
const reset = () => Object.assign(globalThis, { [KEY]: fresh() });
reset();
beforeEach(reset);

const nothing = (names: string) =>
  names
    .split(" ")
    .map((name) => `export const ${name} = () => null;`)
    .join("\n");
const children = (names: string) =>
  names
    .split(" ")
    .map((name) => `export const ${name} = ({ children }) => children;`)
    .join("\n");

const [{ RelatedScreen }] = await loadWithStubs<[typeof import("./RelatedScreen.tsx")]>(
  [import.meta.resolve("./RelatedScreen.tsx")],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
    `),
    "react-native": stubModule(`
      export const Text = "text", View = "view", Pressable = "pressable", ScrollView = "scrollview";
      export const StyleSheet = { hairlineWidth: 1, absoluteFill: {}, create: styles => styles };
      export const Animated = { ScrollView: "scrollview" };
      export const useWindowDimensions = () => ({ width: 360, height: 800, fontScale: 1 });
    `),
    ...iconStubs({ IconChevronDown: "i", IconPlus: "i" }),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
      export const currentLocalisation = () => localisation;
    `),
    "./relatedSongs": stubModule(`
      import { useEffect } from ${react};
      const answers = {};
      const loading = { status: "loading" };
      const shown = (id) => {
        if (id === undefined || id === null) return loading;
        const status = ${shared}.status[id];
        if (status !== undefined) return { status };
        return (answers[id] ??= { status: "loaded", answer: {
          artists: [],
          songs: Array.from({ length: 6 }, (_, at) => ({ videoId: id + "-" + at, title: id + "-" + at,
            artists: ["Artist"], album: null, albumId: null, durationMs: 180000, artworkUrl: null, explicit: false })),
        } });
      };
      export const usePlayingVideoId = (trackId) => ({ videoId: trackId, findAgain });
      const findAgain = () => {};
      export const relatedLoaded = (id) => shown(id).status === "loaded";
      export const useRelatedSongs = (id) => {
        useEffect(() => { if (typeof id === "string") ${shared}.reads.push(id); }, [id]);
        return { shown: shown(id), retry: findAgain };
      };
    `),
    "@/ytmusic/libraryFinder": stubModule(`
      const none = () => null;
      export const useLibraryFinder = (active) => { ${shared}.finderFollows = active; return none; };
    `),
    "../lib/memoryWarnings.ts": stubModule(`
      export const onMemoryWarning = (listener) => {
        ${shared}.memory.add(listener);
        return () => ${shared}.memory.delete(listener);
      };
    `),
    "./RelatedCarousel": stubModule(`
      import { useEffect, useState } from ${react};
      export const relatedHeadingHeight = () => 52;
      export const RelatedHeading = () => null;
      export const RelatedCarousel = ({ data, inUse }) => {
        const first = data[0].song.videoId;
        useState(() => ${shared}.mounts.push(first));
        ${shared}.drawn.push(first);
        ${shared}.inUse = inUse;
        useEffect(() => { ${shared}.live++; return () => { ${shared}.live--; }; }, []);
        return null;
      };
    `),
    "./RelatedPanel": stubModule(children("RelatedPanel RelatedDragArea")),
    "./playerMorph": stubModule(children("ArrivingPart")),
    "./sheet": stubModule(nothing("closeNowPlayingForLink failNowPlayingLink")),
    "@/motion/Crossfade": stubModule(children("Crossfade")),
    "@/catalog/ArtistImage": stubModule(nothing("ArtistImage")),
    "@/catalog/Artwork": stubModule(nothing("Artwork")),
    "@/catalog/cards/CardParts": stubModule(nothing("CardTile")),
    "@/catalog/CoverRow": stubModule(nothing("CoverRow")),
    "@/catalog/Skeletons": stubModule(nothing("CompactTrackSkeletons")),
    "@/library/dragSelectPreview": stubModule(nothing("useDragSelectPreview")),
    "@/motion/Press": stubModule(nothing("Press")),
    "@/components/IconButton": stubModule(nothing("IconButton")),
    "@/components/RecommendationsFailed": stubModule(nothing("RecommendationsFailed")),
    "@/playback/actions": stubModule(nothing("playListedNow")),
    "@/songs/mixedSongs": stubModule(
      nothing("mixedSongEntry openMixedSongActions runMixedSongSwipe"),
    ),
    "@/playback/actionTargets": stubModule(nothing("listedTrackItem tracksTarget")),
    "@/lib/timing": stubModule(nothing("activeTiming beginTiming timingLinkNavigated")),
    "@/library/openFollowedArtist": stubModule(nothing("openFollowedArtist")),
    "@/overlay/alert": stubModule(nothing("showError")),
    "@/overlay/back": stubModule(`export const addScreenBackHandler = () => () => {};`),
    "@/chrome/chrome": stubModule(`export const chrome = { selectionBar: 64, gap: 8 };`),
  },
);

const ITEM = { id: "1", title: "Playing", artist: "Someone" } as never;
const send = () => {};
const ON = { screen: "related", send } as never;
const OFF = { screen: "player", send } as never;
const OPEN = { panel: true, contents: true, reads: true };
/** The player in front, or the seconds after a close: Related waits below, warm. */
const WARM = { panel: true, contents: true, reads: false };
const CLOSED = { panel: false, contents: false, reads: false };

const related = async (song = "a") => {
  let playing = song;
  let renderer: ReactTestRenderer | undefined;
  const element = (mount: typeof OPEN) =>
    createElement(RelatedScreen, {
      item: ITEM,
      trackId: playing,
      ytSong: null,
      mount,
      pages: mount.reads ? ON : OFF,
      ground: {} as never,
    });
  const show = async (mount: typeof OPEN, now = playing) => {
    playing = now;
    await act(() => {
      if (renderer === undefined) renderer = create(element(mount));
      else renderer.update(element(mount));
    });
    // Lays the list out, as its first frame does.
    const [list] = renderer!.root.findAllByType("scrollview" as never);
    await act(() =>
      (list?.props as { onLayout: (event: unknown) => void } | undefined)?.onLayout({
        nativeEvent: { layout: { width: 360, height: 2000 } },
      }),
    );
  };
  return { show, unmount: () => act(() => renderer!.unmount()) };
};

const warnOfMemory = () =>
  act(() => {
    for (const listener of scope().memory) listener();
  });

test("the songs are built once over open, close, open of the same song", async () => {
  const { show, unmount } = await related();
  await show(OPEN);
  assert.deepEqual(scope().mounts, ["a-0"]);
  await show(WARM);
  await show(CLOSED);
  await show(OPEN);
  assert.deepEqual(scope().mounts, ["a-0"]);
  assert.equal(scope().live, 1);
  await unmount();
});

test("closed, nothing in them stays subscribed and the Library isn't followed", async () => {
  const { show, unmount } = await related();
  await show(OPEN);
  assert.equal(scope().finderFollows, true);
  await show(WARM);
  assert.equal(scope().finderFollows, false, "under the player the Library isn't followed");
  assert.equal(scope().inUse, false, "the pages go back to the first");
  await show(CLOSED);
  assert.equal(scope().live, 0);
  await unmount();
});

test("another song drops them and shows its own", async () => {
  const { show, unmount } = await related("a");
  await show(OPEN);
  await show(CLOSED);
  const drawn = scope().drawn.length;
  await show(CLOSED, "b");
  await show(WARM);
  assert.equal(scope().drawn.length, drawn, "the last song's aren't drawn for the new one");
  await show(OPEN);
  assert.deepEqual(scope().mounts, ["a-0", "b-0"]);
  // Back to the first song: its own were let go.
  await show(CLOSED, "a");
  await show(OPEN);
  assert.deepEqual(scope().mounts, ["a-0", "b-0", "a-0"]);
  await unmount();
});

test("a memory warning drops them while closed, not while they show", async () => {
  const { show, unmount } = await related();
  await show(OPEN);
  await warnOfMemory();
  assert.equal(scope().live, 1);
  await show(CLOSED);
  await warnOfMemory();
  await show(OPEN);
  assert.deepEqual(scope().mounts, ["a-0", "a-0"]);
  await unmount();
});

test("a failed read is tried again on the next open, and one left loading starts over", async () => {
  for (const status of ["failed", "loading"] as const) {
    reset();
    scope().status["a"] = status;
    const { show, unmount } = await related();
    await show(OPEN);
    await show(WARM);
    await show(CLOSED);
    assert.deepEqual(scope().reads, ["a"]);
    delete scope().status["a"];
    await show(WARM);
    assert.deepEqual(scope().mounts, [], `${status}: nothing is built before the open`);
    await show(OPEN);
    assert.deepEqual(scope().reads, ["a", "a"]);
    assert.deepEqual(scope().mounts, ["a-0"]);
    await unmount();
  }
});
