import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { PlaylistEntryRow, PlaylistRow } from "@wave/client";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { ViewportUpdate } from "./viewportDelta.ts";

const state = {
  swipes: { enabled: true, left: "remove", right: "playNext" },
  online: true,
  enabled: true,
  finding: false,
  moves: [] as number[][],
  published: [] as ViewportUpdate[],
  ran: [] as string[],
  menus: [] as string[],
  facts: new Map([[2, { graveyard: false, downloadable: true }]]),
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, viewportTest: state });
const [{ PlaylistViewportExperiment, PlaylistDetailViewport }] = await loadWithStubs<
  [typeof import("./PlaylistViewportExperiment.tsx")]
>([import.meta.resolve("./PlaylistViewportExperiment.tsx")], {
  expo: stubModule('export const requireNativeView=()=>"viewport"'),
  "react-native": stubModule('export const processColor=()=>0, View="view"'),
  "@/theme/useThemeColor": stubModule(
    'export const useThemeColor=()=>["a","b","c","d","e","f","g"]',
  ),
  "@/native/waveAccount": stubModule("export const WaveAccount={addListener:()=>({remove(){}})}"),
  "@/native/waveNative": stubModule(
    `export const online=()=>globalThis.viewportTest.online,subscribeConnectivity=()=>{},
     WaveNative={publishPlaylistViewport:(source,update)=>{globalThis.viewportTest.published.push(update);return Promise.resolve(true)},releasePlaylistViewport:()=>{}}`,
  ),
  "@/sync/waveSignedIn": stubModule("export const waveAccountNow=()=>null"),
  "@/perf/perf": stubModule("export const perfMark=()=>{}"),
  "@/localisation/localisation": stubModule(
    'export const useLocalisation=()=>({language:"en",strings:{collaborativePage:{libraryDetail:()=>"Shared",changed:"Changed"},settings:{more:"More"},playlists:{moveUp:"Up",moveDown:"Down",cancel:"Cancel"},itemActions:{labels:{select:"Select"}}}})',
  ),
  "@/collaboration/collaborativePlaylists": stubModule(
    "export const useCollaborations=()=>new Map()",
  ),
  "@/settings/swipeActions": stubModule(
    "export const useSwipeSettings=()=>globalThis.viewportTest.swipes, swipeSettingsNow=useSwipeSettings",
  ),
  "@/library/routes": stubModule('export const useCurrentPath=()=>"/playlist"'),
  "@/settings/lyricsAndGenre": stubModule(
    "export const lyricsAndGenreLookupsEnabled=()=>true,useLyricsAndGenreLookupsEnabled=lyricsAndGenreLookupsEnabled",
  ),
  "@/library/dislikes": stubModule("export const useDislikedSongs=()=>new Set()"),
  "@/ytmusic/routes": stubModule("export const ytAlbumPageHere=()=>null"),
  "@/ytmusic/streamedArtist": stubModule(
    'export const streamedArtistContextNow=()=>({here:"/playlist",artists:[]})',
  ),
  "@/ytmusic/libraryFinder": stubModule("export const knownLibraryFinder=()=>null"),
  "@/ytmusic/listDownloadProgress": stubModule(
    'export const useListDownloadLines=()=>new Map([["playlist:3",{en:"Downloading · 1 of 4"}]])',
  ),
  "@/settings/ytMusic": stubModule(
    "export const ytMusicEnabled=()=>globalThis.viewportTest.enabled,useYtMusicEnabled=ytMusicEnabled",
  ),
  "@/library/favorites": stubModule(
    'export const useFavoriteIds=()=>new Set([7]),useFavoriteWithoutFileVideos=()=>new Set(["abc"])',
  ),
  "@/playback/hooks": stubModule('export const useCurrentPlayingIds=()=>new Set(["7"])'),
  "@/playback/itemActions": stubModule(
    `export const planSongNow=()=>[{action:"playNext"},{action:"favorite"}],
     songMenuActions=()=>[{action:"favorite",onPress:()=>globalThis.viewportTest.ran.push("favorite")}]`,
  ),
  "@/playback/PlayHistory": stubModule(
    "export const unavailableStreamedVideos={get:()=>new Set()}",
  ),
  "@/ytmusic/YtDownloads": stubModule(
    "export const useSongListDownloads=()=>({jobs:[]}),useOwnerPause=()=>({all:false,groups:[]}),downloadGroupControlsNow=()=>null",
  ),
  "@/lib/screenSight": stubModule("export const useSightedStore=(_,read)=>read()"),
  "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs=()=>110"),
  "./TrackList": stubModule('export const songCount=()=>"3 songs"'),
  "./FindInPlaylist": stubModule(
    'export const FindFrame="frame",FindHead="header",useFindInList=rows=>({shown:rows,found:globalThis.viewportTest.finding?[0]:null,query:"",initialOffset:0})',
  ),
  "./playlistOrder": stubModule(
    "export const moveShownPlaylist=(ids,a,b)=>globalThis.viewportTest.moves.push([...ids,a,b])",
  ),
  "./playlistsMenuFacts": stubModule(
    "export const usePlaylistsMenuFacts=()=>globalThis.viewportTest.facts",
  ),
  "./playlistRowMenus": stubModule(
    `export const playlistRowMenuEntries=(playlist,facts)=>[{action:"play"},
       ...(facts?.downloadable?[{action:"downloadPlaylist",label:"Download Playlist"}]:[]),{action:"select"}],
     menuRowsCache=()=>(entries)=>entries.map(e=>({action:e.action,label:e.label??e.action,destructive:false,enabled:true})),
     runPlaylistRowMenu=(playlist,action)=>globalThis.viewportTest.menus.push(action+playlist.id)`,
  ),
});

