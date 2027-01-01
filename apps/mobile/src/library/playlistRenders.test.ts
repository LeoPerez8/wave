import assert from "node:assert/strict";
import test from "node:test";
import {
  createElement,
  Fragment,
  isValidElement,
  useLayoutEffect,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  catalogueOf,
  startDragSelect,
  dragSelectTo,
  endDragSelect,
  playlistAbilities,
  releaseAnswerKey,
  type PlaylistAbilities,
} from "@wave/core";
import { useStoreInSight } from "../lib/sight.ts";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { NavigationContext } from "expo-router/build/react-navigation/core/NavigationContext";
import { NavigationRouteContext } from "expo-router/build/react-navigation/core/NavigationProvider";
import { IsFocusedContext } from "expo-router/build/react-navigation/core/useIsFocused";
import { NavigatorStateContext } from "expo-router/build/react-navigation/core/useNavigationState";
import { makeExternalStore } from "@wave/client/externalStore";
import {
  countingReanimated,
  resetTimedAnimations,
  timedAnimations,
  loadWithStubs,
  nativeStubs,
  stubModule,
  stubImports,
} from "../perf/renderHarness.ts";
import { drawsNativeRows } from "./drawsNativeRows.ts";

const answers = makeExternalStore<Record<string, unknown>>({});
const shown = makeExternalStore(true);
const sight = {
  visible: shown.get,
  subscribe: (tell: (visible: boolean) => void) => shown.subscribe(() => tell(shown.get())),
};
let changed = "";
const counts = new Map<string, number>();
const count = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  playlistRenderTest: {
    answers: {
      get: () => assert.fail("a visible playlist must not request all Library dates"),
      read: (key: string) => answers.get()[key],
      warm: async () => {},
      subscribe: (tell: (key: string) => void) => answers.subscribe(() => tell(changed)),
    },
    count,
    playlists: [{ id: 1, name: "Road trip" }],
    menuIds: [] as number[],
    invites: [{ id: "drive", playlistName: "Road trip", from: { name: "Ana" }, songCount: 23 }],
    inviteActions: [] as string[],
    catalogueOf,
    path: makeExternalStore("/playlists/playlist/1"),
    language: "en",
    layout: "list",
    read: "ready",
    /** The first frame's paint, which the tests let happen. */
    painted: Promise.resolve(),
    sight,
    useStoreInSight,
  },
});

