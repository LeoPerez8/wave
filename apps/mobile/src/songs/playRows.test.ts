/**
 * A play's row in Listening History (#2673): the real `useSongRows` and `useRowDirections`, with
 * the row itself and the stores around them stubbed.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, isValidElement, useLayoutEffect } from "react";
import { act, create } from "react-test-renderer";
import { DEFAULT_SWIPE_SETTINGS, type SwipeSettings } from "@wave/core";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";
import type { SongRowActions } from "./SongRow.tsx";
import type { SongListEntry } from "./songListSources.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const around: { settings: SwipeSettings; counted: string[] } = {
  settings: DEFAULT_SWIPE_SETTINGS,
  counted: [],
};
Object.assign(globalThis, { playRowsTest: around });

const modules = [
  import.meta.resolve("./useSongRows.tsx"),
  import.meta.resolve("./useRowDirections.ts"),
] as const;
const none = "() => new Set()";
const [{ useSongRows }] = await loadWithStubs<[typeof import("./useSongRows.tsx"), unknown]>(
  modules,
  stubImports(
    modules,
    /^(react$|@wave\/|\.\/(useRowDirections|rowChecks|songListModel|songRowState)$)/,
    {
      "./SongRow": { SongRow: `"songRow"` },
      "@/settings/swipeActions": { useSwipeSettings: "() => globalThis.playRowsTest.settings" },
      "@/library/favorites": { useFavoriteIds: none, useFavoriteWithoutFileVideos: none },
      "@/library/dislikes": { useDislikedSongs: none },
      "@/library/routes": { useCurrentPath: `() => "/settings/history"` },
      "@/lib/interactionCounts": {
        countInteraction: "(kind) => globalThis.playRowsTest.counted.push(kind)",
      },
      "@/lib/screenSight": { useSightedStore: "(_, get) => get()" },
      "@/playback/hooks": { useCurrentPlayingIds: none },
      "@/playback/PlayHistory": {
        unavailableStreamedVideos: "{ get: () => new Set(), subscribe: () => () => {} }",
      },
      "@/native/waveNative": { online: "() => true", subscribeConnectivity: "() => () => {}" },
      "@/settings/ytMusic": { ytMusicEnabled: "() => true", useYtMusicEnabled: "() => true" },
      "@/settings/lyricsAndGenre": { lyricsAndGenreLookupsEnabled: "() => true" },
      "@/ytmusic/YtDownloads": { useSongListDownloads: "() => ({ jobs: [] })" },
      "@/ytmusic/libraryFinder": { useBuiltLibraryFinders: "() => ({ read: () => null })" },
      "@/localisation/localisation": { useLocalisation: `() => ({ language: "en" })` },
    },
  ),
);

const streamed = {
  videoId: "video1",
  title: "Night Ferry",
  artists: ["The Harbor Lights"],
  album: null,
  durationMs: 180_000,
  artworkUrl: null,
};
const song = { source: { kind: "ytMusic", song: streamed } } as unknown as SongListEntry;
/** The row of a play of [of], or of a song that's gone, which nothing can play. */
const playOf = (of: SongListEntry | null): SongListEntry => ({
  source: {
    kind: "history",
    id: 7,
    trackId: undefined,
    title: "Night Ferry",
    artist: "The Harbor Lights",
    album: null,
    durationMs: null,
    explicit: false,
    artwork: null,
    missing: of === null,
    unavailable: false,
    disabled: of === null,
  } as unknown as SongListEntry["source"],
  play: { song: of },
});

