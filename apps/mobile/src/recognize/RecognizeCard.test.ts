import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

const session = { card: null as ReactElement | null, show: (_value: unknown) => {} };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __recognition: session });
const [{ openRecognize }] = await loadWithStubs<[typeof import("./RecognizeCard.tsx")]>(
  [import.meta.resolve("./RecognizeCard.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({ IconStar: "star", IconStarFilled: "filled" }),
    "react-native-reanimated": stubModule(
      `export * from "${countingReanimated}"; export {default} from "${countingReanimated}"; export const ReduceMotion={}; export const cancelAnimation=()=>{}; export const useAnimatedProps=read=>read();`,
    ),
    "react-native-svg": stubModule(
      'export default "svg"; export const ClipPath="clipPath", Defs="defs", Image="svgImage", Rect="rect";',
    ),
    "react-native": stubModule(
      'export const View="view", Linking={}, PixelRatio={getPixelSizeForLayoutSize:n=>n}, AppState={currentState:"active",addEventListener:()=>({remove(){}})};',
    ),
    "@/motion/MotionSlot": stubModule('export const MotionSlot="slot";'),
    "@/catalog/Artwork": stubModule('export const Artwork="cover";'),
    "@/catalog/songArtwork": stubModule("export const useSongArtwork=uri=>uri;"),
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
test("a matched cover waits for both artwork and clipped image readiness before revealing once", () => {
  resetTimedAnimations();
  openRecognize();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(session.card!);
  });
  const find = (type: string) => tree.root.findByType(type as never);
  const findAll = (type: string) => tree.root.findAllByType(type as never);
  try {
    const source = find("source");
    const phase = () => findAll("slot").map((node) => node.props.swapKey);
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
    let covers = findAll("cover");
    assert.equal(covers.length, 1, "normal artwork is used while the decoded source is not ready");
    assert.equal(findAll("svg").length, 0, "the clip is not mounted before source readiness");
    assert.ok(findAll("menu").length > 0);
    act(() => covers[0]!.props.onReady("file://recognized-cover.jpg"));
    assert.equal(findAll("rect").length, 33, "the clip contains 33 vertical image strips");
    assert.equal(
      findAll("cover").length,
      1,
      "normal artwork remains under the clip until its image loads",
    );
    const image = find("svgImage");
    const artworkReady = covers[0]!.props.onReady;
    assert.equal(image.props.href.uri, "file://recognized-cover.jpg");
    act(() => image.props.onLoad());
    assert.equal(
      findAll("cover").length,
      0,
      "the normal image is removed when the clipped image is ready",
    );
    assert.equal(findAll("rect").length, 33);
    assert.equal(timedAnimations(), 1, "the reveal starts once the clipped image is decoded");
    act(() => artworkReady("file://recognized-cover.jpg"));
    assert.equal(
      timedAnimations(),
      1,
      "a repeated artwork readiness callback does not restart progress",
    );
    act(() => find("source").props.onSelect("microphone"));
    assert.deepEqual(phase(), listening);
    assert.equal(findAll("menu").length, 0);
  } finally {
    act(() => tree.unmount());
  }
});