const [{ PlaylistItems }, { PlaylistsList }, { usePlaylistDates }, dates, selection] =
  await loadWithStubs<
    [
      typeof import("./PlaylistItems.tsx"),
      typeof import("./PlaylistsList.tsx"),
      typeof import("./usePlaylistDates.ts"),
      typeof import("./typedReleaseDates.ts"),
      typeof import("../selection/selection.ts"),
    ]
  >(
    [
      import.meta.resolve("./PlaylistItems.tsx"),
      import.meta.resolve("./PlaylistsList.tsx"),
      import.meta.resolve("./usePlaylistDates.ts"),
      import.meta.resolve("./typedReleaseDates.ts"),
      import.meta.resolve("../selection/selection.ts"),
    ],
    {
      ...nativeStubs(),
      ...stubImports(
        [
          import.meta.resolve("../songs/useSongRows.tsx"),
          import.meta.resolve("../ytmusic/YtSongActions.tsx"),
        ],
        /^react$|^@wave\/|^\.\/rowChecks$|^@\/playback\/menuOnce$/,
        {
          "@/playback/PlayHistory": {
            unavailableStreamedVideos: "{ get: () => null, subscribe: () => () => {} }",
          },
          "@/overlay/overlay": {
            followUp: "(open) => open()",
            openOverlay:
              "({render}) => {globalThis.playlistRenderTest.select = render(()=>{}).props.menu.entries.find(entry=>entry.action==='select').onPress}",
          },
          "./YtDownloads": { ytDownloadStatusNow: "() => null" },
          "@/motion/pressedRect": { pressedMenuAllowed: "() => () => true" },
          "./libraryFinder": {
            knownLibraryFinder: "() => () => null",
            currentLibraryFinder: "async () => () => null",
          },
          "@/settings/lyricsAndGenre": { lyricsAndGenreLookupsEnabled: "() => false" },
          "@/library/songStates": { songStatesRead: "() => true" },
          "@/native/waveNative": { online: "() => true" },
        },
      ),
      "@/lib/backgroundWork": stubModule("export const freeTurn = async () => {}"),
      "@/catalog/albumOpening": stubModule(
        "export const useFlightRows = (...given) => ((globalThis.playlistRenderTest.opening = given), {});",
      ),
      "@/components/ScreenHeader": stubModule("export const useOverlayHeaderHeight = () => 80;"),
      "@/motion/lateContent": stubModule("export const useLateContent = () => undefined;"),
      "@/motion/FlightLayer": stubModule("export const useFlightLanded = () => true;"),
      "@/motion/pageFlight": stubModule("export const usePageFlight = () => '';"),
      "./releaseAnswers": stubModule(
        "export const releaseAnswers=globalThis.playlistRenderTest.answers",
      ),
      "@/lib/persistedSetting": stubModule(
        "export const persistedSetting=({onValue})=>{let value={}; onValue(value); return {get:()=>value,set:next=>{value=next; onValue(next)}}}",
      ),
      "@/lib/screenSight": stubModule(
        "const h=globalThis.playlistRenderTest; export const useScreenSight=()=>globalThis.playlistRenderTest.sight,useSightedStore=(subscribe,get)=>h.useStoreInSight(h.sight,subscribe,get)",
      ),
      "./PlaylistRecommendations": stubModule(
        "export const PlaylistRecommendations=null, usePlaylistRecommendationsSelection=()=>({end:()=>{}}), suggestionsSectionHeight=()=>1, usePlaylistSuggestionsVisit=()=>null",
      ),
      "./PlaylistPill": stubModule("export const PlaylistPill=()=>null"),
      "./useGoToSuggestionsPill": stubModule("export const useGoToSuggestionsPill=()=>({})"),
      "@tabler/icons-react-native/IconGripVertical": stubModule('export default "icon"'),
      "@tabler/icons-react-native/IconDotsVertical": stubModule('export default "dots"'),
      "@/components/IconButton": stubModule("export const IconButton='icon-button'"),
      "@tabler/icons-react-native/IconPlus": stubModule('export default "icon"'),
      "react-native": stubModule(
        'export const View="view",ScrollView="scroll-view",StyleSheet={absoluteFill:{position:"absolute",top:0,right:0,bottom:0,left:0}},useWindowDimensions=()=>({width:400,height:800,fontScale:1})',
      ),
      "@/components/Text": stubModule("export const Text='text'"),
      "react-native-gesture-handler": stubModule(
        "export const GestureDetector='gesture',usePanGesture=options=>options",
      ),
      "react-native-reanimated": stubModule(`
        export * from ${JSON.stringify(countingReanimated)};
        export { default } from ${JSON.stringify(countingReanimated)};
        export const useDerivedValue=()=>null,useAnimatedReaction=()=>{},useScrollOffset=()=>{};
        export const useAnimatedRef=()=>({current:null}),useFrameCallback=()=>({setActive:()=>{}});
        export const LayoutAnimationConfig=({children})=>children; export const useReducedMotion=()=>!!globalThis.playlistRenderTest.reduce; export const measure=()=>null,scrollTo=()=>{};
      `),
      "@/motion/handleHold": stubModule("export const handleHold={}"),
      "react-native-worklets": stubModule(
        "export const scheduleOnRN=()=>null,scheduleOnUI=()=>null",
      ),
      "@/components/CompactTitle": stubModule(
        "export const CompactTitleHead=({children})=>children,useCompactTitleList=()=>null",
      ),
      "@/lib/timingRouter": stubModule("export const router=()=>null"),
      "@/components/FloatingPill": stubModule("export const FLOATING_PILL_ROOM=()=>null"),
      "@/lib/afterPaint": stubModule(
        "export const afterPaint=()=>globalThis.playlistRenderTest.painted",
      ),
      "@/catalog/grid": stubModule(
        "export const CELL=8,grid={margin:8,row:44,gutter:8,stateCell:32},twoLineRowHeight=()=>48",
      ),
      "@/localisation/localisation": stubModule(`
        const state = globalThis.playlistRenderTest;
        export const currentLocalisation=()=>({strings:state.catalogueOf(state.language)}),useLocalisation=()=>({language:state.language, strings:state.catalogueOf(state.language)});
      `),
      "@/catalog/rowDrag": stubModule(
        "export const useDraggedRow=()=>({seat:{drawn:{get:()=>0,subscribe:()=>()=>{}}}}),useRowDrag=()=>({drag:globalThis.playlistRenderTest.drag??null,rowDrag:{rowHeight:48}})",
      ),
      "@/chrome/chrome": stubModule("export const useChromeInset=()=>36"),
      "@/library/routes": stubModule(
        `import { useSyncExternalStore } from ${JSON.stringify(import.meta.resolve("react"))};
        const { path } = globalThis.playlistRenderTest;
        export const useCurrentPath=()=>useSyncExternalStore(path.subscribe,path.get),currentPath=path.get;`,
      ),
      "@/playback/actions": stubModule(
        "export const addYtToQueue=()=>{},playYtNext=()=>{},playPlaylist=async (...args)=>{globalThis.playlistRenderTest.play=args;return null}",
      ),
      "@/playback/ActionsMenu": stubModule(
        "export const openTrackActions=()=>{},openUnsearchedActions=()=>{},openPlaylistActions=p=>globalThis.playlistRenderTest.menuIds.push(p.id)",
      ),
      "@/playback/rowSwipe": stubModule("export const runTrackSwipe=()=>null"),
      "@/overlay/back": stubModule("export const addScreenBackHandler=()=>()=>{}"),
      "@/selection/useDragSelect": stubModule(
        "export const useDragSelect=({selection})=>selection",
      ),
      "@/settings/ytMusic": stubModule(
        "export const useYtMusicEnabled=()=>globalThis.playlistRenderTest.suggest,ytMusicEnabled=()=>false",
      ),
      "@/songs/SongList": stubModule(
        `import {useSongRows} from ${JSON.stringify(import.meta.resolve("../songs/useSongRows.tsx"))};
        import {createElement, useLayoutEffect} from ${JSON.stringify(import.meta.resolve("react"))};
        const h=globalThis.playlistRenderTest;
        function Rows(props) {
          const {menu,press}=useSongRows(props);
          useLayoutEffect(()=>{h.menu=menu;h.press=press});
          return null;
        }
        export const SongList=props=>{
          h.count("SongList");
          h.list=props;
          return h.withMenus ? createElement(Rows,props) : null;
        };`,
      ),
      "@/songs/songListSources": stubModule("export const librarySongEntry=()=>({})"),
      "@/theme/useThemeColor": stubModule("export const useThemeColor=()=>null"),
      "@/overlay/toast": stubModule("export const showToast=()=>null"),
      "@/catalog/QuietFooter": stubModule("export const QuietFooter=()=>null"),
      "@/catalog/QuietState": stubModule("export const QuietState=()=>null"),
      "@/catalog/Skeletons": stubModule("export const TrackSkeletons=()=>null"),
      "./UnavailableEntry": stubModule(
        "export const explainUnavailable=song=>globalThis.playlistRenderTest.explanations.push(song),openUnavailableEntryActions=()=>null",
      ),
      "./FindInPlaylist": stubModule(
        `import {createElement, Fragment} from ${JSON.stringify(import.meta.resolve("react"))}; export const FindFrame="frame",FIND_FIELD_HEIGHT=64,FindHead=props=>createElement(Fragment,null,props.lead,props.header),entryText=()=>null,useFindInList=shown=>globalThis.playlistRenderTest.filter ? {shown:shown.slice(1),found:[1]} : ({shown,found:null}),useFindInLegendList=(_,shown)=>useFindInList(shown)`,
      ),
      "./playlists": stubModule(
        "export const emptyPlaylistRow=()=>{},movePlaylistItem=()=>{},removePlaylistItems=()=>{}",
      ),
      "@/motion/Press": stubModule("export const Press='press'"),
      "@/lib/renderCost": stubModule(
        "export const useRenderCost=globalThis.playlistRenderTest.count",
      ),
      "@/catalog/Mosaic": stubModule("export const Mosaic='invite-line'"),
      "@/catalog/Hairline": stubModule("export const Hairline='line'"),
      "./invites": stubModule(
        "export const useReceivedInvites=()=>globalThis.playlistRenderTest.invites",
      ),
      "./answerInvite": stubModule(
        "export const sendInviteAnswer=async (choice,id)=>globalThis.playlistRenderTest.inviteActions.push(choice+':'+id)",
      ),
      "@/lib/screenTiming": stubModule("export const useScreenContent=()=>null"),
      "./sharedQueries": stubModule(
        "export const useLibraryQueryState=()=>globalThis.playlistRenderTest.read",
      ),
      "@tabler/icons-react-native/IconPlaylist": stubModule('export default "icon"'),
      "@/catalog/cards/PlaylistCard": stubModule(
        "export const PlaylistCard=()=>null,PlaylistCardRow='playlist-row'",
      ),
      "@/catalog/CountLine": stubModule("export const CountLine='count-line'"),
      "@/catalog/CatalogLine": stubModule(
        `import {createElement} from ${JSON.stringify(import.meta.resolve("react"))}; export const CatalogLine=props=>createElement(props.header?"invite-heading":"count-line",null,props.children)`,
      ),
      "@/catalog/playlistTileSize": stubModule("export const playlistCardRowHeight=()=>null"),
      "@/components/LargeTitleScreen": stubModule("export const useLargeTitleTop=()=>0"),
      "@/components/EmptyState": stubModule("export const EmptyState=props=>props.action??null"),
      "@/components/TextButton": stubModule("export const TextButton='text-button'"),
      "@/components/UnderlinedTabs": stubModule(
        `import {createElement} from ${JSON.stringify(import.meta.resolve("react"))}; export const UnderlinedTabs=props=>{globalThis.playlistRenderTest.tabs=props;return createElement("playlist-tabs",props)}`,
      ),
      "./LibraryReadFeedback": stubModule("export const LibraryReadNote='read-note'"),
      "./FavoritesExportLine": stubModule("export const FavoritesExportLine='export-line'"),
      "@/madeForYou/SmartInPlaylists": stubModule(
        'export const SmartInPlaylists="smart-playlists"',
      ),
      "./collaborativePlaylists": stubModule(
        "export const members=new Map(),useShownCollaborations=()=>members",
      ),
      "./ImportBatchLine": stubModule("export const ImportBatchLine='import-line'"),
      "./importPlaylistLink": stubModule("export const openPlaylistImport=()=>null"),
      "./importProgress": stubModule("export const useImportProgress=()=>null"),
      "./playlistLayout": stubModule(
        "export const usePlaylistLayout=()=>globalThis.playlistRenderTest.layout",
      ),
      "./playlistOrder": stubModule(
        "const pins=[]; export const moveShownPlaylist=()=>null,pinnedPlaylists={useValue:()=>pins}",
      ),
      "./PlaylistSheets": stubModule("export const newPlaylist=()=>null"),
      "./playlistSort": stubModule(
        "const h=globalThis.playlistRenderTest; let list; export const useShownPlaylists=()=>list?.playlists===h.playlists?list:(list={playlists:h.playlists,sorted:h.playlists,pinnedCount:0})",
      ),
      "./routes": stubModule(
        "export const ytAlbumPageHere=()=>null,openPlaylist=()=>null,prefetchPlaylist=()=>null,openInvitePreview=id=>globalThis.playlistRenderTest.inviteActions.push('view:'+id)",
      ),
      "./TrackList": stubModule("export const songCount=()=>null"),
      "@/perf/perf": stubModule("export const useRenderCount=()=>null,perfMark=()=>{}"),
      "@/ytmusic/listDownloadProgress": stubModule("export const useListDownloadProgress=()=>null"),
      "@/lib/useListScroll": stubModule("export const usePageListOffset=()=>null"),
      // expo-router's own hooks, so a list that reads them renders on a push as it would on a phone.
      "expo-router": stubModule(
        `export { useScrollToTop } from ${JSON.stringify(import.meta.resolve("expo-router/build/react-navigation/native/useScrollToTop.js"))};
        export { useIsFocused } from ${JSON.stringify(import.meta.resolve("expo-router/build/react-navigation/core/useIsFocused"))};`,
      ),
      "@/catalog/cards/CardParts": stubModule(
        "export const CAPTION_TOP=()=>null,titleLineHeight=()=>null",
      ),
      "@/motion/HeldScrollLock": stubModule('export const HeldAnimatedScrollView="scroll"'),
    },
  );

