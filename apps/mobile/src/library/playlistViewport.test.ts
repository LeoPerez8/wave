import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { PlaylistRow } from "@wave/client";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
const state = {
  swipes: { enabled: true, left: "remove", right: "playNext" },
  online: true,
  enabled: true,
  finding: false,
  moves: [] as number[][],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, viewportTest: state });
const [{ PlaylistViewportExperiment, PlaylistDetailViewport }] = await loadWithStubs<
  [typeof import("./PlaylistViewportExperiment.tsx")]
>([import.meta.resolve("./PlaylistViewportExperiment.tsx")], {
  expo: stubModule('export const requireNativeView=()=>"viewport"'),
  "react-native": stubModule("export const processColor=()=>0"),
  "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>["a","b","c"]'),
  "@/native/waveAccount": stubModule("export const WaveAccount={addListener:()=>({remove(){}})}"),
  "@/sync/waveSignedIn": stubModule("export const waveAccountNow=()=>null"),
  "@/perf/perf": stubModule("export const perfMark=()=>{}"),
  "@/localisation/localisation": stubModule(
    'export const useLocalisation=()=>({strings:{collaborativePage:{libraryDetail:()=>"Shared",changed:"Changed"},settings:{more:"More"},playlists:{moveUp:"Up",moveDown:"Down",cancel:"Cancel"},itemActions:{labels:{select:"Select"}}}})',
  ),

  "@/settings/swipeActions": stubModule(
    "export const useSwipeSettings=()=>globalThis.viewportTest.swipes, swipeSettingsNow=useSwipeSettings",
  ),
  "@/library/dislikes": stubModule("export const useDislikedSongs=()=>new Set()"),
  "@/library/routes": stubModule('export const useCurrentPath=()=>"/playlist"'),
  "@/settings/lyricsAndGenre": stubModule("export const lyricsAndGenreLookupsEnabled=()=>true"),
  "@/ytmusic/libraryFinder": stubModule("export const knownLibraryFinder=()=>null"),
  "@/ytmusic/routes": stubModule("export const ytAlbumPageHere=()=>null"),
  "@/ytmusic/streamedArtist": stubModule(
    'export const streamedArtistContextNow=()=>({here:"/playlist",artists:[]})',
  ),
  "@/settings/ytMusic": stubModule(
    "export const ytMusicEnabled=()=>globalThis.viewportTest.enabled,useYtMusicEnabled=ytMusicEnabled",
  ),
  "@/library/favorites": stubModule(
    'export const useFavoriteIds=()=>new Set([7]),useFavoriteWithoutFileVideos=()=>new Set(["abc"])',
  ),
  "@/playback/hooks": stubModule('export const useCurrentPlayingIds=()=>new Set(["7"])'),
  "@/playback/PlayHistory": stubModule(
    "export const unavailableStreamedVideos={get:()=>new Set()}",
  ),
  "@/ytmusic/YtDownloads": stubModule("export const useSongListDownloads=()=>({jobs:[]})"),
  "@/native/waveNative": stubModule(
    "export const online=()=>globalThis.viewportTest.online,subscribeConnectivity=()=>{}",
  ),
  "@/lib/screenSight": stubModule("export const useSightedStore=(_,read)=>read()"),
  "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs=()=>110"),
  "./TrackList": stubModule('export const songCount=()=>""'),
  "./FindInPlaylist": stubModule(
    'export const FindFrame="frame",FindHead="header",useFindInList=rows=>({shown:rows,found:globalThis.viewportTest.finding?[0]:null})',
  ),
  "./playlistOrder": stubModule(
    "export const moveShownPlaylist=(ids,a,b)=>globalThis.viewportTest.moves.push([...ids,a,b])",
  ),
});
test("Find suppresses reorder, rejects deleted targets and moves once in displayed order", async () => {
  let tree!: ReactTestRenderer;
  state.enabled = false;
  const opened: number[] = [];
  const list = (ids: number[]) =>
    createElement(PlaylistViewportExperiment, {
      collaborations: new Map([[3, { unseen: true }]]),
      header: null,
      lead: null,
      layout: "list",
      playlists: ids.map(
        (id) =>
          ({
            id,
            name: String(id),
            sort: String(id),
            createdAt: 0,
            lastEntryAddedAt: null,
            trackCount: 0,
            durationMs: 0,
            unavailableCount: 0,
            artworkPaths: [],
            hasImage: false,
            thumbPaths: ["https://example.com/private", "/local"],
          }) satisfies PlaylistRow,
      ),
      onSelect: () => {},
      onHold: () => {},
      onOpen: (p) => opened.push(p.id),
    });
  await act(async () => {
    tree = create(list([3, 2, 1]));
  });
  const view = () => tree.root.findByType("viewport" as never).props;
  assert.deepEqual(JSON.parse(view().rows).items[0].covers, ["/local"]);
  assert.equal(JSON.parse(view().rows).items[0].description, "3, Shared, Changed");
  const scope = JSON.parse(view().menu).scope;
  const send = (
    gesture: number,
    action: string,
    id = 2,
    currentScope = JSON.parse(view().menu).scope,
  ) => view().onCommand({ nativeEvent: { scope: currentScope, id, gesture, action, atMs: 5 } });
  send(1, "moveUp");
  send(1, "moveUp");
  const drop = { scope, gesture: 2, id: 3, action: "move", from: 0, to: 2, targetId: 1 };
  for (const event of [
    drop,
    drop,
    { ...drop, gesture: 3, targetId: 2 },
    { ...drop, gesture: 4, from: 2 },
  ])
    view().onCommand({ nativeEvent: event });
  state.finding = true;
  await act(async () => tree.update(list([2])));
  send(2, "moveDown");
  await act(async () => tree.update(list([3])));
  send(3, "open");
  send(4, "open", 3, scope);
  send(5, "open", 3);
  assert.deepEqual(state.moves, [
    [3, 2, 1, 1, 0],
    [3, 2, 1, 0, 2],
  ]);
  assert.deepEqual(opened, [3]);
  await act(async () => tree.unmount());
});
test("two copies of a track keep separate item ids for playback and selection", async () => {
  const calls: number[] = [];
  let tree!: ReactTestRenderer;
  const items = [41, 42].map((itemId) => ({
    itemId,
    source: "library",
    track: { id: 7, title: "track", artist: "artist", thumbPath: null },
  })) as unknown as import("@wave/client").PlaylistEntryRow[];
  await act(async () => {
    tree = create(
      createElement(PlaylistDetailViewport, {
        items,
        finding: false,
        reorderable: true,
        onAction: (item) => calls.push(item.itemId),
      }),
    );
  });
  const { rows, menu, onCommand } = tree.root.findByType("viewport" as never).props;
  assert.deepEqual(
    JSON.parse(rows).items.map((r: { id: number }) => r.id),
    [41, 42],
  );
  for (const [gesture, id, action] of [
    [1, 42, "open"],
    [2, 41, "select"],
    [3, 7, "open"],
  ]) {
    onCommand({ nativeEvent: { gesture, id, action, scope: JSON.parse(menu).scope } });
  }
  assert.deepEqual(calls, [42, 41]);
  const large = Array.from({ length: 10000 }, (_, i) => ({ ...items[0]!, itemId: i }));
  await act(async () =>
    tree.update(
      createElement(PlaylistDetailViewport, {
        items: large,
        finding: false,
        reorderable: true,
        onAction: () => {},
      }),
    ),
  );
  const view = () => tree.root.findByType("viewport" as never).props;
  assert.equal(JSON.parse(view().rows).items.length, 128);
  await act(async () =>
    view().onRange({ nativeEvent: { first: 8000, scope: JSON.parse(view().menu).scope } }),
  );
  const page = JSON.parse(view().rows);
  assert.equal(page.total, 10000);
  assert.equal(page.items[8000 - page.start].id, 8000);
  assert.equal(page.items.length, 128);
  const staleScope = JSON.parse(view().menu).scope;
  const toggled: number[] = [];
  await act(async () =>
    tree.update(
      createElement(PlaylistDetailViewport, {
        items: large,
        finding: false,
        reorderable: true,
        selection: {
          selecting: true,
          isChecked: (item) => item.itemId === 8000,
          toggle: (item) => toggled.push(item.itemId),
        },
        onAction: () => assert.fail("selection must not start playback"),
      }),
    ),
  );
  const current = JSON.parse(view().menu);
  assert.equal(current.reorderable, false);
  assert.deepEqual(current.checked, [8000]);
  assert.equal(JSON.parse(view().rows).start, page.start);
  for (const [scope, gesture] of [
    [staleScope, 6],
    [current.scope, 7],
    [current.scope, 7],
  ]) {
    view().onCommand({ nativeEvent: { scope, gesture, id: 8000, action: "open" } });
  }
  assert.deepEqual(toggled, [8000]);
  await act(async () => tree.unmount());
});

