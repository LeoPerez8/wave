import assert from "node:assert/strict";
import test from "node:test";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { playlistAbilities, releaseAnswerKey, type PlaylistAbilities } from "@wave/core";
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
    playlists: [{ id: 1 }],
    /** The first frame's paint, which the tests let happen. */
    painted: Promise.resolve(),
    sight,
    useStoreInSight,
  },
});

const [{ PlaylistItems }, { PlaylistsList }, { usePlaylistDates }, { setTypedReleaseDate }] =
  await loadWithStubs<
    [
      typeof import("./PlaylistItems.tsx"),
      typeof import("./PlaylistsList.tsx"),
      typeof import("./usePlaylistDates.ts"),
      typeof import("./typedReleaseDates.ts"),
    ]
  >(
    [
      import.meta.resolve("./PlaylistItems.tsx"),
      import.meta.resolve("./PlaylistsList.tsx"),
      import.meta.resolve("./usePlaylistDates.ts"),
      import.meta.resolve("./typedReleaseDates.ts"),
    ],
    {
      ...nativeStubs(),
      "@/lib/backgroundWork": stubModule("export const freeTurn = async () => {}"),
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
      "@tabler/icons-react-native/IconPlus": stubModule('export default "icon"'),
      "react-native": stubModule(
        'export const View="view",ScrollView="scroll-view",useWindowDimensions=()=>({width:400,height:800,fontScale:1})',
      ),
      "@/components/Text": stubModule("export const Text=()=>null"),
      "react-native-gesture-handler": stubModule(
        "export const GestureDetector=()=>null,usePanGesture=()=>({})",
      ),
      "react-native-reanimated": stubModule(`
        export * from ${JSON.stringify(countingReanimated)};
        export { default } from ${JSON.stringify(countingReanimated)};
        export const useDerivedValue=()=>null,useAnimatedReaction=()=>{},useScrollOffset=()=>{};
        export const useAnimatedRef=()=>({current:null}),useFrameCallback=()=>({setActive:()=>{}});
        export const LayoutAnimationConfig=({children})=>children; export const useReducedMotion=()=>!!globalThis.playlistRenderTest.reduce; export const measure=()=>null,scrollTo=()=>{};
      `),
      "@/motion/handleHold": stubModule("export const handleHold={}"),
      "react-native-worklets": stubModule("export const scheduleOnRN=()=>null"),
      "@/components/CompactTitle": stubModule(
        "export const CompactTitleHead=({children})=>children,useCompactTitleList=()=>null",
      ),
      "@/lib/timingRouter": stubModule("export const router=()=>null"),
      "@/components/FloatingPill": stubModule("export const FLOATING_PILL_ROOM=()=>null"),
      "@/lib/afterPaint": stubModule(
        "export const afterPaint=()=>globalThis.playlistRenderTest.painted",
      ),
      "@/lib/usePositions": stubModule("export const usePositions=()=>null"),
      "@/catalog/grid": stubModule(
        "export const CELL=8,grid={margin:8,row:44,gutter:8,stateCell:32},twoLineRowHeight=()=>48",
      ),
      "@/localisation/localisation": stubModule(
        'export const useLocalisation=()=>({strings:{playlists:{playlistCount:()=>"",personalTab:"Personal",smartTab:"Smart",importPlaylists:"Import",newPlaylist:"New"},library:{nothingHereYet:"Nothing"},tabs:{playlists:"Playlists"}}})',
      ),
      "@/catalog/rowDrag": stubModule(
        "export const useDraggedRow=()=>({}),useRowDrag=()=>({drag:globalThis.playlistRenderTest.drag??null,rowDrag:{rowHeight:48}})",
      ),
      "@/chrome/chrome": stubModule("export const useChromeInset=()=>36"),
      "@/library/routes": stubModule("export const useCurrentPath=()=>null"),
      "@/playback/actions": stubModule("export const playPlaylist=()=>null"),
      "@/playback/ActionsMenu": stubModule(
        "export const openTrackActions=()=>{},openUnsearchedActions=()=>{},openPlaylistActions=()=>{}",
      ),
      "@/playback/rowSwipe": stubModule("export const runTrackSwipe=()=>null"),
      "@/selection/useListSelection": stubModule(
        "export const selection={get selecting(){return !!globalThis.playlistRenderTest.selecting},end:()=>{}},useListSelection=()=>selection",
      ),
      "@/selection/useDragSelect": stubModule("export const useDragSelect=()=>({})"),
      "@/settings/ytMusic": stubModule("export const useYtMusicEnabled=()=>null"),
      "@/songs/SongList": stubModule(
        'export const SongList=props=>{globalThis.playlistRenderTest.count("SongList");globalThis.playlistRenderTest.list=props;return null}',
      ),
      "@/songs/songListSources": stubModule("export const librarySongEntry=()=>({})"),
      "@/theme/useThemeColor": stubModule("export const useThemeColor=()=>null"),
      "@/overlay/toast": stubModule("export const showToast=()=>null"),
      "@/catalog/QuietFooter": stubModule("export const QuietFooter=()=>null"),
      "@/catalog/QuietState": stubModule("export const QuietState=()=>null"),
      "@/catalog/Skeletons": stubModule("export const TrackSkeletons=()=>null"),
      "@/ytmusic/YtSongActions": stubModule(
        "export const openYtSongActions=()=>null,runYtSongSwipe=()=>null",
      ),
      "./UnavailableEntry": stubModule(
        "export const explainUnavailable=()=>null,openUnavailableEntryActions=()=>null",
      ),
      "./FindInPlaylist": stubModule(
        'export const FindFrame="frame",FindHead=props=>props.header,entryText=()=>null,useFindInList=shown=>globalThis.playlistRenderTest.filter ? {shown:shown.slice(1),found:[1]} : ({shown,found:null}),useFindInLegendList=(_,shown)=>useFindInList(shown)',
      ),
      "./playlists": stubModule(
        "export const emptyPlaylistRow=()=>{},movePlaylistItem=()=>{},removePlaylistItems=()=>{}",
      ),
      "@/motion/Press": stubModule("export const Press='press'"),
      "@/lib/renderCost": stubModule(
        "export const useRenderCost=globalThis.playlistRenderTest.count",
      ),
      "@/collaboration/LibraryInvites": stubModule("export const LibraryInvites=()=>null"),
      "@/lib/screenTiming": stubModule("export const useScreenContent=()=>null"),
      "./sharedQueries": stubModule("export const useLibraryQueryState=()=>null"),
      "@tabler/icons-react-native/IconPlaylist": stubModule('export default "icon"'),
      "@/catalog/cards/PlaylistCard": stubModule(
        "export const PlaylistCard=()=>null,PlaylistCardRow='playlist-row'",
      ),
      "@/catalog/CatalogLine": stubModule("export const CatalogLine=()=>null"),
      "@/catalog/playlistTileSize": stubModule("export const playlistCardRowHeight=()=>null"),
      "@/components/LargeTitleScreen": stubModule("export const useLargeTitleTop=()=>0"),
      "@/components/EmptyState": stubModule("export const EmptyState=()=>null"),
      "@/components/TextButton": stubModule("export const TextButton=()=>null"),
      "@/components/SegmentedControl": stubModule(
        "export const SegmentedControl=props=>{globalThis.playlistRenderTest.tabs=props;return null}",
      ),
      "@/selection/selectableRow": stubModule("export const selectableRow=()=>null"),
      "./LibraryReadFeedback": stubModule("export const LibraryReadFeedback=()=>null"),
      "./FavoritesExportLine": stubModule("export const FavoritesExportLine=()=>null"),
      "@/madeForYou/SmartInPlaylists": stubModule("export const SmartInPlaylists=()=>null"),
      "./collaborativePlaylists": stubModule(
        "export const members=new Map(),useShownCollaborations=()=>members",
      ),
      "./ImportBatchLine": stubModule("export const ImportBatchLine=()=>null"),
      "./importPlaylistLink": stubModule("export const openPlaylistImport=()=>null"),
      "./importProgress": stubModule("export const useImportProgress=()=>null"),
      "./playlistLayout": stubModule('export const usePlaylistLayout=()=>"list"'),
      "./playlistOrder": stubModule(
        "const pins=[]; export const moveShownPlaylist=()=>null,pinnedPlaylists={useValue:()=>pins}",
      ),
      "./PlaylistSheets": stubModule("export const newPlaylist=()=>null"),
      "./playlistSort": stubModule(
        "const h=globalThis.playlistRenderTest; let list; export const useShownPlaylists=()=>list?.playlists===h.playlists?list:(list={playlists:h.playlists,sorted:h.playlists,pinnedCount:0})",
      ),
      "./routes": stubModule("export const openPlaylist=()=>null,prefetchPlaylist=()=>null"),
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
  readonly data: readonly unknown[];
  readonly keyExtractor: (item: unknown) => string;
  readonly song: (item: unknown) => { readonly facts?: { readonly inPlaylist?: boolean } };
  readonly decorateRow: (row: ReactElement, item: unknown, index: number) => ReactNode;
  readonly rowActions: (item: unknown, index: number) => readonly { readonly name: string }[];
  readonly onSongRemove?: unknown;
  readonly dragSelect?: unknown;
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
  addListener: () => () => {},
};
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
          itemLayoutAnimation: (bounds: Record<string, number>) => {
            animations: { originY?: number };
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
    const move = shared.list.itemLayoutAnimation;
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
  const shared = (globalThis as unknown as { playlistRenderTest: { selecting?: boolean } })
    .playlistRenderTest;
  const header = async () =>
    (await listOf(playlistAbilities("owned"), { entries: kept })).ListHeaderComponent;
  const initial = await header();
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
    shared.selecting = true;
    const selecting = await header();
    await act(() => tree.update(selecting));
    measure(0);
    assert.equal(tree.root.findAllByType("press" as never).length, 0);
    assert.equal(timedAnimations(), 1);
    await act(() => tree.update(initial));
    measure(72);
    assert.equal(tree.root.findAllByType("press" as never).length, 1);
    assert.equal(timedAnimations(), 2);
    assert.equal(tree.root.findByType("header" as never), title);
  } finally {
    delete shared.selecting;
    await act(() => tree.unmount());
  }
});