const { setTypedReleaseDate } = dates;

/** A playlist's songs as its page takes them, with none to show yet. */
const songs = {
  playlistId: 1,
  context: { kind: "playlist", id: "1" },
  head: createElement("header"),
  entries: [],
  customOrder: true,
  skeletons: null,
  emptyNote: true,
  restLine: null,
  quiet: null,
} as const;

interface ListProps {
  readonly selection: import("../songs/SongList").SongListSelection<unknown>;
  readonly data: readonly unknown[];
  readonly onRowAction: (item: unknown, name: string) => void;
  readonly onPlay: (item: unknown) => void;
  readonly keyExtractor: (item: unknown) => string;
  readonly song: (item: unknown) => { readonly facts?: { readonly inPlaylist?: boolean } };
  readonly decorateRow: (row: ReactElement, item: unknown, index: number) => ReactNode;
  readonly rowActions: (item: unknown, index: number) => readonly { readonly name: string }[];
  readonly onSongRemove?: unknown;
  readonly dragSelect?: Pick<import("../selection/useListSelection").ListSelection<unknown>, "set">;
  readonly lifted: { readonly key: string; readonly decorated: Record<string, unknown> } | null;
  readonly ListHeaderComponent: ReactElement<{ readonly children: ReactNode }>;
  readonly ListFooterComponent: ReactElement<{
    readonly count?: number;
    readonly line?: string;
  }> | null;
}

/** What the page's list is given for a playlist that allows [abilities]. */
const listOf = async (
  abilities: PlaylistAbilities,
  more: Partial<Parameters<typeof PlaylistItems>[0]>,
): Promise<ListProps> => {
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(createElement(PlaylistItems, { ...songs, abilities, ...more }));
  });
  await act(() => tree!.unmount());
  return (globalThis as unknown as { playlistRenderTest: { list: ListProps } }).playlistRenderTest
    .list;
};

type Entries = NonNullable<Parameters<typeof PlaylistItems>[0]["entries"]>;
const streamed = (place: object) => ({ source: "stream", song: { videoId: "same" }, ...place });
const kept = [{ itemId: 1 }, { itemId: 2 }].map(streamed) as unknown as Entries;
const listed = [{ key: "a" }, { key: "b" }].map(streamed) as unknown as Entries;

type PageProps = Partial<Parameters<typeof PlaylistItems>[0]>;
const mountPlaylist = async (props: PageProps) => {
  const shared = (
    globalThis as unknown as { playlistRenderTest: { list: ListProps; filter?: boolean } }
  ).playlistRenderTest;
  let summary: ReturnType<typeof selection.useSelectionSummary>;
  let target: ReturnType<typeof selection.useSelectionBarTarget>;
  function Chrome() {
    const heading = selection.useSelectionSummary();
    const actions = selection.useSelectionBarTarget();
    useLayoutEffect(() => {
      summary = heading;
      target = actions;
    });
    return null;
  }
  const page = (more: PageProps) =>
    createElement(
      Fragment,
      null,
      createElement(PlaylistItems, {
        ...songs,
        abilities: playlistAbilities("owned"),
        ...props,
        ...more,
      }),
      createElement(Chrome),
    );
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(page({}));
  });
  return {
    get list() {
      return shared.list;
    },
    get summary() {
      return summary;
    },
    get target() {
      return target;
    },
    get ids() {
      return target?.kind === "track"
        ? target.items.map((item) => item.playlistItem?.itemId)
        : null;
    },
    update: async (more: PageProps, filter = false) => {
      shared.filter = filter;
      await act(() => tree.update(page(more)));
    },
    close: async () => {
      delete shared.filter;
      await act(() => tree.unmount());
    },
  };
};

const menus = (
  globalThis as unknown as {
    playlistRenderTest: {
      withMenus?: boolean;
      suggest?: boolean;
      explanations?: unknown[];
      play?: unknown;
      menu: (key: string) => void;
      press: (key: string) => void;
      select?: () => void;
    };
  }
).playlistRenderTest;

// Hold the real menu's Select across a refresh, just as the overlay does.
const openSelect = async (key: string) => {
  delete menus.select;
  await act(async () => menus.menu(key));
  const select = menus.select as (() => void) | undefined;
  assert.ok(select);
  return async () => {
    await act(async () => select());
  };
};

test("late songs replace the empty note and selection hides only the suggestions", async () => {
  menus.withMenus = true;
  menus.suggest = true;
  const page = await mountPlaylist({ entries: undefined });
  try {
    const keys = () => page.list.data.map(page.list.keyExtractor);
    assert.deepEqual(keys(), []);
    await page.update({ entries: [] });
    assert.deepEqual(keys(), ["empty", "recommendations"]);
    await page.update({ entries: kept });
    assert.deepEqual(keys(), ["1", "2", "recommendations"]);
    const select = await openSelect("2");
    await select();
    assert.deepEqual(keys(), ["1", "2"]);
    assert.deepEqual(page.ids, [2]);
    await act(() => menus.press("1"));
    assert.deepEqual(page.ids, [1, 2]);
  } finally {
    delete menus.suggest;
    delete menus.withMenus;
    await page.close();
  }
});

test("a saved tap explains the current unavailable song once without scanning the playlist", async () => {
  menus.withMenus = true;
  menus.explanations = [];
  const page = await mountPlaylist({ entries: kept });
  try {
    const { press } = menus;
    const song = { title: "Missing", reason: "notFound" };
    const rows = Array.from({ length: 10000 }, (_, i) =>
      i === 0 ? { itemId: 1, source: "unavailable", song } : streamed({ itemId: i + 1 }),
    ) as unknown as Entries;
    let reads = 0;
    const entries = new Proxy(rows, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver);
      },
    });
    await page.update({ entries });
    reads = 0;
    delete menus.play;
    await act(() => press("1"));
    assert.deepEqual(menus.explanations, [song]);
    assert.equal(menus.play, undefined);
    assert.ok(reads <= 1, "only the unavailable occurrence itself");
  } finally {
    delete menus.explanations;
    delete menus.withMenus;
    await page.close();
  }
});

test("Select from an open song menu follows the refreshed occurrence in the full playlist", async () => {
  menus.withMenus = true;
  const page = await mountPlaylist({ entries: kept });
  try {
    await page.update({}, true);
    const select = await openSelect("2");
    const updated = { videoId: "same", title: "New title" };
    const entries = [streamed({ itemId: 2, song: updated }), kept[0]] as unknown as Entries;
    await page.update({ entries });
    await select();
    assert.deepEqual(page.target, {
      kind: "track",
      items: [{ ytSong: updated, playlistItem: { playlistId: 1, itemId: 2 } }],
    });
    await act(selection.selectAllInList);
    assert.deepEqual(page.ids, [2, 1]);
  } finally {
    delete menus.withMenus;
    await page.close();
  }
});

test("Select from an open song menu cannot check a deleted or unavailable copy", async () => {
  menus.withMenus = true;
  const page = await mountPlaylist({ entries: kept });
  try {
    const unavailable = streamed({ itemId: 2, source: "unavailable" });
    for (const refresh of [
      { entries: kept.slice(0, 1) },
      { entries: [kept[0], unavailable] as unknown as Entries },
      { entries: kept.slice(0, 1), omittedKeys: ["2"] },
    ]) {
      await page.update({ entries: kept });
      const select = await openSelect("2");
      await page.update(refresh);
      await select();
      assert.equal(page.summary, null);
    }
  } finally {
    delete menus.withMenus;
    await page.close();
  }
});