const lastUpdate = () => state.published.at(-1)!;
const scope = () => state.published.toReversed().find((update) => update.mode)!.mode!.scope;

const playlist = (id: number): PlaylistRow => ({
  id,
  name: String(id),
  sort: String(id),
  createdAt: 0,
  lastEntryAddedAt: null,
  trackCount: 3,
  durationMs: 0,
  unavailableCount: 0,
  artworkPaths: [],
  hasImage: false,
  thumbPaths: ["https://example.com/private", "/local"],
});

const sharedList = (ids: number[]) =>
  createElement(PlaylistViewportExperiment, {
    collaborations: new Map([[3, { unseen: true }]]),
    header: null,
    lead: null,
    layout: "list",
    playlists: ids.map(playlist),
    onSelect: () => {},
    onOpen: () => {},
  });

test("Playlists publish every row once as typed columns, with each playlist's whole menu", async () => {
  state.published = [];
  state.enabled = false;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(sharedList([3, 2, 1]));
  });
  const first = lastUpdate();
  assert.equal(typeof first, "object");
  assert.deepEqual(first.order, [3, 2, 1]);
  assert.deepEqual(first.rows?.covers[0], ["/local"]);
  // A playlist's download line stands in its detail; the unseen change is said aloud.
  assert.equal(first.rows?.details[0], "● Downloading · 1 of 4");
  assert.equal(first.rows?.descriptions[0], "3, Downloading · 1 of 4, Changed");
  // Two menus for three playlists: the downloadable one's has Download Playlist.
  assert.equal(first.menus.length, 2);
  const two = first.rows!.ids.indexOf(2);
  assert.deepEqual(
    first.menus[first.rows!.menus[two]!]!.map((row) => row.action),
    ["play", "downloadPlaylist", "select"],
  );
  // The same list again sends nothing.
  const count = state.published.length;
  await act(async () => tree.update(sharedList([3, 2, 1])));
  assert.equal(state.published.length, count);
  await act(async () => tree.unmount());
});

