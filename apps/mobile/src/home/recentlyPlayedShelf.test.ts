import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { countingReanimated, loadWithStubs, stubImports } from "../perf/renderHarness.ts";

// Home's Recently played with YT Music off: a streamed song or mix can't play, so its card is
// dimmed, without its remote cover, and a tap says why (#2641).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const OFF = "YT Music is off";
const phone = { createElement, ytMusic: true, toasts: [] as string[], mixSongs: [] as unknown[] };
Object.assign(globalThis, { __recentlyPlayed: phone });
const shared = "globalThis.__recentlyPlayed";

const MODULES = [import.meta.resolve("./RecentlyPlayedShelf.tsx")];
const FAKES = {
  "react-native": {
    View: `"view"`,

    useWindowDimensions: `()=>({width:392,fontScale:1})`,
  },
  "@wave/client/artworkUri": { artworkUri: `() => "file://cover"` },
  "@/catalog/TitledSection": {
    TitledSection:
      '({control,children})=>globalThis.__recentlyPlayed.createElement("section",{},control,children)',
  },
  "./MagicQueueCarousel": {
    CarouselPageDots: '"dots"',
    MagicQueueCarousel: `(props) => ${shared}.createElement("pages", props,
        props.pages.map(page => ${shared}.createElement("page", {key: page.key}, page.content)))`,
  },
  "@/catalog/grid": { CELL: "8", grid: "{margin:16,rowCover:48}" },
  "@/catalog/cards/PlaylistCard": { PlaylistCard: `"playlist"` },
  "@/catalog/cards/SongCard": { SongCard: `"song"` },
  "@/library/runtime": {
    appRuntime: `{ runPromise: () => Promise.resolve(${shared}.mixSongs) }`,
  },
  "@/localisation/localisation": {
    useLocalisation: `(() => {
      const recentlyPlayed = { mixes: { mix: "Mix" }, playAgain: (name) => name };
      const localisation = { strings: { home: { recentlyPlayed },madeForYou:{names:{justArrived:"Just arrived"}} } };
      return () => localisation;
    })()`,
  },
  "@/madeForYou/smartRules": { useSmartCaption: '()=>()=>"Favorite"' },
  "@/madeForYou/madeForYou": { useSmartPlaylistCard: "()=>({count:22,paths:[]})" },
  "@/motion/menuLongPress": { menuLongPress: "fn=>fn" },
  "@/overlay/toast": { showToast: `(text) => { ${shared}.toasts.push(text); }` },
  "@/playback/actions": {
    // As playPlaylist answers: nothing when a song plays, else why none does.
    playPlaylist: `async (entries) =>
      ${shared}.ytMusic || entries.some((entry) => entry.source === "library") ? null : "${OFF}"`,
  },
  "@/playback/mixedItems": { trackItem: `(item) => item`, ytTrackItem: `(item) => item` },
  "@/selection/useHomeSelection": { useHomeTiles: `() => {}` },
  "@/settings/ytMusic": { useYtMusicEnabled: `() => ${shared}.ytMusic` },
  "./AlbumSongCard": {
    homeSongKey: `(song) => song.videoId ?? String(song.id)`,
    usePlayedAlbumSongCounts: `() => null`,
  },
};

const [{ RecentlyPlayedShelf }] = await loadWithStubs<[typeof import("./RecentlyPlayedShelf.tsx")]>(
  MODULES as never,
  {
    ...stubImports(
      [...MODULES, import.meta.resolve("./ShortcutPages.tsx")],
      /^(?:react|effect|@wave\/core|@\/motion\/motionDuration|\.\/ShortcutPages)$/,
      FAKES,
    ),
    "react-native-reanimated": countingReanimated,
  },
  { compiled: true },
);

const streamedSong = {
  videoId: "v1",
  title: "Streamed",
  artists: ["Ana"],
  artworkUrl: "https://remote/cover.jpg",
};
const librarySong = { id: 1, title: "Kept", artist: "Ana" };

/** The card of [song] played on its own, or in a mix. */
const cardOf = async (kind: "song" | "mix", song: object, ytMusic: boolean) => {
  Object.assign(phone, { ytMusic, toasts: [], mixSongs: [song] });
  const entries = [{ kind, song, context: { kind: kind === "mix" ? "mix" : "song", id: "1" } }];
  let tree: ReactTestRenderer | undefined;
  await act(async () => {
    tree = create(createElement(RecentlyPlayedShelf, { title: "Recent", entries } as never));
  });
  const { props } = tree!.root.findByType("song" as never);
  await act(async () => props.onPress());
  await act(async () => tree!.unmount());
  return { dimmed: props.unavailable === true, cover: props.artworkUri, toasts: phone.toasts };
};