test("a community menu follows the remote copy even when Find hides it", async () => {
  menus.withMenus = true;
  const page = await mountPlaylist({
    abilities: playlistAbilities("notOwned"),
    playlistId: null,
    entries: listed,
  });
  try {
    const select = await openSelect("b");
    const updated = { videoId: "same", title: "New title" };
    const entries = [streamed({ key: "b", song: updated }), listed[0]] as unknown as Entries;
    await page.update({ entries }, true);
    await select();
    assert.deepEqual(page.target, {
      kind: "track",
      items: [{ ytSong: updated, playlistItem: undefined }],
    });
  } finally {
    delete menus.withMenus;
    await page.close();
  }
});

test("Select from an unmounted playlist cannot take another list's selection", async () => {
  menus.withMenus = true;
  const previous = await mountPlaylist({ entries: kept });
  let select: () => Promise<void>;
  try {
    select = await openSelect("2");
  } finally {
    delete menus.withMenus;
    await previous.close();
  }
  const page = await mountPlaylist({ entries: kept });
  try {
    await act(() => page.list.selection.start(kept[0]));
    await select();
    assert.deepEqual(page.ids, [1]);
    assert.equal(page.list.selection.selecting, true);
  } finally {
    await page.close();
  }
});

test("a delayed toggle cannot restore a removed playlist copy", async () => {
  menus.withMenus = true;
  const page = await mountPlaylist({ entries: kept });
  try {
    await act(() => page.list.selection.start(kept[1]));
    const { press } = menus;
    const { toggle } = page.list.selection;
    await page.update({ entries: kept.slice(1) });
    await act(() => press("1"));
    assert.equal(page.summary?.count, 1);
    await act(() => toggle(kept[0]));
    assert.equal(page.summary?.count, 1);
    assert.deepEqual(page.ids, [2]);
    await act(() => press("2"));
    assert.equal(page.summary, null);
    assert.equal(page.ids, null);
  } finally {
    delete menus.withMenus;
    await page.close();
  }
});

test("only a complete playlist order can retire a checked occurrence", async () => {
  const page = await mountPlaylist({
    abilities: playlistAbilities("collaborative"),
    entries: kept,
  });
  try {
    await act(() => page.list.selection.start(kept[0]));
    await act(() => page.list.selection.toggle(kept[1]));
    assert.equal(page.summary?.count, 2);
    assert.deepEqual(page.ids, [1, 2]);
    for (const more of [
      { entries: undefined },
      { entries: [], provisional: true },
      { entries: kept.slice(1), skeletons: "rest" as const },
    ]) {
      await page.update(more);
      assert.equal(page.summary?.count, 2);
    }
    await page.update({}, true);
    assert.equal(page.list.data.length, 1);
    assert.equal(page.summary?.count, 2);
    assert.deepEqual(page.ids, [1, 2]);
    await page.update({ entries: kept.slice(1) });
    assert.equal(page.summary?.count, 1);
    assert.deepEqual(page.ids, [2]);
    await page.update({});
    assert.equal(page.list.selection.isChecked(kept[0]), false);
    assert.equal(page.list.selection.isChecked(kept[1]), true);
    assert.deepEqual(page.ids, [2]);
    await page.update({ entries: [] });
    assert.equal(page.summary, null);
    assert.equal(page.ids, null);
  } finally {
    await page.close();
  }
});

test("a partial community playlist keeps checks until the same copy returns", async () => {
  const page = await mountPlaylist({
    abilities: playlistAbilities("notOwned"),
    playlistId: null,
    entries: listed,
  });
  try {
    await act(() => page.list.selection.start(listed[0]));
    await page.update({ entries: listed.slice(1) });
    assert.equal(page.summary?.count, 1);
    await page.update({});
    assert.equal(page.list.selection.isChecked(listed[0]), true);
    assert.equal(page.list.selection.isChecked(listed[1]), false);
  } finally {
    await page.close();
  }
});

// Observe the full-order key array separately from reads of playlist entries.
const measuredOrder = (rows: Entries) => {
  const work = { reads: 0, visits: 0, builds: 0 };
  const entries = new Proxy(rows, {
    get(target, key, receiver) {
      if (typeof key === "string" && /^\d+$/.test(key)) work.reads++;
      if (key === "map") {
        return (...args: Parameters<Entries["map"]>) => {
          const mapped = Reflect.apply(target.map, receiver, args);
          if (typeof mapped[0] !== "string") return mapped;
          work.builds++;
          return new Proxy(mapped, {
            get(keys, at, self) {
              if (typeof at === "string" && /^\d+$/.test(at)) work.visits++;
              return Reflect.get(keys, at, self);
            },
          });
        };
      }
      return Reflect.get(target, key, receiver);
    },
  });
  return { entries, work };
};

test("Find defers verification until the full order and reuses it across suggestions", async () => {
  const { entries, work } = measuredOrder(kept);
  const shared = (globalThis as unknown as { playlistRenderTest: { filter?: boolean } })
    .playlistRenderTest;
  shared.filter = true;
  menus.suggest = true;
  const page = await mountPlaylist({ entries });
  try {
    assert.equal(work.visits, 0);
    await page.update({});
    assert.equal(work.visits, entries.length);
    await act(() => page.list.selection.start(kept[0]));
    assert.deepEqual(page.ids, [1]);
    const visits = work.visits;
    await page.update({}, true);
    assert.deepEqual(page.ids, [1]);
    await page.update({});
    assert.equal(work.visits, visits);
    assert.equal(work.builds, 1);
  } finally {
    delete menus.suggest;
    await page.close();
  }
});

test("playlist work for two checks in reverse order stays logarithmic", async () => {
  for (const size of [30, 10000]) {
    const rows = Array.from({ length: size }, (_, itemId) =>
      streamed({ itemId, source: itemId % 4 === 1 ? "unavailable" : "stream" }),
    ) as unknown as Entries;
    const { entries, work } = measuredOrder(rows);
    const page = await mountPlaylist({ entries });
    try {
      const open = { ...work };
      await act(() => page.list.selection.start(rows[size - 2]));
      assert.deepEqual(page.ids, [size - 2]);
      const first = { ...work };
      await act(() => page.list.selection.toggle(rows[0]));
      assert.deepEqual(page.ids, [0, size - 2]);
      const second = { ...work };
      const set = page.list.dragSelect!.set;
      const keys = rows.map((row) => String(row.itemId));
      let drag = startDragSelect(
        selection.currentSelection(),
        keys,
        2,
        (key) => Number(key) % 4 !== 1,
      )!.drag;
      await act(selection.dragSelectBegan);
      for (const end of [size - 4, 2, size - 4]) {
        drag = dragSelectTo(drag, end).drag;
        await act(() => set(drag.selection));
        assert.deepEqual(page.ids, [0, size - 2]);
      }
      const dense = { ...work };
      await act(() => set(endDragSelect(drag), true));
      const lift = { ...work };
      const eligible = rows.filter((row) => row.source !== "unavailable").map((row) => row.itemId);
      assert.deepEqual(
        page.ids,
        eligible.filter((id) => id !== size - 3 && id !== size - 1),
      );
      selection.touchBegan();
      await act(() => page.list.selection.toggle(rows[size - 1]));
      const next = { ...work };
      assert.deepEqual(
        page.ids,
        eligible.filter((id) => id !== size - 3),
      );
      await act(selection.selectAllInList);
      assert.deepEqual(page.ids, eligible);
      assert.equal(page.summary?.all, true);
      const all = { ...work };
      const refresh = measuredOrder([...rows]);
      await page.update({ entries: refresh.entries });
      assert.deepEqual(page.ids, eligible);
      assert.equal(all.visits, next.visits);
      assert.ok(all.reads - next.reads <= 2);
      assert.ok(first.reads - open.reads <= 5);
      assert.ok(second.reads - first.reads <= 4);
      assert.deepEqual(open, { reads: size + 1, visits: size, builds: 1 });
      assert.equal(dense.visits, second.visits);
      assert.ok(dense.reads - second.reads <= size);
      assert.ok(lift.visits - dense.visits <= 1);
      assert.equal(next.visits, lift.visits);
      assert.equal(refresh.work.builds, 1);
      const probes = Math.ceil(Math.log2(size + 1));
      assert.ok(first.visits - open.visits <= probes);
      assert.ok(second.visits - first.visits <= 2 * probes);
      assert.equal(work.builds, 1);
    } finally {
      await page.close();
    }
  }
});