test("mixed rows keep their slots, marks and menu while streamed playback loses connectivity", async () => {
  state.enabled = true;
  const calls: string[] = [];
  const song = {
    videoId: "abc",
    title: "Stream",
    artists: ["Singer"],
    album: null,
    durationMs: 60000,
    artworkUrl: "https://example.com/cover",
  };
  const items = [
    { itemId: 5, source: "stream", song },
    {
      itemId: 6,
      source: "library",
      track: { id: 7, path: "file", title: "Local", artist: "Singer", durationMs: 60000 },
    },
    { itemId: 7, source: "unsearched", song },
    { itemId: 8, source: "unavailable", song: { ...song, reason: "notFound" } },
  ] as unknown as import("@wave/client").PlaylistEntryRow[];
  const detail = () =>
    createElement(PlaylistDetailViewport, {
      items,
      finding: true,
      reorderable: true,
      onAction: (item, action) => calls.push(action + item.itemId),
      entryOf: (item) => ({
        source:
          item.source === "library"
            ? { kind: "library", song: item.track }
            : item.source === "stream"
              ? { kind: "ytMusic", song: item.song }
              : item.source === "unsearched"
                ? { kind: "unsearched", song: item.song }
                : { kind: "unavailable", song: item.song },
        facts: { inPlaylist: true },
      }),
      onSongRemove: (item) => calls.push("undo" + item.itemId),
      onSongSwipe: (item, action) => calls.push(action + item.itemId),
    });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(detail());
  });
  const props = () => tree.root.findByType("viewport" as never).props;
  const rows = () => JSON.parse(props().rows).items;
  assert.deepEqual(
    rows().map((row: { id: number }) => row.id),
    [5, 6, 7, 8],
  );
  assert.equal(rows()[0].starred, true);
  assert.equal(rows()[1].playing, true);
  assert.equal(rows()[1].downloaded, true);
  assert.equal(rows()[3].dimmed, true);
  assert.equal(JSON.parse(props().menu).reorderable, false);
  let gesture = 0;
  const send = (id: number, action: string) =>
    props().onCommand({
      nativeEvent: { gesture: ++gesture, scope: JSON.parse(props().menu).scope, id, action },
    });
  assert.equal(rows()[3].left.action, "removeFromPlaylist");
  assert.equal(rows()[3].right, null);
  send(8, "left:removeFromPlaylist");
  props().onCommand({
    nativeEvent: {
      gesture,
      scope: JSON.parse(props().menu).scope,
      id: 8,
      action: "left:removeFromPlaylist",
    },
  });
  send(5, "left:removeFromPlaylist");
  send(6, "right:playNext");
  send(6, "right:removeFromPlaylist");
  send(8, "right:playNext");
  assert.deepEqual(calls.splice(0), ["undo8", "undo5", "playNext6"]);
  const stale = props();
  state.swipes = { ...state.swipes, enabled: false };
  send(8, "left:removeFromPlaylist");
  await act(async () => tree.update(detail()));
  assert.equal(rows()[1].right, null);
  stale.onCommand({
    nativeEvent: {
      gesture: ++gesture,
      scope: JSON.parse(stale.menu).scope,
      id: 6,
      action: "right:playNext",
    },
  });
  assert.deepEqual(calls, []);
  state.swipes = { ...state.swipes, enabled: true };
  await act(async () => tree.update(detail()));
  send(5, "open");
  state.online = false;
  send(5, "right:playNext");
  send(5, "open");
  send(7, "open");
  send(6, "open");
  send(5, "more");
  send(5, "moveDown");
  send(8, "select");
  await act(async () => tree.update(detail()));
  assert.equal(rows()[0].dimmed, true);
  state.enabled = false;
  state.online = true;
  await act(async () => tree.update(detail()));
  assert.deepEqual(rows()[0].covers, []);
  assert.deepEqual(calls, ["open5", "open6", "more5"]);
  await act(async () => tree.unmount());
});

