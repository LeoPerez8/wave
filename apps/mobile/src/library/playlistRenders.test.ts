import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { releaseAnswerKey } from "@wave/core";
import { useStoreInSight } from "../lib/sight.ts";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { NavigationContext } from "expo-router/build/react-navigation/core/NavigationContext";
import { NavigationRouteContext } from "expo-router/build/react-navigation/core/NavigationProvider";
import { NavigatorStateContext } from "expo-router/build/react-navigation/core/useNavigationState";
import { makeExternalStore } from "@wave/client/externalStore";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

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
      peek: (key: string) => answers.get()[key],
      warm: async () => {},
      subscribe: (tell: (key: string) => void) => answers.subscribe(() => tell(changed)),
    },
    count,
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
        "const h=globalThis.playlistRenderTest; export const useSightedStore=(subscribe,get)=>h.useStoreInSight(h.sight,subscribe,get)",
      ),
      "./PlaylistRecommendations": stubModule(
        "export const GoToSuggestions=null, PlaylistRecommendations=null, usePlaylistRecommendationsSelection=()=>({end:()=>{}}), SUGGESTIONS_SECTION_HEIGHT=1, usePlaylistSuggestionsVisit=()=>null",
      ),
      "./useGoToSuggestionsPill": stubModule("export const useGoToSuggestionsPill=()=>({})"),
      "@tabler/icons-react-native/IconGripVertical": stubModule('export default "icon"'),
      "@tabler/icons-react-native/IconPlus": stubModule('export default "icon"'),
      "react-native": stubModule(
        'export const View="view",useWindowDimensions=()=>({width:400,fontScale:1})',
      ),
      "@/components/Text": stubModule("export const Text=()=>null"),
      "react-native-gesture-handler": stubModule("export const GestureDetector=()=>null"),
      "react-native-reanimated": stubModule(
        "export const useDerivedValue=()=>null,useAnimatedReaction=()=>{},useSharedValue=()=>({set:()=>{}}),useReducedMotion=()=>false;export default {}",
      ),
      "react-native-worklets": stubModule("export const scheduleOnRN=()=>null"),
      "@/components/CompactTitle": stubModule(
        "export const CompactTitleHead=()=>null,useCompactTitleList=()=>null",
      ),
      "@/lib/timingRouter": stubModule("export const router=()=>null"),
      "@/components/FloatingPill": stubModule("export const FLOATING_PILL_ROOM=()=>null"),
      "@/lib/afterPaint": stubModule("export const afterPaint=()=>null"),
      "@/lib/usePositions": stubModule("export const usePositions=()=>null"),
      "@/catalog/grid": stubModule(
        "export const CELL=8,grid={margin:8,row:44,gutter:8,stateCell:32}",
      ),
      "@/localisation/localisation": stubModule(
        "export const useLocalisation=()=>({strings:{playlists:{}}})",
      ),
      "@/catalog/rowDrag": stubModule(
        "export const ROW=48,useDraggedRow=()=>{},useRowDrag=()=>({drag:null})",
      ),
      "@/chrome/chrome": stubModule("export const useChromeInset=()=>null"),
      "@/library/routes": stubModule("export const useCurrentPath=()=>null"),
      "@/playback/actions": stubModule("export const playPlaylist=()=>null"),
      "@/playback/ActionsMenu": stubModule(
        "export const openTrackActions=()=>{},openUnsearchedActions=()=>{},openPlaylistActions=()=>{}",
      ),
      "@/playback/rowSwipe": stubModule("export const runTrackSwipe=()=>null"),
      "@/selection/useListSelection": stubModule(
        "export const selection={selecting:false},useListSelection=()=>selection",
      ),
      "@/selection/useDragSelect": stubModule("export const useDragSelect=()=>({})"),
      "@/settings/ytMusic": stubModule("export const useYtMusicEnabled=()=>null"),
      "@/songs/SongList": stubModule(
        'export const SongList=()=>{globalThis.playlistRenderTest.count("SongList");return null}',
      ),
      "@/songs/songListSources": stubModule("export const librarySongEntry=()=>null"),
      "@/theme/useThemeColor": stubModule("export const useThemeColor=()=>null"),
      "@/overlay/toast": stubModule("export const showToast=()=>null"),
      "@/ytmusic/YtSongActions": stubModule(
        "export const openYtSongActions=()=>null,runYtSongSwipe=()=>null",
      ),
      "./UnavailableEntry": stubModule(
        "export const explainUnavailable=()=>null,openUnavailableEntryActions=()=>null",
      ),
      "./FindInPlaylist": stubModule(
        'export const FindFrame="frame",FindHead="head",entryText=()=>null,useFindInList=shown=>({shown,found:null}),useFindInLegendList=(_,shown)=>useFindInList(shown)',
      ),
      "./playlists": stubModule(
        "export const emptyPlaylistRow=()=>{},movePlaylistItem=()=>{},removePlaylistItems=()=>{}",
      ),
      "@/motion/Press": stubModule("export const Press=()=>null"),
      "@/lib/renderCost": stubModule(
        "export const useRenderCost=globalThis.playlistRenderTest.count",
      ),
      "@/collaboration/LibraryInvites": stubModule("export const LibraryInvites=()=>null"),
      "@/lib/screenTiming": stubModule("export const useScreenContent=()=>null"),
      "./sharedQueries": stubModule("export const libraryQueryHasContent=()=>null"),
      "@tabler/icons-react-native/IconPlaylist": stubModule('export default "icon"'),
      "@/catalog/cards/PlaylistCard": stubModule(
        "export const PlaylistCard=()=>null,PlaylistCardRow=()=>null",
      ),
      "@/catalog/CatalogLine": stubModule("export const CatalogLine=()=>null"),
      "@/catalog/playlistTileSize": stubModule("export const playlistCardRowHeight=()=>null"),
      "@/components/EmptyState": stubModule("export const EmptyState=()=>null"),
      "@/components/TextButton": stubModule("export const TextButton=()=>null"),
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
      "./playlistOrder": stubModule("export const moveShownPlaylist=()=>null"),
      "./PlaylistSheets": stubModule("export const newPlaylist=()=>null"),
      "./playlistSort": stubModule(
        "export const playlists=[{id:1}],useSortedPlaylists=()=>playlists",
      ),
      "./routes": stubModule("export const openPlaylist=()=>null,prefetchPlaylist=()=>null"),
      "./TrackList": stubModule("export const songCount=()=>null"),
      "@/perf/perf": stubModule("export const useRenderCount=()=>null,perfMark=()=>{}"),
      "@/ytmusic/listDownloadProgress": stubModule("export const useListDownloadProgress=()=>null"),
      "@/lib/useListScroll": stubModule("export const usePageListOffset=()=>null"),
      // expo-router's own hook, so a list that reads it renders on a push as it would on a phone.
      "expo-router": stubModule(
        `export { useScrollToTop } from ${JSON.stringify(import.meta.resolve("expo-router/build/react-navigation/native/useScrollToTop.js"))};`,
      ),
      "@/catalog/cards/CardParts": stubModule(
        "export const CAPTION_TOP=()=>null,titleLineHeight=()=>null",
      ),
      "@/motion/HeldScrollLock": stubModule('export const HeldAnimatedScrollView="scroll"'),
      "./listDrag": stubModule(
        "export const useDragCell=()=>null,useListDrag=()=>({drag:{},indices:[]})",
      ),
    },
  );

test("only a visible playlist with a changed release date refreshes its rows", async () => {
  const props = {
    playlistId: 1,
    items: [],
    canAddSongs: false,
    header: createElement("header"),
    empty: createElement("empty"),
  };
  const song = { title: "One", artist: "Band", album: "Album" };
  const entries = [{ source: "library", track: song }] as unknown as Parameters<
    typeof PlaylistItems
  >[0]["items"];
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
const list = (shown = screen) =>
  createElement(
    NavigationContext,
    { value: navigation as never },
    createElement(
      NavigationRouteContext,
      { value: stack.routes[0] as never },
      createElement(NavigatorStateContext, { value: stack as never }, shown),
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