test("opening, tapping, selecting and reordering use the same entries as 581caa027", async () => {
  const shared = (
    globalThis as unknown as {
      playlistRenderTest: {
        play: [Entries, number | undefined, unknown, { contextItems: unknown[] }];
      };
    }
  ).playlistRenderTest;
  for (const size of [30, 10000]) {
    let reads = 0;
    const rows = Array.from({ length: size }, (_, i) =>
      streamed({ itemId: i, source: i % 4 === 1 ? "unavailable" : "stream" }),
    ) as unknown as Entries;
    for (const order of [rows, [...rows].reverse()]) {
      reads = 0;
      const entries = new Proxy(order, {
        get(target, key, receiver) {
          if (typeof key === "string" && /^\d+$/.test(key)) reads++;
          return Reflect.get(target, key, receiver);
        },
      });
      menus.withMenus = true;
      const page = await mountPlaylist({ entries });
      try {
        const list = page.list;
        assert.ok(reads <= size + 1, `only drag keys need the full order (${reads} reads)`);
        assert.equal(list.data, entries);
        const open = reads;
        const positions = new Map(entries.map((entry, index) => [entry, index]));
        const eligible = entries.filter((entry) => entry.source !== "unavailable");
        assert.equal(reads - open, 2 * size);

        const tapped = rows[size - 2]!;
        reads = 0;
        menus.press(String(tapped.itemId));
        assert.ok(reads <= size + 2, "only the row, queue context and reader check");
        assert.equal(shared.play[1], positions.get(tapped));
        assert.deepEqual(
          shared.play[3].contextItems,
          eligible.map((entry) => ({ trackId: "yt:same", itemId: entry.itemId })),
        );

        reads = 0;
        await act(() => list.selection.start(rows[1]));
        assert.equal(page.list.selection.selecting, false);
        const select = await openSelect(String(tapped.itemId));
        reads = 0;
        await select();
        assert.equal(page.summary?.all, false);
        assert.deepEqual(page.ids, [size - 2]);
        assert.ok(reads <= 5, "first Select only needs the copy and two eligible rows");
        await act(() => menus.press("0"));
        assert.deepEqual(page.ids, order === rows ? [0, size - 2] : [size - 2, 0]);
        assert.ok(reads <= 10, "the next press reads its row, targets and one more eligible row");
        await act(selection.selectAllInList);
        assert.equal(page.summary?.all, true);
        assert.equal(page.summary?.count, eligible.length);
        assert.deepEqual(
          page.ids,
          eligible.map((entry) => entry.itemId),
        );
        assert.ok(reads <= size + 7, "Select All finishes reading the same order");
      } finally {
        delete menus.withMenus;
        await page.close();
      }
    }
  }
});

test("Find plays the exact copy in the current full order, with no position for a stale entry", async () => {
  const shared = (
    globalThis as unknown as {
      playlistRenderTest: {
        filter?: boolean;
        list: ListProps;
        play: [Entries, number | undefined, unknown, { contextItems: { itemId: number }[] }];
      };
    }
  ).playlistRenderTest;
  const page = (entries: Entries) =>
    createElement(PlaylistItems, {
      ...songs,
      abilities: playlistAbilities("owned"),
      entries,
    });
  let tree: ReactTestRenderer | undefined;
  shared.filter = true;
  try {
    await act(() => {
      tree = create(page(kept));
    });
    const found = shared.list;
    assert.equal(found.rowActions(found.data[0], 0).length, 0);
    await act(() => found.onRowAction(found.data[0], "moveUp"));
    found.onPlay(found.data[0]);
    assert.equal(shared.play[0], kept);
    assert.equal(shared.play[1], 1);
    assert.equal(shared.play[2], songs.context);

    shared.filter = false;
    await act(() => tree!.update(page(kept)));
    assert.equal(shared.list.onPlay, found.onPlay);
    await act(() => shared.list.onRowAction(kept[1], "moveUp"));
    shared.list.onPlay(kept[1]);
    assert.equal(shared.play[1], 0);
    assert.deepEqual(
      shared.play[3].contextItems.map((item) => item.itemId),
      [2, 1],
    );

    const refreshed = kept.map((entry) => ({ ...entry }));
    await act(() => tree!.update(page(refreshed)));
    shared.list.onPlay(kept[1]);
    assert.equal(shared.play[1], undefined);
    shared.list.onPlay(refreshed[1]);
    assert.equal(shared.play[1], 1);
  } finally {
    delete shared.filter;
    await act(() => tree?.unmount());
  }
});

/** Whether the Add Songs tile follows the head. */
const addsSongs = (list: ListProps): boolean => {
  const { children } = list.ListHeaderComponent.props;
  return Array.isArray(children) && children.slice(1).some((child) => isValidElement(child));
};

test("an owned playlist's songs move and leave it, under Add Songs", async () => {
  const list = await listOf(playlistAbilities("owned"), { entries: kept });
  const row = createElement("row");
  assert.notEqual(list.decorateRow(row, list.data[0], 0), row, "a grip wraps the row");
  assert.deepEqual(
    list.rowActions(list.data[0], 0).map(({ name }) => name),
    ["moveDown"],
  );
  assert.equal(list.song(list.data[0]).facts?.inPlaylist, true);
  assert.ok(list.onSongRemove);
  assert.ok(addsSongs(list));
  assert.ok(list.dragSelect);
});

const harness = globalThis as unknown as {
  playlistRenderTest: {
    path: { set: (path: string) => void };
    opening: [string, number, number, (index: number) => number];
  };
};

test("the songs a flight waits for start under the head and Add Songs (#3358)", async () => {
  await listOf(playlistAbilities("notOwned"), { entries: kept });
  const [, bare] = harness.playlistRenderTest.opening;
  await listOf(playlistAbilities("owned"), { entries: kept });
  const [, above, , heightOf] = harness.playlistRenderTest.opening;
  assert.equal(above - bare, 48, "Add Songs is a row over them");
  // Under Back's row, a cover as wide as the page and its lines.
  assert.ok(bare > 80 + 400 - 48 + 100, String(bare));
  assert.equal(heightOf(0), 48);
});

test("a playlist left on its tab doesn't render as another page opens (#3358)", async () => {
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(
      createElement(PlaylistItems, {
        ...songs,
        abilities: playlistAbilities("owned"),
        entries: kept,
      }),
    );
  });
  const before = counts.get("PlaylistItems");
  await act(() => harness.playlistRenderTest.path.set("/library/artist/1"));
  assert.equal(counts.get("PlaylistItems"), before);
  await act(() => tree!.unmount());
});

test("a lifted row leaves its title the room its own row does (#2741)", async () => {
  const shared = (globalThis as unknown as { playlistRenderTest: { drag?: { key: string } } })
    .playlistRenderTest;
  shared.drag = { key: "1" };
  const entries = kept.map((entry) => ({ ...entry, addedBy: "m" })) as unknown as Entries;
  const members = [{ accountId: "m", name: "Marina", photoUrl: null }] as never;
  try {
    const list = await listOf(playlistAbilities("collaborative"), { entries, members });
    let tree: ReactTestRenderer | undefined;
    act(() => {
      tree = create(list.decorateRow(createElement("row"), list.data[0], 0) as ReactElement);
    });
    const { accessoryWidth, addedByInitial } = tree!.root.findByType("row" as never).props;
    act(() => tree!.unmount());
    assert.deepEqual([accessoryWidth, addedByInitial], [32, "M"]);
    assert.equal(list.lifted?.decorated["accessoryWidth"], accessoryWidth);
    assert.equal(list.lifted?.decorated["addedByInitial"], addedByInitial);
  } finally {
    delete shared.drag;
  }
});

