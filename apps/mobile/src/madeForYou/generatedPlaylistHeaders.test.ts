import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

const playlist = {
  id: "forgotten-favorites",
  status: "ready",
  songs: [],
  rules: {
    kind: "rules",
    rules: {
      match: "any",
      rules: [{ field: "favorite", op: "is", value: null }],
      limit: { count: 25, keep: "mostPlayed" },
    },
  },
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, waveHeaderPlaylist: playlist });

const smart = import.meta.resolve("../app/library/smart/[id].tsx");
const mix = import.meta.resolve("../ytmusic/YtSongList.tsx");
const [{ default: SmartPlaylistScreen }, { YtSongList }] = await loadWithStubs<
  [typeof import("../app/library/smart/[id].tsx"), typeof import("../ytmusic/YtSongList.tsx")]
>([smart, mix], {
  ...stubImports([smart, mix], /^(react|@wave\/core|@\/catalog\/(grid|CountWithToggle))$/, {
    "@/catalog/Artwork": { Artwork: '"cover"' },
    "@/catalog/Mosaic": { Mosaic: '"mosaic"' },
    "@/catalog/OnlinePortrait": { OnlinePortrait: '"portrait"' },
    "@/catalog/PlayShuffle": {
      PlayShuffle: '"play"',
      HeadActionButton: '"action"',
    },
    "@/motion/MotionSlot": {
      MotionSlot: "props => props.children",
    },
    "@/motion/HeldScrollLock": { HeldScrollView: '"strip"' },
    "@/library/TrackList": { songCount: "(n, strings) => strings.library.songCount(n)" },
    "./DownloadGroupControls": { DownloadProgressLine: '"progress"' },
    "./YtDownloads": { useYtAlbumDownload: '() => ({ actions: ["downloadAlbum"], line: null })' },
    "expo-router": { useLocalSearchParams: "() => ({ id: globalThis.waveHeaderPlaylist.id })" },
    "@/madeForYou/madeForYou": {
      useMadeForYou: "() => [globalThis.waveHeaderPlaylist]",
      pageMosaic: "() => []",
      smartDuration: "() => 180000",
    },
    "@/madeForYou/smartRules": {
      useSmartRules:
        "() => ({ [globalThis.waveHeaderPlaylist.id]: globalThis.waveHeaderPlaylist.rules })",
    },
    "@/madeForYou/takenOut": { useTakenOutLists: "() => ({})" },
    "@/native/waveNative": { online: "() => true", subscribeConnectivity: "() => () => {}" },
    "@/components/CompactTitle": {
      CompactTitleFrame: '"frame"',
      CompactTitleHead: '"head"',
      CompactTitleMark: '"mark"',
      useCompactTitleTopList: "() => ({})",
    },
    "@/songs/SongList": {
      SongList: "props => { globalThis.waveHeaderList = props; return props.ListHeaderComponent; }",
    },
    "@/songs/usePlayableFirst": {
      usePlayableFirst:
        "(listed) => ({ shuffled: listed, listProps: {}, rows: globalThis.waveHeaderRows ?? listed })",
      playsOffline: "() => false",
    },
    "@/playback/actions": {
      playDiscoverSongs: "(songs, start) => { globalThis.wavePlayed = songs[start]; }",
    },
    "@/components/ScreenHeader": { ScreenHeader: "props => props.actions ?? null" },
    "@/components/IconButton": { IconButton: '"icon"' },
    "@/components/Text": { Text: '"text"' },
    "@/components/TextButton": { TextButton: '"button"' },
    "@/pageGradient/PageGradient": { PageTopGradient: "() => null" },
  }),
  ...nativeStubs(),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    export const useLocalisation = () => {
      const language = globalThis.waveHeaderLanguage ?? "en";
      return { language, strings: catalogueOf(language) };
    };
  `),
});

const lines = (tree: ReactTestRenderer) =>
  tree.root.findAllByType("text" as never).map((text) => text.children.join(""));

test("a mix fits three portraits across, keeps the other artists and toggles to a short line", () => {
  const artists = ["A", "B", "C", "D"];
  const song = { videoId: "one", durationMs: 180_000 };
  const props = {
    id: "artist:a",
    head: { title: "A mix", line: "A, B, C and others", artworkUrl: null },
    artists,
    listed: [{ source: "stream", song }],
    songs: [song],
  } as unknown as ComponentProps<typeof YtSongList>;
  let tree!: ReactTestRenderer;
  const draw = (width: number) => {
    Object.assign(globalThis, { waveWindowWidth: width });
    act(() => {
      const page = createElement(YtSongList, props);
      if (tree) tree.update(page);
      else tree = create(page);
    });
  };
  const sizes = () => tree.root.findAllByType("portrait" as never).map((p) => p.props.size);
  try {
    draw(360);
    assert.deepEqual(sizes(), [96, 96, 96, 96]);
    assert.ok(lines(tree).includes("1 song · 3 min"));
    assert.equal(tree.root.findByType("action" as never).props.action.label, "Download");
    act(() => {
      tree.root.findByProps({ label: "Names only" }).props.onPress();
    });
    assert.deepEqual(sizes(), []);
    assert.ok(lines(tree).includes("A, B, C and others"));
    assert.ok(lines(tree).includes("1 song · 3 min"));
    act(() => {
      tree.root.findByProps({ label: "Show artists" }).props.onPress();
    });
    draw(324);
    assert.deepEqual(sizes(), [84, 84, 84, 84]);
  } finally {
    act(() => tree?.unmount());
  }
});

test("a mix translates portrait and spoken names while looking up the original artist", () => {
  const song = { videoId: "one", durationMs: 180_000 };
  const props = {
    id: "artist:a",
    head: { title: "Mix de A", line: "A, Artista desconhecido, C e outros", artworkUrl: null },
    artists: ["A", "Unknown Artist", "C", "D"],
    listed: [{ source: "stream", song }],
    songs: [song],
  } as unknown as ComponentProps<typeof YtSongList>;
  let tree!: ReactTestRenderer;
  Object.assign(globalThis, { waveHeaderLanguage: "pt-BR" });
  try {
    act(() => {
      tree = create(createElement(YtSongList, props));
    });
    assert.ok(lines(tree).includes("Artista desconhecido"));
    const portraits = tree.root.findAllByType("portrait" as never);
    assert.equal(portraits[1]!.props.name, "Unknown Artist");
    act(() => {
      tree.root.findByProps({ label: "Só nomes" }).props.onPress();
    });
    assert.ok(tree.root.findByProps({ accessibilityLabel: "A, Artista desconhecido, C, D" }));
  } finally {
    act(() => tree?.unmount());
    Reflect.deleteProperty(globalThis, "waveHeaderLanguage");
  }
});

test("an empty editable playlist keeps its criteria, saved order and one Edit Rules action", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(SmartPlaylistScreen));
  });
  try {
    const press = (label: string) =>
      act(() => {
        tree.root.findByProps({ label }).props.onPress();
      });
    assert.equal(tree.root.findAllByProps({ label: "Edit Rules" }).length, 1);
    press("View criteria");
    assert.ok(lines(tree).includes("Limit · 25 · Most played"));
    assert.ok(lines(tree).includes("Songs that match any rule"));
    assert.equal(tree.root.findAllByProps({ label: "Edit Rules" }).length, 1);
    press("Hide criteria");
    assert.ok(!lines(tree).includes("Limit · 25 · Most played"));
  } finally {
    act(() => tree.unmount());
  }
});

test("the original page explains the inclusive cutoff and keeps the count when expanded", () => {
  const song = { source: "library", track: { id: 1, path: "one" } };
  Object.assign(globalThis, { waveHeaderPlaylist: { ...playlist, songs: [song], rules: null } });
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(createElement(SmartPlaylistScreen));
    });
    assert.ok(lines(tree).includes("Favorites you haven't played in at least 6 months."));
    assert.ok(lines(tree).includes("1 song · 3 min"));
    act(() => {
      tree.root.findByProps({ label: "View criteria" }).props.onPress();
    });
    assert.ok(lines(tree).includes("1 song · 3 min"));
    assert.ok(lines(tree).includes("Last played 6\u00a0months ago or earlier"));
  } finally {
    act(() => tree?.unmount());
    Object.assign(globalThis, { waveHeaderPlaylist: playlist });
  }
});

test("a release split by the offline order keeps its line over each part, and a tap plays the row's song", async () => {
  const song = (id: string, key: string, first = false) => ({
    source: "stream",
    song: { videoId: id },
    release: { key, first, type: "single", releasedAt: 0 },
  });
  const songs = [song("a1", "a", true), song("a2", "a"), song("b1", "b", true)];
  const phone = globalThis as unknown as {
    waveHeaderPlaylist: unknown;
    waveHeaderRows?: unknown;
    wavePlayed?: { song: { videoId: string } };
    waveHeaderList: { data: { key: string }[]; onPlay: (item: unknown) => void };
  };
  phone.waveHeaderPlaylist = { id: "releases-for-you", status: "ready", songs };
  const shown = async () => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(createElement(SmartPlaylistScreen));
    });
    const { data, onPlay } = phone.waveHeaderList;
    onPlay(data.at(-1));
    act(() => tree.unmount());
    return data.map(({ key }) => key);
  };
  assert.deepEqual(await shown(), ["ra", "sa1", "sa2", "rb", "sb1"]);
  phone.waveHeaderRows = [songs[1], songs[2], songs[0]];
  assert.deepEqual(await shown(), ["ra", "sa2", "rb", "sb1", "ra:others", "sa1"]);
  assert.equal(phone.wavePlayed?.song.videoId, "a1");
  delete phone.waveHeaderRows;
  phone.waveHeaderPlaylist = playlist;
});
