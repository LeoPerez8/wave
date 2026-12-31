import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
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
  facts: new Map([[2, { downloadable: true, allDownloaded: false }]]),
  marks: [] as [string, Record<string, unknown>][],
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
  "@/perf/perf": stubModule(
    "export const PERF_ENABLED=true,PERF_PAYLOAD_BYTES=true,perfMark=(name,detail)=>globalThis.viewportTest.marks.push([name,JSON.parse(detail)])",
  ),
  "@/localisation/localisation": stubModule(
    'export const useLocalisation=()=>({language:"en",strings:{collaborativePage:{libraryDetail:()=>"Shared",changed:"Changed"},settings:{more:"More"},playlists:{moveUp:"Up",moveDown:"Down",cancel:"Cancel"},itemActions:{labels:{select:"Select"}}}})',
  ),
  "@/collaboration/collaborativePlaylists": stubModule(
    "export const useCollaborations=()=>new Map()",
  ),
  "@/settings/swipeActions": stubModule(
    "export const useSwipeSettings=()=>globalThis.viewportTest.swipes, swipeSettingsNow=useSwipeSettings",
  ),
  "@/library/routes": stubModule(
    'export const useCurrentPath=()=>"/playlist",useCurrentRoute=pick=>pick({pathname:"/playlist",params:{}}); export const currentRouteNow=()=>({pathname:"/playlist",params:{}})',
  ),
  "@/settings/lyricsAndGenre": stubModule(
    "export const lyricsAndGenreLookupsEnabled=()=>true,useLyricsAndGenreLookupsEnabled=lyricsAndGenreLookupsEnabled",
  ),
  "@/library/dislikes": stubModule("export const useDislikedSongs=()=>new Set()"),
  "@/ytmusic/routes": stubModule("export const ytAlbumPageHere=()=>null"),
  "@/ytmusic/streamedArtist": stubModule(
    'export const streamedArtistContextNow=()=>({here:"/playlist",artists:[]})',
  ),
  "@/ytmusic/libraryFinder": stubModule(
    "export const knownLibraryFinder=()=>null; const none={read:()=>null}; export const useBuiltLibraryFinders=()=>none;",
  ),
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
    `export const songMenuSubjectNow=(target,here,find,options)=>({kind:"track",surface:"menu",here,
       selectable:options.selectable,onlineLookups:true,missingSound:options.missingSound,items:target.items.map(item=>({albumId:item.song?.id,artistIds:[item.song?.id],
       favorite:options.marks.favorites.has(item.song?.id),inPlaylist:true}))}),
     prepareItemDetails=target=>globalThis.viewportTest.ran.push("details:"+(target.items[0].song?.id??target.items[0].ytSong.videoId)),
     songMenuActions=(target,options,missing)=>[{action:"editSong",onPress:()=>globalThis.viewportTest.ran.push((missing?"edit+fix:":"edit:")+target.items[0].song.id)},{action:"favorite",onPress:()=>globalThis.viewportTest.ran.push("favorite")},
       {action:"addToPlaylist",onPress:()=>globalThis.viewportTest.ran.push("addToPlaylist")}]`,
  ),
  "@/ytmusic/YtSongActions": stubModule(
    `export const ytSongMenuInputsNow=(song,options,find,missingSound)=>({artists:undefined,download:null,inLibrary:false,
       options:{missingSound,inPlaylist:options.playlistItem!==undefined,favorite:false,disliked:false,ytMusic:true,selectable:true}}),
     ytSongMenuChoices=(song,options,missing)=>[{action:"editSong",onPress:()=>globalThis.viewportTest.ran.push((missing?"edit+fix:":"edit:")+song.videoId)},{action:"download",onPress:()=>globalThis.viewportTest.ran.push("yt:download:"+options.playlistItem.itemId)}]`,
  ),
  "./hooks": stubModule(
    'export const useMenuSoundGaps=()=>({ids:new Set([9990]),videos:new Set(["abc"])})',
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
    'export const FindFrame=props=>props.children,FindHead=props=>props.header,useFindInList=rows=>({shown:rows,found:globalThis.viewportTest.finding?[0]:null,query:"",initialOffset:0})',
  ),
  "./playlistOrder": stubModule(
    "const pins=[]; export const moveShownPlaylist=(list,a,b)=>globalThis.viewportTest.moves.push([...list.playlists.map(p=>p.id),a,b]),pinnedPlaylists={useValue:()=>pins}",
  ),
  "./playlistsMenuFacts": stubModule(
    "export const usePlaylistsMenuFacts=()=>globalThis.viewportTest.facts",
  ),
  "./playlistTimeline": stubModule(
    "export const preparePlaylistTimeline=id=>globalThis.viewportTest.menus.push('timeline'+id)",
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
  unknownLengthCount: 0,
  artworkPaths: [],
  hasImage: false,
  thumbPaths: ["https://example.com/private", "/local"],
});

