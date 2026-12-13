import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useSyncExternalStore } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { makeExternalStore } from "@wave/client/externalStore";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const dates = () => {
  const store = makeExternalStore({});
  return { ...store, useValue: () => useSyncExternalStore(store.subscribe, store.get) };
};
const answers = dates(),
  typed = dates();
const counts = new Map<string, number>();
const count = (name: string) => counts.set(name, (counts.get(name) ?? 0) + 1);
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  playlistRenderTest: { answers, typed, count },
});

const [{ PlaylistItems }, { PlaylistsList }] = await loadWithStubs<
  [typeof import("./PlaylistItems.tsx"), typeof import("./PlaylistsList.tsx")]
>([import.meta.resolve("./PlaylistItems.tsx"), import.meta.resolve("./PlaylistsList.tsx")], {
  ...nativeStubs(),
  "./releaseAnswers": stubModule(
    "export const releaseAnswers=globalThis.playlistRenderTest.answers",
  ),
  "./releaseSong": stubModule("export const entryReleaseSong=()=>null,releaseSongDate=()=>null"),
  "./typedReleaseDates": stubModule(
    "export const typedReleaseDates=globalThis.playlistRenderTest.typed,onTypedReleaseDatesChanged=typedReleaseDates.subscribe",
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
  "@/catalog/grid": stubModule("export const CELL=8,grid={margin:8,row:44,gutter:8,stateCell:32}"),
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
  "@/lib/renderCost": stubModule("export const useRenderCost=globalThis.playlistRenderTest.count"),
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
  "./collaborativePlaylists": stubModule(
    "export const members=new Map(),useShownCollaborations=()=>members",
  ),
  "./ImportBatchLine": stubModule("export const ImportBatchLine=()=>null"),
  "./importPlaylistLink": stubModule("export const openPlaylistImport=()=>null"),
  "./importProgress": stubModule("export const useImportProgress=()=>null"),
  "./playlistLayout": stubModule('export const usePlaylistLayout=()=>"list"'),
  "./playlistOrder": stubModule("export const moveShownPlaylist=()=>null"),
  "./PlaylistSheets": stubModule("export const newPlaylist=()=>null"),
  "./playlistSort": stubModule("export const playlists=[{id:1}],useSortedPlaylists=()=>playlists"),
  "./routes": stubModule("export const openPlaylist=()=>null,prefetchPlaylist=()=>null"),
  "./TrackList": stubModule("export const songCount=()=>null"),
  "@/perf/perf": stubModule("export const useRenderCount=()=>null"),
  "@/ytmusic/listDownloadProgress": stubModule("export const useListDownloadProgress=()=>null"),
  "@/lib/useListScroll": stubModule("export const usePageListOffset=()=>null"),
  "expo-router": stubModule("export const useScrollToTop=()=>null"),
  "@/catalog/cards/CardParts": stubModule(
    "export const CAPTION_TOP=()=>null,titleLineHeight=()=>null",
  ),
  "@/motion/HeldScrollLock": stubModule('export const HeldAnimatedScrollView="scroll"'),
  "./listDrag": stubModule(
    "export const useDragCell=()=>null,useListDrag=()=>({drag:{},indices:[]})",
  ),
});

test("hidden release years leave playlist rows alone and visible years follow both stores", async () => {
  const props = {
    playlistId: 1,
    items: [],
    canAddSongs: false,
    header: createElement("header"),
    empty: createElement("empty"),
  };
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(createElement(PlaylistItems, props));
  });
  try {
    const before = counts.get("SongList");
    assert.ok(before);
    await act(() => {
      answers.set({});
      typed.set({});
    });
    assert.equal(counts.get("SongList"), before);
    assert.equal(answers.listenerCount() + typed.listenerCount(), 0);
    await act(() =>
      tree!.update(createElement(PlaylistItems, { ...props, showReleaseYear: true })),
    );
    const visible = counts.get("SongList")!;
    await act(() => {
      answers.set({});
    });
    await act(() => {
      typed.set({});
    });
    assert.equal(counts.get("SongList"), visible + 2);
  } finally {
    await act(() => tree?.unmount());
  }
});

const list = () => createElement(PlaylistsList, { empty: "empty" });

test("a Playlists parent render on push leaves the grid alone", async () => {
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(list());
  });
  try {
    assert.equal(counts.get("ArrangeablePlaylists"), 1);
    await act(() => tree!.update(list()));
    assert.equal(counts.get("PlaylistsList"), 2);
    assert.equal(counts.get("ArrangeablePlaylists"), 1);
  } finally {
    await act(() => tree?.unmount());
  }
});
