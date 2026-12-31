import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

// Library › Artists as a release has it, opened before its first read ends: the list follows that
// read while it stays on screen (#2641).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = {
  /** The reads asked for, each answered by the test. */
  asked: [] as { readonly answer: (rows: unknown) => void; readonly fail: () => void }[],
  /** What the screen last told the screen timing. */
  content: [] as boolean[],
  useArtists: (): unknown => [],
};
Object.assign(globalThis, { __firstRead: phone });
const shared = "globalThis.__firstRead";

const MODULES = ["./BrowseLists.tsx", "./LibraryReadFeedback.tsx", "./sharedQueries.ts"].map(
  (path) => import.meta.resolve(path),
);
const host = (name: string) => JSON.stringify(name);
const FAKES = {
  "@/motion/PartingRows": {
    PartingRows: "({children})=>children",
    PartingRow: "({children})=>children",
  },
  "@/motion/Crossfade": { Crossfade: "({children})=>children" },
  "@/motion/rowArrivals": {
    useRowArrivals: "() => ({ arrivalOf: () => undefined, moveRow: undefined })",
  },
  "@/motion/MotionSlot": { MotionSlot: "({children})=>children" },
  "react-native": {
    AppState: `{ currentState: "active", addEventListener: () => ({ remove() {} }) }`,
    ScrollView: host("scroll"),
    View: host("view"),
    useWindowDimensions: `() => ({ width: 360, fontScale: 1 })`,
  },
  "@legendapp/list/reanimated": { AnimatedLegendList: host("list") },
  "@/catalog/ListSpine": { ListSpine: host("spine") },
  "@/catalog/grid": { CELL: "8", grid: `{ row: 56, margin: 16, gutter: 16 }` },
  "@/catalog/SkeletonLine": { SkeletonLine: host("skeletonLine") },
  "@/catalog/Skeletons": { SkeletonGroup: host("skeletons") },
  "@/components/ScanProgressBanner": { ScanProgressBanner: host("banner") },
  "@/components/Text": { Text: host("words") },
  "@/components/TextButton": { TextButton: host("button") },
  "@/lib/backgroundWork": { inSlice: `(_, run) => run()` },
  "@/lib/screenSight": {
    CoveredByNowPlaying: `(await import(${JSON.stringify(import.meta.resolve("react"))})).createContext(false)`,
    useScreenSight: `(() => { const sight = { visible: () => true, subscribe: () => () => {} }; return () => sight; })()`,
  },
  "@/lib/screenTiming": { useScreenContent: `(ready) => { ${shared}.content.push(ready); }` },
  "@/lib/useListScroll": { useListScroll: `() => ({ legendProps: {} })` },
  "@/localisation/localisation": {
    useLocalisation: `(() => {
      const library = {
        kindCounts: { artist: (count) => String(count) },
        loadingList: { artists: "Loading artists" },
        couldntLoadList: { artists: "Couldn't load artists" },
        tryAgain: "Try Again",
      };
      const localisation = { strings: { library } };
      return () => localisation;
    })()`,
  },
  "@/selection/useKeptItems": { useKeptItems: `() => null` },
  "@/selection/useListSelection": { useListSelection: `() => ({ selecting: false })` },
  "./favoritesFilter": { useFavoritesFilter: `() => ({ on: false })` },
  "./FindInPlaylist": {
    FindFrame: host("frame"),
    useFindInLegendList: `(_, shown) => ({ shown, found: null })`,
  },
  "./hooks": {
    useArtists: `() => ${shared}.useArtists()`,
    useFavoriteEntries: `() => undefined`,
    useLoadedAlbums: `() => null`,
  },
  "./libraryChanges": { onLibraryChange: `() => () => {}` },
  "./runtime": {
    appRuntime: `{ runPromise: () => new Promise((answer, fail) => {
      ${shared}.asked.push({ answer, fail: () => fail(new Error("disk")) });
    }) }`,
  },
  "./useSpine": { useSpine: `() => ({ rowInset: 0, show: false })` },
};
const REAL =
  /^(?:react|effect\/.*|@wave\/core|@\/lib\/(?:sight|readEachRender)|\.\/(?:LibraryReadFeedback|sharedQueries))$/;

const [{ ArtistsList }, , { libraryQuery, useLibraryQuery }] = await loadWithStubs<
  [
    typeof import("./BrowseLists.tsx"),
    typeof import("./LibraryReadFeedback.tsx"),
    typeof import("./sharedQueries.ts"),
  ]
>(MODULES as never, stubImports(MODULES, REAL, FAKES), { compiled: true });

const artists = libraryQuery<readonly unknown[]>("artists", { tracks: true }, null as never);
const NONE: readonly unknown[] = [];
phone.useArtists = () => useLibraryQuery(artists, NONE);

/** Lets the read just asked for start. */
const readStarts = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));

test("an artists list opened before its read ends shows its failure, retries, then its artists", async (t) => {
  let tree: ReactTestRenderer | undefined;
  await act(async () => {
    tree = create(createElement(ArtistsList, { empty: "" }));
  });
  const screen = tree!.root;
  const has = (type: string) => screen.findAllByType(type as never).length > 0;
  try {
    await readStarts();
    assert.ok(has("skeletons"));
    assert.equal(phone.content.at(-1), false);

    await act(async () => phone.asked[0]!.fail());
    assert.equal(has("skeletons"), false, "a failed read leaves the placeholders");
    const retry = screen.findByType("button" as never);
    assert.equal(retry.props.label, "Try Again");

    await act(async () => retry.props.onPress());
    await readStarts();
    assert.ok(has("skeletons"), "a retry shows it's reading again");

    await act(async () => phone.asked[1]!.answer([{ id: 1, name: "Ana", sort: "ana" }]));
    assert.equal(screen.findByType("list" as never).props.data.length, 1);
    assert.equal(phone.content.at(-1), true, "the screen's content counts as shown");
  } finally {
    // The query keeps its result a while once nobody shows it; the test doesn't wait for that.
    t.mock.timers.enable({ apis: ["setTimeout"] });
    await act(async () => tree?.unmount());
  }
});