const listed = (ids: number[]) => {
  const playlists = ids.map(playlist);
  return { playlists, sorted: playlists, pinnedCount: 0 };
};

const sharedList = (ids: number[], header: ReactNode = null) =>
  createElement(PlaylistViewportExperiment, {
    collaborations: new Map([[3, { unseen: true }]]),
    header,
    lead: null,
    layout: "list",
    list: listed(ids),
    onSelect: () => {},
    onOpen: () => {},
  });

test("the native playlist viewport keeps the shared invitations and tabs header", async () => {
  const header = createElement("shared-playlist-header");
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(sharedList([1, 2], header));
  });
  try {
    assert.equal(
      tree.root.findByType("shared-playlist-header" as never).type,
      "shared-playlist-header",
    );
  } finally {
    await act(async () => tree.unmount());
  }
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
      list: listed(ids),
      onSelect: () => {},
      onOpen: (p) => opened.push(p.id),
    });
  await act(async () => {
    tree = create(list([3, 2, 1]));
  });
  const view = () => tree.root.findByType("viewport" as never).props;
  view().onMenuOpen({ nativeEvent: { id: 2 } });
  view().onMenuOpen({ nativeEvent: { id: -5 } });
  assert.deepEqual(state.menus, ["timeline2"]);
  state.menus = [];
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

const place = (item: PlaylistEntryRow) => ({ playlistId: 1, itemId: item.itemId });
const targetOf = (item: PlaylistEntryRow) =>
  item.source === "library"
    ? { kind: "track" as const, items: [{ song: item.track, playlistItem: place(item) }] }
    : item.source === "stream"
      ? { kind: "track" as const, items: [{ ytSong: item.song, playlistItem: place(item) }] }
      : null;