test("saved actions, checks and the lifted copy follow the last row with the key", async () => {
  const ran: string[] = [];
  let rows!: ReturnType<typeof useSongRows<string>>;
  function Preview({ data, selecting = false }: { data: string[]; selecting?: boolean }) {
    const current = useSongRows({
      data,
      keyExtractor: (_, index) => String(index % 2),
      song: (title) =>
        ({
          source: { kind: "ytMusic", song: { ...streamed, title } },
        }) as unknown as SongListEntry,
      context: { kind: "history", id: null },
      onPlay: (title) => ran.push("play " + title),
      onMenu: (title) => ran.push("menu " + title),
      onSongSwipe: (title) => ran.push("swipe " + title),
      onRowAction: (title) => ran.push("move " + title),
      selection: {
        selecting,
        isChecked: (title) => title === "New",
        toggle: (title) => ran.push("toggle " + title),
        start: () => {},
      },
    });
    useLayoutEffect(() => {
      rows = current;
    });
    return current.render(data[0]!, 0);
  }
  let screen!: ReturnType<typeof create>;
  await act(() => {
    screen = create(createElement(Preview, { data: ["Old", "Gone"] }));
  });
  try {
    const saved = screen.root.findByType("songRow" as never).props as SongRowActions;
    const data = ["First", "Other", "New"];
    await act(() => screen.update(createElement(Preview, { data })));
    saved.onPress("0");
    saved.onLongPress?.("0");
    saved.onSwipe?.("0", "right", "playNext");
    saved.onExtraAction?.("0", "moveUp");
    const lifted = rows.still("0");
    assert.ok(isValidElement<{ title: string }>(lifted));
    assert.equal(lifted.props.title, "New");
    await act(() => screen.update(createElement(Preview, { data, selecting: true })));
    assert.equal(rows.checks.checked("0"), true);
    saved.onPress("0");
    await act(() => screen.update(createElement(Preview, { data: ["First"] })));
    saved.onPress("1");
    saved.onLongPress?.("1");
    saved.onSwipe?.("1", "right", "playNext");
    saved.onExtraAction?.("1", "moveUp");
    assert.equal(rows.still("1"), null);
    assert.deepEqual(ran, ["play New", "menu New", "swipe New", "move New", "toggle New"]);
  } finally {
    await act(() => screen.unmount());
  }
});

const rowOf = async (entry: SongListEntry, settings: SwipeSettings) => {
  around.settings = settings;
  const ran: string[] = [];
  const Rows = () => {
    const { render } = useSongRows<number>({
      data: [7],
      keyExtractor: (id) => `play:${id}`,
      song: () => entry,
      context: { kind: "history", id: null },
      onPlay: () => {},
      onMenu: () => {},
      onSongSwipe: (id, action) => ran.push(`${action} ${id}`),
      onSongRemove: (id) => {
        ran.push(`removed ${id}`);
        return undefined;
      },
    });
    return render(7, 0);
  };
  let screen!: ReturnType<typeof create>;
  await act(async () => {
    screen = create(createElement(Rows));
  });
  const props = screen.root.findByType("songRow" as never).props as SongRowActions;
  props.onSwipe?.("play:7", "left", props.swipeLeft!);
  if (props.swipeRight != null) props.onSwipe?.("play:7", "right", props.swipeRight);
  await act(async () => screen.unmount());
  return { left: props.swipeLeft, right: props.swipeRight, ran };
};

test("left removes the play and right runs its setting, whatever left is set to", async () => {
  assert.deepEqual(
    await rowOf(playOf(song), { enabled: true, left: "favorite", right: "playNext" }),
    { left: "removeFromHistory", right: "playNext", ran: ["removed 7", "playNext 7"] },
  );
});

test("a play whose song is gone, with nothing to tap, still swipes left alone", async () => {
  assert.deepEqual(await rowOf(playOf(null), DEFAULT_SWIPE_SETTINGS), {
    left: "removeFromHistory",
    right: null,
    ran: ["removed 7"],
  });
});

test("with swipes off a play's row doesn't swipe", async () => {
  const { left, right } = await rowOf(playOf(song), { ...DEFAULT_SWIPE_SETTINGS, enabled: false });
  assert.deepEqual([left, right], [null, null]);
});

test("the same song's row in another list keeps its own swipes", async () => {
  const { left, right } = await rowOf(song, {
    enabled: true,
    left: "playNext",
    right: "addToQueue",
  });
  assert.deepEqual([left, right], ["playNext", "addToQueue"]);
});

test("a tap that plays a row's song is a song tap, and one that checks a row isn't", async () => {
  const tap = async (selecting: boolean) => {
    around.counted = [];
    const did: string[] = [];
    const Rows = () =>
      useSongRows<number>({
        data: [7],
        keyExtractor: (id) => `play:${id}`,
        song: () => song,
        context: { kind: "history", id: null },
        onPlay: () => did.push("play"),
        onMenu: () => {},
        selection: {
          selecting,
          isChecked: () => false,
          toggle: () => did.push("check"),
          start: () => {},
        },
      }).render(7, 0);
    let screen!: ReturnType<typeof create>;
    await act(async () => {
      screen = create(createElement(Rows));
    });
    (screen.root.findByType("songRow" as never).props as SongRowActions).onPress?.("play:7");
    await act(async () => screen.unmount());
    return [...did, ...around.counted];
  };
  assert.deepEqual(await tap(false), ["play", "songTap"]);
  assert.deepEqual(await tap(true), ["check"]);
});