test("the sort picks the native list, never how many songs the date index has places for", () => {
  const owned = { ...songs, abilities: playlistAbilities("owned"), entries: kept };
  assert.equal(drawsNativeRows(owned), true);
  const place = { letter: "2026", index: 0 } as never;
  assert.equal(drawsNativeRows({ ...owned, spine: [] }), false);
  assert.equal(drawsNativeRows({ ...owned, spine: [place] }), false);
  assert.equal(drawsNativeRows({ ...owned, entries: [] }), false);
  assert.equal(drawsNativeRows({ ...owned, members: [] }), false);
  assert.equal(drawsNativeRows({ ...owned, abilities: playlistAbilities("notOwned") }), false);
});

test("a playlist Wave doesn't own keeps selection and leaves no edit behind", async () => {
  const list = await listOf(playlistAbilities("notOwned"), { playlistId: null, entries: listed });
  const row = createElement("row");
  const plain = list.decorateRow(row, list.data[0], 0) as ReactElement<{ children: ReactNode }>;
  assert.equal(plain.props.children, row, "no grip, nor its room");
  assert.deepEqual(list.rowActions(list.data[0], 0), []);
  assert.equal(list.song(list.data[0]).facts?.inPlaylist, false);
  assert.equal(list.onSongRemove, undefined);
  assert.ok(!addsSongs(list));
  assert.deepEqual(
    list.data.map((item) => list.keyExtractor(item)),
    ["a", "b"],
  );
  assert.ok(list.dragSelect);
});

/** What the list of a playlist Wave doesn't own is given: two songs unless [more] says otherwise. */
const streamedPage = (more: Partial<Parameters<typeof PlaylistItems>[0]>) =>
  listOf(playlistAbilities("notOwned"), { playlistId: null, entries: listed, ...more });

test("skeleton rows stand for songs to come, then a line says the rest didn't load", async () => {
  assert.equal(
    (await streamedPage({ entries: undefined, skeletons: "page" })).ListFooterComponent?.props
      .count,
    6,
  );
  const reading = await streamedPage({ skeletons: "rest" });
  assert.ok(reading.ListFooterComponent);
  assert.equal(reading.data.length, 2);
  assert.equal(
    (await streamedPage({ restLine: "Offline" })).ListFooterComponent?.props.line,
    "Offline",
  );
  assert.equal((await streamedPage({})).ListFooterComponent, null);
});

test("an owned playlist whose songs aren't read yet draws no skeleton rows (#2589)", async () => {
  const list = await listOf(playlistAbilities("owned"), { entries: undefined });
  assert.equal(list.ListFooterComponent, null);
  assert.deepEqual(list.data, []);
  const empty = await listOf(playlistAbilities("owned"), { entries: [] });
  assert.deepEqual(empty.data, [{ kind: "empty" }]);
});

test("an invite's preview shows its songs with no skeletons, and nothing when it has none", async () => {
  const preview = { playlistId: null, emptyNote: false };
  const list = await listOf(playlistAbilities("invited"), { ...preview, entries: kept });
  assert.equal(list.data.length, 2);
  assert.equal(list.ListFooterComponent, null);
  assert.equal(list.dragSelect, undefined);
  const empty = await listOf(playlistAbilities("invited"), { ...preview, entries: [] });
  assert.deepEqual(empty.data, []);
  assert.equal(empty.ListFooterComponent, null);
});

test("only a visible playlist with a changed release date refreshes its rows", async () => {
  const props = {
    ...songs,
    abilities: playlistAbilities("owned"),
  };
  const song = { title: "One", artist: "Band", album: "Album" };
  const entries = [{ source: "library", track: song }] as unknown as Parameters<
    typeof usePlaylistDates
  >[0];
  function Screen({ enabled }: { enabled: boolean }) {
    const releaseDates = usePlaylistDates(enabled ? entries : undefined);
    return createElement(PlaylistItems, { ...props, releaseDates });
  }
  const put = (title: string, date: string) => {
    changed = releaseAnswerKey({ ...song, title });
    answers.set({ ...answers.get(), [changed]: { date, source: "first-release", retryAt: null } });
  };
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(createElement(Screen, { enabled: false }));
  });
  try {
    const before = counts.get("SongList");
    assert.ok(before);
    await act(() => {
      put("One", "1980");
    });
    assert.equal(counts.get("SongList"), before);
    assert.equal(answers.listenerCount(), 0);
    await act(() => tree!.update(createElement(Screen, { enabled: true })));
    assert.equal(answers.listenerCount(), 1);
    const visible = counts.get("SongList")!;
    await act(() => {
      put("Other", "1981");
      setTypedReleaseDate({ ...song, title: "Other" }, "1982");
      put("One", "1980");
    });
    assert.equal(counts.get("SongList"), visible);
    await act(() => {
      put("One", "1984");
    });
    await act(() => {
      setTypedReleaseDate({ ...song, album: null }, "1985");
    });
    assert.equal(counts.get("SongList"), visible + 2);
    await act(() => {
      put("One", "1986");
    });
    assert.equal(counts.get("SongList"), visible + 2);
    await act(() => {
      shown.set(false);
    });
    assert.equal(answers.listenerCount(), 0);
    await act(() => {
      setTypedReleaseDate(song, null);
      put("One", "1987");
    });
    assert.equal(counts.get("SongList"), visible + 2);
    await act(() => {
      shown.set(true);
    });
    assert.equal(counts.get("SongList"), visible + 3);
  } finally {
    await act(() => tree?.unmount());
  }
});

/** The Playlists list as its stack's first screen, with the stack's routes [routes]. */
const navigation = {
  isFocused: () => true,
  getState: () => stack,
  getParent: () => undefined,
  addListener: (_name: string, listener: (event: { defaultPrevented?: boolean }) => void) => {
    tabListeners.add(listener);
    return () => tabListeners.delete(listener);
  },
};
const tabListeners = new Set<(event: { defaultPrevented?: boolean }) => void>();
let stack = { type: "stack", index: 0, routes: [{ key: "index", name: "index" }] };
// One element: the screen around the list is memoized, so a push renders only what reads it.
const screen = createElement(PlaylistsList, { empty: "empty" });
const list = (shown = screen, focused = true) =>
  createElement(
    IsFocusedContext.Provider,
    { value: focused },
    createElement(
      NavigationContext,
      { value: navigation as never },
      createElement(
        NavigationRouteContext,
        { value: stack.routes[0] as never },
        createElement(NavigatorStateContext, { value: stack as never }, shown),
      ),
    ),
  );

test("a Playlists parent render on push leaves the grid alone", async () => {
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(list());
  });
  try {
    assert.equal(counts.get("ArrangeablePlaylists"), 1);
    await act(() => tree!.update(list(createElement(PlaylistsList, { empty: "empty" }))));
    assert.equal(counts.get("PlaylistsList"), 2);
    assert.equal(counts.get("ArrangeablePlaylists"), 1);
  } finally {
    await act(() => tree?.unmount());
  }
});

test("a push onto the Playlists stack renders neither the list nor its grid again (#2399)", async () => {
  stack = { type: "stack", index: 0, routes: [{ key: "index", name: "index" }] };
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(list());
  });
  try {
    const grid = counts.get("ArrangeablePlaylists");
    const playlists = counts.get("PlaylistsList");
    // A playlist pushed: the stack's state is new, its first route the same.
    stack = {
      ...stack,
      index: 1,
      routes: [stack.routes[0]!, { key: "p8", name: "playlist/[id]" }],
    };
    await act(() => tree!.update(list()));
    assert.equal(counts.get("PlaylistsList"), playlists);
    assert.equal(counts.get("ArrangeablePlaylists"), grid);
  } finally {
    await act(() => tree?.unmount());
  }
});

