import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

const session = { card: null as ReactElement | null, show: (_value: unknown) => {} };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __recognition: session });
const [{ openRecognize }] = await loadWithStubs<[typeof import("./RecognizeCard.tsx")]>(
  [import.meta.resolve("./RecognizeCard.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({ IconStar: "star", IconStarFilled: "filled" }),
    "react-native-reanimated": stubModule(
      `export * from "${countingReanimated}"; export {default} from "${countingReanimated}"; export const ReduceMotion={}; export const cancelAnimation=()=>{};`,
    ),
    "react-native": stubModule(
      'export const View="view", Linking={}, AppState={currentState:"active",addEventListener:()=>({remove(){}})};',
    ),
    "@/motion/MotionSlot": stubModule('export const MotionSlot="slot";'),
    "@/catalog/Artwork": stubModule('export const Artwork="cover";'),
    "@/catalog/CatalogLine": stubModule('export const CatalogLine="line";'),
    "@/components/IconButton": stubModule('export const IconButton="icon";'),
    "@/components/SegmentedControl": stubModule('export const SegmentedControl="source";'),
    "@/components/Text": stubModule('export const Text="text";'),
    "@/components/TextButton": stubModule('export const TextButton="button";'),
    "@/glass/waveGlass": stubModule('export const NativeWaveUnderline="wave";'),
    "@/library/PlaylistSheets": stubModule("export const openAddToPlaylist=null;"),
    "@/native/waveRecognize": stubModule("export const recognizeNative={};"),
    "@/overlay/alert": stubModule("export const showError=null;"),
    "@/overlay/CardEntries": stubModule('export const CardEntries="entries";'),
    "@/search/queryRequest": stubModule("export const openSearch=null;"),
    "@/overlay/MenuRow": stubModule('export const MenuRow="menu";'),
    "@/playback/actions": stubModule(
      "export const playSongs=null,playYtSongs=null,playNext=null,playYtNext=null;",
    ),
    "@/settings/ytMusic": stubModule("export const useYtMusicEnabled=()=>true;"),
    "@/ytmusic/libraryFinder": stubModule("export const useLoadedInLibrary=()=>()=>false;"),
    "@/ytmusic/YtDownloads": stubModule(
      "export const cancelYtDownload=null, downloadYtSong=null, useYtDownloadStatus=()=>null;",
    ),
    "@/overlay/overlay": stubModule(
      "export const openOverlay=({render})=>{globalThis.__recognition.card=render(()=>{});return {};};",
    ),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>"ink";'),
    "./resolveRecognitionSave": stubModule("export const resolveRecognitionSave=null;"),
    "./microphone": stubModule("export const hasMicrophone=null;"),
    "./recognizeDeps": stubModule("export const recognizeDeps=()=>({});"),
    "@wave/client/recognizeSession": stubModule(
      "export const startRecognizeSession=(_,source,show)=>{globalThis.__recognition.show=show;return {cancel(){}};};",
    ),
    "./recognizedStar": stubModule(
      "export const recognizedSong=()=>null, starRecognized=null, useRecognizedStarred=()=>false;",
    ),
    "./startRecognizeTile": stubModule(
      "export const cancelRecognizeTile=()=>{}, recognizeTileSessionOpens=null, logRecognizeTileDrop=null, followRecognizeTileSession=null,trackCardSession=()=>{},recognizeTileResult=null;",
    ),
    "./recognizedSongActions": stubModule(
      "export const isRecognizedSongAction=()=>false, keepsCardOpen=null,prepareRecognizedDetails=()=>{},recognizedGoTo=()=>({}),runRecognizedSongAction=null,openRecognizedSongs=null;",
    ),
  },
);
test("a match replaces the wave and offers actions without replacing the source selector", () => {
  openRecognize();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(session.card!);
  });
  const find = (type: string) => tree.root.findByType(type as never);
  try {
    const source = find("source");
    const phase = () => tree.root.findAllByType("slot" as never).map((node) => node.props.swapKey);
    const listening = phase();
    assert.ok(find("wave").props.animating);
    const song = {
      title: "Song",
      artist: "Artist",
      album: null,
      coverUrl: "file://recognized-cover.jpg",
      isrc: null,
      releaseYear: null,
    };
    act(() => session.show({ kind: "resolving", song }));
    assert.notDeepEqual(phase(), listening);
    assert.equal(find("source"), source);
    const covers = tree.root.findAllByType("cover" as never);
    assert.equal(covers.length, 1, "the matched result owns one cover image");
    const revealBars = () =>
      tree.root.findAll(
        (node) =>
          node.type === ("view" as never) &&
          node.props.accessibilityElementsHidden === true &&
          Array.isArray(node.props.style) &&
          node.props.style.some(
            (style: { backgroundColor?: string }) => style?.backgroundColor === "ink",
          ),
      );
    assert.equal(revealBars().length, 0, "the image waits for decoding before the reveal");
    assert.ok(tree.root.findAllByType("menu" as never).length > 0);
    act(() => covers[0]!.props.onReady("file://recognized-cover.jpg"));
    assert.equal(revealBars().length, 33, "the ready cover opens through vertical listening bars");
    assert.equal(tree.root.findAllByType("cover" as never).length, 1);
    act(() => find("source").props.onSelect("microphone"));
    assert.deepEqual(phase(), listening);
    assert.equal(tree.root.findAllByType("menu" as never).length, 0);
  } finally {
    act(() => tree.unmount());
  }
});