test("a menu row runs only on the plan the native host drew, and moves only in displayed order", async () => {
  state.published = [];
  state.moves = [];
  state.menus = [];
  state.finding = false;
  let tree!: ReactTestRenderer;
  const opened: number[] = [];
  const list = (ids: number[]) =>
    createElement(PlaylistViewportExperiment, {
      header: null,
      lead: null,
      layout: "list",
      playlists: ids.map(playlist),
      onSelect: () => {},
      onOpen: (p) => opened.push(p.id),
    });
  await act(async () => {
    tree = create(list([3, 2, 1]));
  });
  const view = () => tree.root.findByType("viewport" as never).props;
  const item = (id: number) => `playlist:${id}@${scope()}`;
  const send = (event: Record<string, unknown>) =>
    view().onCommand({ nativeEvent: { scope: scope(), atMs: 1, ...event } });
  send({ gesture: 1, id: 2, action: "downloadPlaylist", item: item(2), revision: 1 });
  // A repeated gesture, a stale revision and an action off the plan are refused.
  send({ gesture: 1, id: 2, action: "downloadPlaylist", item: item(2), revision: 1 });
  send({ gesture: 2, id: 2, action: "downloadPlaylist", item: item(2), revision: 9 });
  send({ gesture: 3, id: 1, action: "downloadPlaylist", item: item(1), revision: 1 });
  send({ gesture: 4, id: 2, action: "moveUp", item: item(2), revision: 1 });
  assert.deepEqual(state.menus, ["downloadPlaylist2"]);
  assert.deepEqual(state.moves, [[3, 2, 1, 1, 0]]);
  // The first row's plan has no Move Up.
  send({ gesture: 5, id: 3, action: "moveUp", item: item(3), revision: 1 });
  const drop = { gesture: 6, id: 3, action: "move", from: 0, to: 2, targetId: 1 };
  send(drop);
  send({ ...drop, gesture: 7, targetId: 2 });
  assert.deepEqual(state.moves, [
    [3, 2, 1, 1, 0],
    [3, 2, 1, 0, 2],
  ]);
  const staleScope = scope();
  state.finding = true;
  await act(async () => tree.update(list([2])));
  assert.notEqual(scope(), staleScope);
  send({ gesture: 8, id: 2, action: "move", from: 0, to: 0, targetId: 2 });
  view().onCommand({ nativeEvent: { scope: staleScope, gesture: 9, id: 2, action: "open" } });
  send({ gesture: 10, id: 2, action: "open" });
  assert.equal(state.moves.length, 2);
  assert.deepEqual(opened, [2]);
  state.finding = false;
  await act(async () => tree.unmount());
});

const library = (itemId: number, songId = 7) =>
  ({
    itemId,
    source: "library",
    track: { id: songId, path: "file", title: "track", artist: "artist", durationMs: 60000 },
  }) as unknown as PlaylistEntryRow;

const longDetail = (items: readonly PlaylistEntryRow[]) =>
  createElement(PlaylistDetailViewport, {
    items,
    finding: false,
    reorderable: true,
    onAction: () => {},
  });

test("a long playlist is published whole, and a change sends only its row", async () => {
  state.published = [];
  let tree!: ReactTestRenderer;
  const large = Array.from({ length: 10_000 }, (_, i) => library(i, i + 100));
  await act(async () => {
    tree = create(longDetail(large));
  });
  assert.equal(lastUpdate().order?.length, 10_000);
  assert.equal(lastUpdate().rows?.ids.length, 10_000);
  // Song 7 plays: only the row playing it is sent again.
  const next = large.map((item, i) => (i === 8_000 ? library(8_000, 7) : item));
  await act(async () => tree.update(longDetail(next)));
  assert.deepEqual(lastUpdate().rows?.ids, [8_000]);
  assert.equal(lastUpdate().order, null);
  await act(async () => tree.unmount());
});