test("every row's whole menu is planned ahead, a far row's too, each distinct plan once", async () => {
  state.published = [];
  state.ran = [];
  state.marks = [];
  let tree!: ReactTestRenderer;
  const calls: string[] = [];
  const items = Array.from({ length: 10_000 }, (_, i) => library(i, i + 1));
  const detail = (rows: readonly PlaylistEntryRow[]) =>
    createElement(PlaylistDetailViewport, {
      items: rows,
      finding: false,
      reorderable: true,
      minHeight: 900,
      menuTargetOf: targetOf as never,
      onAction: (item, action) => calls.push(action + item.itemId),
    });
  await act(async () => {
    tree = create(detail(items));
  });
  const view = () => tree.root.findByType("viewport" as never).props;
  const first = lastUpdate();
  assert.equal(first.mode?.minHeight, 900);
  // No row waits for its plan, and the songs share two: starred (7) or not. Missing sound (9990)
  // shows only inside Song Details.
  assert.ok(first.rows!.menus.every((menu) => menu >= 0));
  assert.equal(first.menus.length, 2);
  const far = first.rows!.ids.indexOf(9_989);
  const actions = first.menus[first.rows!.menus[far]!]!.map((row) => row.action);
  assert.deepEqual(actions.slice(0, 4), ["playNext", "addToQueue", "magicQueue", "addToPlaylist"]);
  assert.ok(actions.includes("editSong") && actions.includes("select"));
  assert.ok(!actions.includes("fixSong") && !actions.includes("releaseDate"));
  // Its menu's opening starts Song Details' reads; a menu on a row since gone starts none.
  view().onMenuOpen({ nativeEvent: { id: 9_989 } });
  view().onMenuOpen({ nativeEvent: { id: -5 } });
  assert.deepEqual(state.ran.splice(0), ["details:9990"]);
  // A hold on it never asks JS: its menu row runs straight from the plan the host drew.
  view().onCommand({
    nativeEvent: {
      scope: scope(),
      gesture: 1,
      id: 9_989,
      action: "addToPlaylist",
      item: `song:9989@${scope()}`,
      revision: first.revision,
    },
  });
  view().onCommand({
    nativeEvent: {
      scope: scope(),
      gesture: 2,
      id: 9989,
      action: "editSong",
      item: `song:9989@${scope()}`,
      revision: first.revision,
    },
  });
  assert.deepEqual(state.ran, ["addToPlaylist", "edit+fix:9990"]);
  assert.deepEqual(calls, []);
  // What the publish cost JS is marked, as Home's is.
  const publish = state.marks.find(([name]) => name === "playlists.publish")![1];
  assert.equal(publish.rows, 10_000);
  assert.equal(publish.jsonBytes, Buffer.byteLength(JSON.stringify(first)));
  assert.ok((publish.deltaMs as number) >= 0);
  assert.ok((publish.dispatchMs as number) >= 0);
  assert.equal(view().timing, true);
  view().onTiming({
    nativeEvent: { publish: 1, decodeMs: 2, diffMs: 3, applyMs: 4, rows: 10_000, gesture: 0 },
  });
  assert.deepEqual(state.marks.at(-1), [
    "playlists.apply",
    { source: publish.source, revision: 1, rows: 10_000, decodeMs: 2, diffMs: 3, applyMs: 4 },
  ]);
  // A star changes one row's plan, and sends that row alone.
  await act(async () =>
    tree.update(detail(items.map((item, i) => (i === 5 ? library(5, 7) : item)))),
  );
  assert.deepEqual(lastUpdate().rows?.ids, [5]);
  await act(async () => tree.unmount());
});

test("a streamed song's native menu is its React menu's, and runs from it", async () => {
  state.published = [];
  state.ran = [];
  state.enabled = true;
  state.online = true;
  const song = {
    videoId: "abc",
    title: "Stream",
    artists: ["Singer"],
    album: null,
    durationMs: 60000,
    artworkUrl: null,
  };
  const items = [{ itemId: 5, source: "stream", song }] as unknown as PlaylistEntryRow[];
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      createElement(PlaylistDetailViewport, {
        items,
        finding: false,
        reorderable: true,
        menuTargetOf: targetOf as never,
        onAction: () => {},
      }),
    );
  });
  const first = lastUpdate();
  // Core's `ytSongMenu`: its download entries, Remove from Playlist, and no Delete.
  const actions = first.menus[first.rows!.menus[0]!]!.map((row) => row.action);
  assert.ok(actions.includes("download") && actions.includes("removeFromPlaylist"));
  assert.ok(!actions.includes("delete"));
  tree.root.findByType("viewport" as never).props.onCommand({
    nativeEvent: {
      scope: scope(),
      gesture: 1,
      id: 5,
      action: "download",
      item: `song:5@${scope()}`,
      revision: first.revision,
    },
  });
  assert.ok(actions.includes("editSong"));
  tree.root.findByType("viewport" as never).props.onCommand({
    nativeEvent: {
      scope: scope(),
      gesture: 2,
      id: 5,
      action: "editSong",
      item: `song:5@${scope()}`,
      revision: first.revision,
    },
  });
  assert.deepEqual(state.ran, ["yt:download:5", "edit+fix:abc"]);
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
      onSongRemove: (item) => {
        calls.push("undo" + item.itemId);
        return undefined;
      },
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
