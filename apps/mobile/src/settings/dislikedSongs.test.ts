import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create } from "react-test-renderer";
import type { SongRow } from "@wave/client";
import type { DislikedSongRow } from "@wave/core";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";
import type { SongListProps } from "../songs/SongList.tsx";

// Disliked songs' rows (#2669): what each shows, that a tap plays its song alone, and that Remove
// is the only thing on the page that takes a dislike away.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Row = DislikedSongRow<SongRow>;
interface Page {
  rows: readonly Row[] | null;
  list: SongListProps<Row> | null;
  /** What `playPlaylist` answers: a notice, or null when it plays. */
  notice: string | null;
  readonly plays: unknown[][];
  readonly toasts: string[];
  readonly removed: string[];
}
const page: Page = { rows: [], list: null, notice: null, plays: [], toasts: [], removed: [] };
Object.assign(globalThis, { dislikedSongsTest: page });
const PAGE = "globalThis.dislikedSongsTest";

const at = (path: string) => import.meta.resolve(path);
const urls = [
  at("../app/settings/disliked-songs.tsx"),
  at("./dislikedSongs.ts"),
  at("../songs/mixedSongs.ts"),
];
const [{ default: Screen }, { dislikedSongEntry, playDislikedSong }] = await loadWithStubs<
  [typeof import("../app/settings/disliked-songs.tsx"), typeof import("./dislikedSongs.ts")]
>([urls[0]!, urls[1]!], {
  ...nativeStubs(),
  ...stubImports(
    urls,
    /^react$|^@wave\/|^@\/settings\/dislikedSongs$|^@\/songs\/mixedSongs$|songListSources$/,
    {
      "react-native": { View: '"view"' },
      "@/catalog/grid": { CELL: "8", grid: "{ margin: 24 }" },
      "@/songs/SongList": { SongList: `(props) => { ${PAGE}.list = props; return null; }` },
      "@/settings/SettingsPage": {
        SettingsEditorScreen: "({ children }) => children",
        SECTION_GAP: "40",
      },
      "@/components/TextButton": { TextButton: '"button"' },
      "@/library/dislikedSongList": { useDislikedSongList: `() => ${PAGE}.rows` },
      "@/library/dislikeSongs": { removeDislike: `async (key) => { ${PAGE}.removed.push(key); }` },
      "@/lib/useListScroll": { useListScroll: "() => ({ listProps: {} })" },
      "@/lib/screenTiming": { useScreenContent: "() => {}" },
      "@/chrome/previewBarRoom": { usePreviewBarRoom: "() => 0" },
      "@/localisation/localisation": {
        useLocalisation: `() => ({ strings: { settings: {
          remove: "Remove", removeDislikeOf: (title) => "Remove dislike, " + title,
        } } })`,
      },
      "@/overlay/toast": { showToast: `async (text) => { ${PAGE}.toasts.push(text); }` },
      "@/playback/actions": {
        playPlaylist: `async (...args) => { ${PAGE}.plays.push(args); return ${PAGE}.notice; }`,
      },
    },
  ),
});

const listed = { title: "Glass Tide", artists: ["Night Ferry"], album: null, durationMs: 200_000 };
const row = (key: string, song: Row["song"]): Row => ({
  key,
  title: "Glass Tide",
  artist: "Night Ferry",
  song,
});
const track = { id: 7, title: "Glass Tide", path: null, artistIds: [1] } as unknown as SongRow;
const inLibrary = row("7", { source: "library", track });
const streamed = row("yt:tide", {
  source: "stream",
  song: { ...listed, videoId: "tide", artworkUrl: null, explicit: false, albumId: null },
});
const deleted = row("9", { source: "unsearched", song: { ...listed, artworkUrl: null } });

beforeEach(() => {
  Object.assign(page, { rows: [inLibrary, streamed, deleted], list: null, notice: null });
  for (const said of [page.plays, page.toasts, page.removed]) said.length = 0;
});

test("a row is its song's, a YT Music song's held back while it can't play", () => {
  assert.deepEqual(
    [inLibrary, streamed, deleted].map((song) => {
      const { source, gated = false, facts } = dislikedSongEntry(song);
      return [source.kind, gated, facts?.missing ?? false];
    }),
    [
      ["library", false, true],
      ["ytMusic", true, false],
      ["unsearched", false, false],
    ],
  );
});

test("a tap plays the song alone and leaves its dislike", async () => {
  await playDislikedSong(streamed);
  assert.deepEqual(page.plays, [[[streamed.song], 0, { kind: "search", id: null }]]);
  assert.deepEqual(page.removed, []);
  assert.deepEqual(page.toasts, []);
});

test("a song that can't play says why", async () => {
  page.notice = "YT Music is off";
  await playDislikedSong(deleted);
  assert.deepEqual(page.toasts, ["YT Music is off"]);
});

test("each row has its own Remove and looks no cover up", async () => {
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(createElement(Screen));
  });
  const shown = createElement("row", {
    title: "Glass Tide",
    coverArtist: "Night Ferry",
    trailing: true,
    onLongPress: () => {},
  } as object);
  const { props } = page.list!.decorateRow!(shown, streamed, 1) as ReactElement<{
    readonly accessory: ReactElement;
    readonly coverArtist: unknown;
    readonly onLongPress: unknown;
    readonly trailing: boolean;
  }>;
  assert.deepEqual(
    [props.coverArtist, props.onLongPress, props.trailing],
    [undefined, undefined, false],
  );
  await act(async () => tree.update(props.accessory));
  const button = tree.root.findByType("button" as never);
  assert.equal(button.props.accessibilityLabel, "Remove dislike, Glass Tide");
  await act(async () => button.props.onPress());
  assert.deepEqual(page.removed, ["yt:tide"]);
  assert.deepEqual(page.plays, []);
  await act(async () => tree.unmount());
});