test("rows' menus are planned where the list asks, and a hold before them opens the React menu", async () => {
  state.published = [];
  state.ran = [];
  let tree!: ReactTestRenderer;
  const calls: string[] = [];
  const items = [41, 42, 43].map((id) => library(id));
  await act(async () => {
    tree = create(
      createElement(PlaylistDetailViewport, {
        items,
        finding: false,
        reorderable: true,
        menuTargetOf: () => ({ kind: "track" as const, items: [] }),
        onAction: (item, action) => calls.push(action + item.itemId),
      }),
    );
  });
  const view = () => tree.root.findByType("viewport" as never).props;
  assert.ok(lastUpdate().rows!.menus.every((menu) => menu === -1));
  view().onCommand({ nativeEvent: { scope: scope(), gesture: 1, id: 42, action: "hold" } });
  assert.deepEqual(calls, ["more42"]);
  await act(async () => view().onNeedMenus({ nativeEvent: { first: 1, last: 1, scope: scope() } }));
  assert.equal(lastUpdate().menus.length, 1);
  assert.deepEqual(
    lastUpdate().menus[0]!.map((row) => row.action),
    ["playNext", "favorite"],
  );
  view().onCommand({
    nativeEvent: {
      scope: scope(),
      gesture: 2,
      id: 42,
      action: "favorite",
      item: `song:42@${scope()}`,
      revision: lastUpdate().revision,
    },
  });
  assert.deepEqual(state.ran, ["favorite"]);
  await act(async () => tree.unmount());
});

test("mixed rows keep their marks and swipes while streamed playback loses connectivity", async () => {
  state.enabled = true;
  state.online = true;
  state.published = [];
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
  ] as unknown as PlaylistEntryRow[];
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
  const first = lastUpdate();
  const flags = first.rows!.flags;
  assert.deepEqual(first.rows!.ids, [5, 6, 7, 8]);
  assert.ok(flags[0]! & 2, "the starred stream");
  assert.ok(flags[1]! & 1, "the playing song");
  assert.ok(flags[1]! & 4, "the downloaded song");
  assert.ok(flags[3]! & 16, "the dimmed unavailable entry");
  assert.equal(first.mode?.reorderable, false);
  const swipe = (column: "left" | "right", at: number) => {
    const index = first.rows![column][at]!;
    return index < 0 ? null : first.swipes[index]!.action;
  };
  assert.equal(swipe("left", 3), "removeFromPlaylist");
  assert.equal(swipe("right", 3), null);
  let gesture = 0;
  const send = (id: number, action: string) =>
    props().onCommand({ nativeEvent: { gesture: ++gesture, scope: scope(), id, action } });
  send(8, "left:removeFromPlaylist");
  send(5, "left:removeFromPlaylist");
  send(6, "right:playNext");
  send(6, "right:removeFromPlaylist");
  send(8, "right:playNext");
  assert.deepEqual(calls.splice(0), ["undo8", "undo5", "playNext6"]);
  state.swipes = { ...state.swipes, enabled: false };
  send(8, "left:removeFromPlaylist");
  assert.deepEqual(calls, []);
  state.swipes = { ...state.swipes, enabled: true };
  send(5, "open");
  state.online = false;
  send(5, "right:playNext");
  send(5, "open");
  send(7, "open");
  send(6, "open");
  send(5, "moveDown");
  send(8, "select");
  assert.deepEqual(calls, ["open5", "open6"]);
  state.online = true;
  await act(async () => tree.unmount());
});

test("a list opened again restores where it rested, and never where Find left it", async () => {
  state.published = [];
  const items = Array.from({ length: 400 }, (_, i) => library(i, i + 1000));
  const detail = (finding = false) =>
    createElement(PlaylistDetailViewport, {
      items: finding ? items.slice(1, 3) : items,
      finding,
      reorderable: true,
      restoreKey: "playlist:restore",
      onAction: () => {},
    });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(detail());
  });
  const props = () => tree.root.findByType("viewport" as never).props;
  props().onAnchor({ nativeEvent: { anchorId: 240, offset: -17 } });
  await act(async () => tree.update(detail(true)));
  props().onAnchor({ nativeEvent: { anchorId: 2, offset: 0 } });
  await act(async () => tree.unmount());
  await act(async () => {
    tree = create(detail());
  });
  assert.equal(lastUpdate().restoreId, 240);
  assert.equal(lastUpdate().restoreOffset, -17);
  await act(async () => tree.unmount());
});