test("a push draws the rows in sight before the router calls the screen focused, then the rest", async () => {
  const scope = globalThis as unknown as {
    playlistRenderTest: { playlists: { id: number }[]; painted: Promise<void> };
  };
  const { playlists: before, painted } = scope.playlistRenderTest;
  const paint = Promise.withResolvers<void>();
  scope.playlistRenderTest.playlists = Array.from({ length: 60 }, (_, index) => ({ id: index }));
  scope.playlistRenderTest.painted = paint.promise;
  const opened = counts.get("ArrangeablePlaylists") ?? 0;
  const renders = () => counts.get("ArrangeablePlaylists")! - opened;
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    // `navigation.isFocused()`, which `sight` follows, answers no until the push is committed.
    shown.set(false);
    tree = create(list());
  });
  const rows = () => tree!.root.findAllByType("playlist-row" as never).length;
  try {
    // 800 dp of screen, 120 of them the title and the head, 48 dp to a row.
    assert.equal(rows(), 15);
    assert.equal(renders(), 1);
    await act(async () => paint.resolve());
    assert.equal(rows(), 34, "a screen more to scroll into");
    assert.equal(renders(), 2);
    await act(() => tree!.update(list(screen, false)));
    assert.equal(renders(), 2, "opening one of them draws the list no more");
  } finally {
    await act(() => tree?.unmount());
    shown.set(true);
    Object.assign(scope.playlistRenderTest, { playlists: before, painted });
  }
});

test("a Playlists list built ahead, out of sight, mounts its window whole at once", async () => {
  const scope = globalThis as unknown as { playlistRenderTest: { playlists: { id: number }[] } };
  const { playlists: before } = scope.playlistRenderTest;
  scope.playlistRenderTest.playlists = Array.from({ length: 60 }, (_, index) => ({ id: index }));
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(list(screen, false));
  });
  try {
    assert.equal(tree!.root.findAllByType("playlist-row" as never).length, 34);
  } finally {
    await act(() => tree?.unmount());
    scope.playlistRenderTest.playlists = before;
  }
});

test("both progress lines stay visible once across layouts, tabs and empty or loading Personal", async () => {
  const { playlistRenderTest: state } = globalThis as unknown as {
    playlistRenderTest: { playlists: { id: number }[]; layout: string; read: string };
  };
  const { playlists, layout, read } = state;
  let tree!: ReactTestRenderer;
  const progress = () => {
    const active =
      tree.root.findAll((node) => node.props.accessibilityElementsHidden === false)[0] ?? tree.root;
    assert.equal(active.findAllByType("export-line" as never).length, 1);
    assert.equal(active.findAllByType("import-line" as never).length, 1);
  };
  const select = (tab: string) =>
    act(() => {
      const active = tree.root.findAll(
        (node) => node.props.accessibilityElementsHidden === false,
      )[0]!;
      active.findByType("playlist-tabs" as never).props.onSelect(tab);
    });
  try {
    await act(() => {
      tree = create(list());
    });
    for (const mode of ["list", "grid", "large"]) {
      state.layout = mode;
      await act(() => tree.update(list(createElement(PlaylistsList, { empty: "empty" }))));
      progress();
      await select("smart");
      progress();
      await select("personal");
    }
    state.playlists = [];
    for (const status of ["ready", "loading", "error"]) {
      state.read = status;
      await act(() => tree.update(list(createElement(PlaylistsList, { empty: "empty" }))));
      progress();
      const scroll = tree.root.findByType("scroll-view" as never);
      assert.equal(scroll.props.contentContainerStyle.paddingBottom, 36);
      assert.ok(scroll.findByType("invite-line" as never));
      assert.ok(scroll.findByType("playlist-tabs" as never));
      if (status !== "ready")
        assert.equal(scroll.findByType("read-note" as never).props.state, status);
    }
  } finally {
    await act(() => tree?.unmount());
    Object.assign(state, { playlists, layout, read });
  }
});

test("the smart tab mounts on first use and only the active list listens to tab re-taps", async () => {
  const listenersBefore = tabListeners.size;
  let tree!: ReactTestRenderer;
  const panels = () =>
    tree.root.findAll(
      (node) => node.type === "view" && node.props.accessibilityElementsHidden !== undefined,
    );
  try {
    await act(() => {
      tree = create(list());
    });
    assert.equal(tree.root.findAllByType("smart-playlists" as never).length, 0);
    assert.equal(tabListeners.size, listenersBefore + 1);
    const personal = panels()[0]!;
    assert.equal(personal.props.accessibilityElementsHidden, false);
    await act(() => tree.root.findByType("playlist-tabs" as never).props.onSelect("smart"));
    assert.equal(tree.root.findAllByType("smart-playlists" as never).length, 1);
    assert.equal(tabListeners.size, listenersBefore + 1);
    assert.equal(
      panels().filter((panel) => panel.props.accessibilityElementsHidden === false).length,
      1,
    );
    assert.equal(
      panels().find((panel) => panel.props.accessibilityElementsHidden === true)?.props
        .importantForAccessibility,
      "no-hide-descendants",
    );
    await act(() =>
      panels()
        .find((panel) => panel.props.accessibilityElementsHidden === false)!
        .findByType("playlist-tabs" as never)
        .props.onSelect("personal"),
    );
    assert.equal(tabListeners.size, listenersBefore + 1);
  } finally {
    await act(() => tree?.unmount());
  }
});

test("with no personal playlists, tab changes reuse one scroll view and one listener", async () => {
  const { playlistRenderTest: state } = globalThis as unknown as {
    playlistRenderTest: { playlists: { id: number }[] };
  };
  const previous = state.playlists;
  state.playlists = [];
  const listenersBefore = tabListeners.size;
  let tree!: ReactTestRenderer;
  try {
    await act(() => {
      tree = create(list());
    });
    const scroll = tree.root.findByType("scroll-view" as never);
    assert.equal(tabListeners.size, listenersBefore + 1);
    await act(() => tree.root.findByType("playlist-tabs" as never).props.onSelect("smart"));
    assert.equal(tree.root.findByType("scroll-view" as never), scroll);
    assert.equal(tabListeners.size, listenersBefore + 1);
    assert.equal(tree.root.findAllByType("smart-playlists" as never).length, 1);
    await act(() => tree.root.findByType("playlist-tabs" as never).props.onSelect("personal"));
    assert.equal(tree.root.findByType("scroll-view" as never), scroll);
  } finally {
    await act(() => tree?.unmount());
    state.playlists = previous;
  }
});

test("a tap on a list handle offers the same playlist as a long press, and tiles keep their grips", async () => {
  const { playlistRenderTest: state } = globalThis as unknown as {
    playlistRenderTest: { menuIds: number[]; layout: string };
  };
  let tree!: ReactTestRenderer;
  try {
    await act(() => {
      tree = create(list());
    });
    tree.root.findByType("playlist-row" as never).props.onLongPress();
    const handle = tree.root.findByType("gesture" as never);
    assert.equal(handle.props.gesture.enabled, true);
    const button = handle.findByType("icon-button" as never);
    assert.equal(button.props.label, "Playlist actions, Road trip");
    button.props.onPress();
    assert.deepEqual(state.menuIds, [1, 1]);
    state.layout = "grid";
    await act(() => tree.update(list(createElement(PlaylistsList, { empty: "empty" }))));
    assert.equal(tree.root.findAllByType("icon-button" as never).length, 0);
    assert.equal(tree.root.findByType("gesture" as never).props.gesture.enabled, true);
  } finally {
    await act(() => tree?.unmount());
    state.layout = "list";
  }
});