test("eviction restores the same unfiltered page and pixel offset, ignoring stale search callbacks", async () => {
  const items = Array.from({ length: 400 }, (_, itemId) => ({
    itemId,
    source: "library",
    track: { id: itemId, title: "Title", artist: "Artist", durationMs: 60000 },
  })) as unknown as import("@wave/client").PlaylistEntryRow[];
  const calls: number[] = [];
  const detail = (finding = false) =>
    createElement(PlaylistDetailViewport, {
      items: finding ? items.slice(1, 3) : items,
      finding,
      reorderable: true,
      onAction: (item) => calls.push(item.itemId),
    });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(detail());
  });
  const props = () => tree.root.findByType("viewport" as never).props;
  const range = (first: number, extra = {}) =>
    props().onRange({ nativeEvent: { first, ...extra, scope: JSON.parse(props().menu).scope } });
  const oldPage = props();
  await act(async () => range(240));
  oldPage.onCommand({
    nativeEvent: { scope: JSON.parse(oldPage.menu).scope, gesture: 1, action: "open", id: 1 },
  });
  assert.deepEqual(calls, []);
  await act(async () => range(240, { anchorId: 240, offset: -17 }));
  const before = props();
  await act(async () => tree.update(detail(true)));
  before.onCommand({
    nativeEvent: { scope: JSON.parse(before.menu).scope, gesture: 1, action: "open", id: 240 },
  });
  assert.deepEqual(calls, []);
  await act(async () => tree.unmount());
  await act(async () => {
    tree = create(detail());
  });
  const page = JSON.parse(props().rows);
  assert.equal(page.start, 208);
  assert.deepEqual(page.restore, { first: 240, anchorId: 240, offset: -17 });
  await act(async () => tree.unmount());
});
