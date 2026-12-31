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

const session = {
  card: null as ReactElement | null,
  show: (_value: unknown) => {},
  status: null as object | null,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __recognition: session });
const [{ openRecognize }] = await loadWithStubs<[typeof import("./RecognizeCard.tsx")]>(
  [import.meta.resolve("./RecognizeCard.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({ IconStar: "star", IconStarFilled: "filled" }),
    "react-native-reanimated": stubModule(
      `export * from "${countingReanimated}"; export {default} from "${countingReanimated}"; export const ReduceMotion={}; export const cancelAnimation=()=>{}; export const useAnimatedProps=read=>read(); export const useReducedMotion=()=>globalThis.__recognitionReducedMotion??false;`,
    ),
    "react-native-svg": stubModule(
      'export default "svg"; export const ClipPath="clipPath", Defs="defs", Image="svgImage", Rect="rect";',
    ),
    "react-native": stubModule(
      'export const View="view", Linking={}, PixelRatio={getPixelSizeForLayoutSize:n=>n}, useWindowDimensions=()=>({width:400,height:800}), AppState={currentState:"active",addEventListener:()=>({remove(){}})};',
    ),
    "@/motion/MotionSlot": stubModule(
      'export const MotionSlot="slot", enterContent=null, leaveContent=null;',
    ),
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
      "export const cancelYtDownload=null, downloadYtSong=null, useYtDownloadStatus=()=>globalThis.__recognition.status??null;",
    ),
    "@/overlay/overlay": stubModule(
      `import {createContext} from ${JSON.stringify(import.meta.resolve("react"))}; export const OverlayId=createContext(undefined), whenOverlayCloses=null; export const openOverlay=({render})=>{globalThis.__recognition.card=render(()=>{});return {};};`,
    ),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>"ink";'),
    "./resolveRecognitionSave": stubModule("export const resolveRecognitionSave=null;"),
    "./microphone": stubModule("export const hasMicrophone=null;"),
    "./RecognizeGrowth": stubModule(
      "export const RecognizeLanding=({children})=>children, recognizeForming=()=>undefined, foldRecognize=null, finishRecognizeGrowth=null;",
    ),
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
test("a matched cover reveals from decoded artwork and falls back if SVG readiness never arrives", () => {
  resetTimedAnimations();
  const scheduled: Array<() => void> = [];
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = ((callback: () => void) => {
    scheduled.push(callback);
    return scheduled.length as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = (() => {}) as typeof clearTimeout;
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
    const artworkReady = covers[0]!.props.onReady as (uri: string | undefined) => void;
    act(() => artworkReady("file://recognized-cover.jpg"));
    assert.equal(findAll("rect").length, 33, "the clip contains 33 vertical image strips");
    assert.equal(
      findAll("cover").length,
      0,
      "the full cover is hidden as soon as its decoded URI can be clipped",
    );
    const image = find("svgImage");
    assert.equal(image.props.href.uri, "file://recognized-cover.jpg");
    assert.equal(timedAnimations(), 1, "the reveal starts when Artwork reports its decoded URI");
    act(() => artworkReady("file://recognized-cover.jpg"));
    assert.equal(timedAnimations(), 1, "a repeated decoded URI does not restart the reveal");
    assert.equal(scheduled.length, 1, "one bounded fallback is scheduled");
    act(() => scheduled[0]!());
    assert.equal(findAll("svgImage").length, 0, "the static fallback replaces an unready SVG");
    assert.equal(findAll("cover").length, 1, "the decoded Artwork remains as a static fallback");
    assert.equal(
      timedAnimations(),
      1,
      "a late readiness callback cannot restart the completed reveal",
    );
    act(() => find("source").props.onSelect("microphone"));
    assert.deepEqual(phase(), listening);
    assert.equal(findAll("menu").length, 0);
  } finally {
    act(() => tree.unmount());
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test("cover changes, missing artwork, and reduced motion never reveal a stale or empty clip", () => {
  resetTimedAnimations();
  const scheduled: Array<() => void> = [];
  const cancelled = new Set<number>();
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = ((callback: () => void) => {
    scheduled.push(callback);
    return scheduled.length as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((id: number) => cancelled.add(id)) as typeof clearTimeout;
  openRecognize();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(session.card!);
  });
  const findAll = (type: string) => tree.root.findAllByType(type as never);
  const song = (coverUrl: string | null) => ({
    title: "Song",
    artist: "Artist",
    album: null,
    coverUrl,
    isrc: null,
    releaseYear: null,
  });
  const reducedScope = globalThis as typeof globalThis & { __recognitionReducedMotion?: boolean };
  try {
    act(() => session.show({ kind: "resolving", song: song("file://first.jpg") }));
    const firstReady = findAll("cover")[0]!.props.onReady as (uri: string | undefined) => void;
    act(() => firstReady("file://first.jpg"));
    assert.equal(findAll("svgImage")[0]!.props.href.uri, "file://first.jpg");
    assert.equal(scheduled.length, 1);

    act(() => session.show({ kind: "resolving", song: song("file://second.jpg") }));
    assert.ok(cancelled.has(1), "changing covers cancels the previous fallback");
    assert.equal(findAll("svgImage").length, 0, "the previous image is removed on a cover change");
    act(() => firstReady("file://first.jpg"));
    assert.equal(
      findAll("svgImage").length,
      0,
      "a late callback for the previous cover is ignored",
    );
    const secondReady = findAll("cover")[0]!.props.onReady as (uri: string | undefined) => void;
    act(() => secondReady("file://second.jpg"));
    assert.equal(findAll("svgImage")[0]!.props.href.uri, "file://second.jpg");

    act(() => session.show({ kind: "resolving", song: song(null) }));
    assert.equal(findAll("svgImage").length, 0, "missing artwork has no animated image");
    assert.equal(findAll("rect").length, 0, "missing artwork has no clips");

    reducedScope.__recognitionReducedMotion = true;
    act(() => session.show({ kind: "resolving", song: song("file://still.jpg") }));
    const stillCover = findAll("cover")[0]!;
    act(() => stillCover.props.onReady("file://still.jpg"));
    assert.equal(findAll("svgImage").length, 0, "reduced motion keeps the static cover");
    assert.equal(findAll("rect").length, 0);
  } finally {
    delete reducedScope.__recognitionReducedMotion;
    act(() => tree.unmount());
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test("the Download row changes in place through its steps (#3310)", () => {
  openRecognize();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(session.card!);
  });
  const stream = () => ({
    kind: "resolved",
    result: {
      kind: "stream",
      song: { videoId: "v", title: "Song", artists: ["Artist"], album: null, artworkUrl: null },
    },
  });
  const step = () =>
    tree.root
      .findAllByType("menu" as never)
      .find((node) => /download/i.test(String(node.props.action)));
  try {
    act(() => session.show(stream()));
    const row = step();
    assert.equal(row?.props.action, "download");
    session.status = { kind: "downloading", percent: 5 };
    act(() => session.show(stream()));
    assert.equal(step()?.props.action, "cancelDownload");
    assert.equal(step(), row, "one row, whose label and icon fade");
  } finally {
    session.status = null;
    act(() => tree.unmount());
  }
});