test("an invite offers a preview before either answer on both tabs", async () => {
  const { playlistRenderTest: state } = globalThis as unknown as {
    playlistRenderTest: { inviteActions: string[] };
  };
  let tree!: ReactTestRenderer;
  try {
    await act(() => {
      tree = create(list());
    });
    for (const tab of ["personal", "smart"]) {
      await act(() => tree.root.findByType("playlist-tabs" as never).props.onSelect(tab));
      const active = tree.root.findAll(
        (node) => node.props.accessibilityElementsHidden === false,
      )[0]!;
      const preview = active.findByType("press" as never);
      assert.ok(preview.findAllByType("text").some((text) => text.props.children === "View"));
      preview.props.onPress();
      const answers = tree.root.findAllByType("text-button" as never).slice(0, 2);
      assert.deepEqual(
        answers.map((button) => button.props.label),
        ["Decline", "Accept"],
      );
      await act(async () => answers[tab === "personal" ? 0 : 1]!.props.onPress());
    }
    assert.deepEqual(state.inviteActions, [
      "view:drive",
      "decline:drive",
      "view:drive",
      "accept:drive",
    ]);
  } finally {
    await act(() => tree?.unmount());
  }
});

test("the Smart tab leaves room for the floating chrome", async () => {
  const scope = globalThis as unknown as {
    playlistRenderTest: { tabs?: { onSelect: (tab: string) => void } };
  };
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(list());
  });
  try {
    await act(() => scope.playlistRenderTest.tabs!.onSelect("smart"));
    const scroll = tree!.root.findByType("scroll-view" as never);
    assert.equal(
      (scroll.props as { contentContainerStyle: { paddingBottom: number } }).contentContainerStyle
        .paddingBottom,
      36,
    );
  } finally {
    await act(() => tree?.unmount());
  }
});

test("filtering moves a surviving song in the viewport without animating parked cells", async () => {
  const shared = (
    globalThis as unknown as {
      playlistRenderTest: {
        filter?: boolean;
        reduce?: boolean;
        list: ListProps & {
          motion: {
            moves: (bounds: Record<string, number>) => { animations: { originY?: number } };
          };
        };
      };
    }
  ).playlistRenderTest;
  const bounds = {
    currentOriginY: 96,
    targetOriginY: 48,
    currentGlobalOriginY: 220,
    targetGlobalOriginY: 172,
    windowHeight: 800,
    currentHeight: 48,
    targetHeight: 48,
  };
  const page = () =>
    createElement(PlaylistItems, {
      ...songs,
      abilities: playlistAbilities("owned"),
      entries: kept,
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(page());
  });
  try {
    const move = shared.list.motion.moves;
    const first = shared.list.decorateRow(
      createElement("row"),
      shared.list.data[0],
      0,
    ) as ReactElement<{
      exiting: (bounds: Record<string, number>) => { animations: { opacity?: number } };
    }>;
    const exit = first.props.exiting;
    assert.equal(exit(bounds).animations.opacity, undefined);
    assert.equal(move(bounds).animations.originY, undefined);
    shared.filter = true;
    await act(() => tree.update(page()));
    assert.equal(shared.list.keyExtractor(shared.list.data[0]), "2");
    assert.equal(
      addsSongs(shared.list),
      false,
      "Find leaves no Add Songs space to animate during scroll restoration",
    );
    assert.equal(move(bounds).animations.originY, 48);
    assert.equal(exit(bounds).animations.opacity, 0);
    assert.equal(exit({ ...bounds, currentGlobalOriginY: 820 }).animations.opacity, undefined);
    assert.equal(move({ ...bounds, currentGlobalOriginY: -120 }).animations.originY, undefined);
    shared.filter = false;
    await act(() => tree.update(page()));
    assert.equal(move({ ...bounds, targetOriginY: 144 }).animations.originY, 144);
    shared.reduce = true;
    shared.filter = true;
    await act(() => tree.update(page()));
    assert.equal(move(bounds).animations.originY, undefined);
  } finally {
    delete shared.filter;
    delete shared.reduce;
    await act(() => tree.unmount());
  }
});

test("selection closes Add Songs and restores it without replacing the playlist head", async () => {
  const page = await mountPlaylist({ entries: kept });
  const initial = page.list.ListHeaderComponent;
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(initial);
  });
  try {
    const title = tree.root.findByType("header" as never);
    const measure = (height: number) =>
      tree.root
        .find((node) => typeof node.type === "string" && typeof node.props.onLayout === "function")
        .props.onLayout({ nativeEvent: { layout: { height } } });
    resetTimedAnimations();
    measure(72);
    assert.equal(timedAnimations(), 0);
    await act(() => page.list.selection.start(kept[0]));
    await act(() => tree.update(page.list.ListHeaderComponent));
    measure(0);
    assert.equal(tree.root.findAllByType("press" as never).length, 0);
    assert.equal(timedAnimations(), 1);
    await act(selection.endSelection);
    await act(() => tree.update(page.list.ListHeaderComponent));
    measure(72);
    assert.equal(tree.root.findAllByType("press" as never).length, 1);
    assert.equal(timedAnimations(), 2);
    assert.equal(tree.root.findByType("header" as never), title);
  } finally {
    await page.close();
    await act(() => tree.unmount());
  }
});

test("both playlist tabs keep invitations, count and actions above underlined tabs", async () => {
  const scope = globalThis as unknown as {
    playlistRenderTest: {
      tabs?: {
        onSelect: (tab: string) => void;
        selected?: string;
        segments: { label: string }[];
      };
    };
  };
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(list());
  });
  try {
    const assertHeaderOrder = () => {
      const active = tree!.root.findAll(
        (node) => node.props.accessibilityElementsHidden === false,
      )[0]!;
      const order = active
        .findAll((node) =>
          ["invite-line", "count-line", "text-button", "playlist-tabs"].includes(
            node.type as string,
          ),
        )
        .map((node) => node.type as string);
      assert.deepEqual(order, [
        "invite-line",
        "text-button",
        "text-button",
        "count-line",
        "text-button",
        "text-button",
        "playlist-tabs",
      ]);
      assert.deepEqual(
        active.findAllByType("text-button" as never).map((node) => node.props.label),
        ["Decline", "Accept", "Import", "New Playlist"],
      );
    };
    assert.equal(scope.playlistRenderTest.tabs?.selected, "personal");
    assertHeaderOrder();
    await act(() => scope.playlistRenderTest.tabs!.onSelect("smart"));
    assert.equal(scope.playlistRenderTest.tabs?.selected, "smart");
    assertHeaderOrder();
  } finally {
    await act(() => tree?.unmount());
  }
});

test("the Portuguese playlist tabs use Suas playlists and Inteligentes", async () => {
  const scope = globalThis as unknown as {
    playlistRenderTest: {
      language: string;
      tabs?: { segments: { label: string }[] };
    };
  };
  const original = scope.playlistRenderTest.language;
  scope.playlistRenderTest.language = "pt-BR";
  let tree: ReactTestRenderer | undefined;
  try {
    await act(() => {
      tree = create(list());
    });
    assert.deepEqual(
      scope.playlistRenderTest.tabs?.segments.map(({ label }) => label),
      ["Suas playlists", "Inteligentes"],
    );
    assert.match(
      tree!.root.findByType("press" as never).props.accessibilityLabel,
      /^Ver, Road trip, Ana te convidou/,
    );
    assert.deepEqual(
      tree!.root.findAllByType("text-button" as never).map((node) => node.props.label),
      ["Recusar", "Aceitar", "Importar", "Nova playlist"],
    );
  } finally {
    await act(() => tree?.unmount());
    scope.playlistRenderTest.language = original;
  }
});

test("grid and list keep the last playlist clear of the mini player", async () => {
  const scope = globalThis as unknown as {
    playlistRenderTest: { layout: "list" | "grid" };
  };
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    scope.playlistRenderTest.layout = "list";
    tree = create(list());
  });
  try {
    const bottomRoom = () =>
      tree!.root.findByType("scroll" as never).props.contentContainerStyle.paddingBottom;
    assert.equal(bottomRoom(), 36);
    await act(() => {
      scope.playlistRenderTest.layout = "grid";
      tree!.update(list());
    });
    assert.equal(bottomRoom(), 36);
  } finally {
    await act(() => tree?.unmount());
    scope.playlistRenderTest.layout = "list";
  }
});