for (const kind of ["song", "mix"] as const) {
  test(`with YT Music off, a streamed ${kind} is dimmed and a tap says why`, async () => {
    assert.deepEqual(await cardOf(kind, streamedSong, false), {
      dimmed: true,
      cover: undefined,
      toasts: [OFF],
    });
  });

  test(`a ${kind} that can play isn't dimmed and its tap says nothing`, async () => {
    const streams = await cardOf(kind, streamedSong, true);
    assert.equal(streams.dimmed, false);
    assert.ok(streams.cover);
    assert.deepEqual(streams.toasts, []);
    assert.deepEqual(await cardOf(kind, librarySong, false), {
      dimmed: false,
      cover: "file://cover",
      toasts: [],
    });
  });
}

test("seven recent places keep their order across a full page of six and a last shortcut", async () => {
  const entries = Array.from({ length: 7 }, (_, id) => ({
    kind: "song",
    song: { ...librarySong, id, title: String(id) },
    context: { kind: "song", id: String(id) },
  }));
  let tree: ReactTestRenderer | undefined;
  await act(async () => {
    tree = create(createElement(RecentlyPlayedShelf, { title: "Recent", entries } as never));
  });
  try {
    const pages = tree!.root.findByType("pages" as never);
    const dots = () => tree!.root.findByType("dots" as never).props;
    for (const song of pages.findAllByType("song" as never)) assert.equal(song.props.size, 36);
    assert.equal(dots().count, 2);
    assert.equal(dots().index, 0);
    await act(async () => pages.props.onIndex(1));
    assert.equal(dots().index, 1);
    await act(async () => dots().onIndex(0));
    assert.equal(pages.props.index, 0);
    assert.deepEqual(
      pages
        .findAllByType("view" as never)
        .filter((v) => v.props.style?.width === 360)
        .map((page) => page.findAllByType("song" as never).map((song) => song.props.title)),
      [["0", "1", "2", "3", "4", "5"], ["6"]],
    );
  } finally {
    await act(async () => tree!.unmount());
  }
});

test("a recent smart shortcut describes its rule instead of reading out a count", async () => {
  const entries = [{ kind: "smart", context: { kind: "smart", id: "just-arrived" } }];
  let tree: ReactTestRenderer | undefined;
  await act(async () => {
    tree = create(createElement(RecentlyPlayedShelf, { title: "Recent", entries } as never));
  });
  try {
    assert.equal(tree!.root.findAllByType("dots" as never).length, 0);
    assert.equal(tree!.root.findByType("playlist" as never).props.detail, "Favorite");
  } finally {
    await act(async () => tree!.unmount());
  }
});

test("recent shortcuts keep song targets mounted when the third moves ahead of the first", () => {
  const entries = [1, 2, 3].map((id) => ({
    kind: "song",
    song: { ...librarySong, id, title: String(id) },
    context: { kind: "song", id: String(id) },
  }));
  const shelf = () =>
    createElement(RecentlyPlayedShelf, { title: "Recent", entries: [...entries] } as never);
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(shelf());
  });
  try {
    const songs = () => tree.root.findAllByType("song" as never);
    const original = songs();
    const move = tree.root.findAll(
      (node) => node.type === ("view" as never) && typeof node.props.layout === "function",
    )[0]!.props.layout;
    const frame = {
      currentOriginX: 0,
      currentOriginY: 56,
      targetOriginX: 184,
      targetOriginY: 0,
      currentWidth: 176,
      targetWidth: 176,
      currentHeight: 48,
      targetHeight: 48,
      currentGlobalOriginY: 490,
      targetGlobalOriginY: 434,
      windowHeight: 800,
    };
    assert.deepEqual(move(frame), {
      initialValues: { originX: 0, originY: 56 },
      animations: { originX: 184, originY: 0 },
    });
    assert.deepEqual(move({ ...frame, targetOriginX: 0, targetOriginY: 56 }).animations, {});
    assert.deepEqual(move({ ...frame, currentGlobalOriginY: 810 }).animations, {});
    assert.deepEqual(move({ ...frame, targetGlobalOriginY: -55 }).animations, {});
    entries.unshift(entries.pop()!);
    act(() => tree.update(shelf()));
    assert.deepEqual(
      songs().map((node) => original.indexOf(node)),
      [2, 0, 1],
    );
  } finally {
    act(() => tree.unmount());
  }
});
