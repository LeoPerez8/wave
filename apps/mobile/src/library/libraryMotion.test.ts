import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const phone = { scan: null as unknown, reduced: false };
Object.assign(globalThis, { __libraryMotion: phone });
const [
  { default: LibrarySettingsScreen },
  { ScanProgressBanner },
  { LibraryReadNote },
  { ArtistShowsList },
  { ReadSong },
  { FavoritesBody },
] = await loadWithStubs<
  [
    typeof import("../app/settings/library.tsx"),
    typeof import("../components/ScanProgressBanner.tsx"),
    typeof import("./LibraryReadFeedback.tsx"),
    typeof import("./ArtistShows.tsx"),
    typeof import("./ReadSong.tsx"),
    typeof import("./FavoritesBody.tsx"),
  ]
>(
  [
    import.meta.resolve("../app/settings/library.tsx"),
    import.meta.resolve("../components/ScanProgressBanner.tsx"),
    import.meta.resolve("./LibraryReadFeedback.tsx"),
    import.meta.resolve("./ArtistShows.tsx"),
    import.meta.resolve("./ReadSong.tsx"),
    import.meta.resolve("./FavoritesBody.tsx"),
  ],
  {
    ...Object.fromEntries(
      Object.entries({
        "@/catalog/Skeletons": ["SkeletonGroup", "AlbumCardSkeleton", "TrackSkeletons"],
        "@/catalog/SkeletonLine": ["SkeletonLine"],
        "@/chrome/chrome": ["useChromeInset"],
        "@/lib/screenTiming": ["useScreenContent"],
        "./sharedQueries": ["retryLibraryQuery"],
        "@/catalog/TitleHead": ["TitleHead"],
        "./follows": ["useFollow"],
        "@/home/upcomingShowCards": ["useShowCards"],
        "@/settings/followedArtists": ["useFollowedArtistsEnabled"],
        "@/settings/followCountry": ["useFollowCountry", "useFollowCountryName"],
      }).map(([path, names]) => [
        path,
        stubModule(names.map((name) => "export const " + name + "=()=>null;").join("")),
      ]),
    ),
    ...nativeStubs(),
    "@/settings/SettingsPage": stubModule('export const SettingsPageScreen="page", SECTION_GAP=40'),
    "@/settings/LibrarySettingsSection": stubModule('export const LibrarySettingsSection="rows"'),
    "react-native": stubModule(
      `export * from "${nativeStubs()["react-native"]}";export const Linking={},ScrollView="scroll";`,
    ),
    "react-native-reanimated": stubModule(`
export * from "${countingReanimated}";
export { default } from "${countingReanimated}";
export const LayoutAnimationConfig = ({children}) => children;
export const useReducedMotion = () => globalThis.__libraryMotion.reduced;
`),
    "@/library/hooks": stubModule(
      "export const useScanProgress=()=>globalThis.__libraryMotion.scan",
    ),
    "@/library/runtime": stubModule("export const startRescan=()=>{}"),
    "@/localisation/localisation": stubModule(
      `import {catalogueOf} from "${import.meta.resolve("@wave/core")}"; export const useLocalisation=()=>({language:"en",strings:catalogueOf("en")})`,
    ),
    ...Object.fromEntries(
      ["catalog/CatalogLine", "catalog/Hairline", "components/Text", "components/TextButton"].map(
        (path) => ["@/" + path, stubModule("export const " + path.split("/")[1] + "='label'")],
      ),
    ),
  },
);
test("Library settings reserve the section gap only while the scan banner is visible", async () => {
  let tree!: ReactTestRenderer;
  phone.scan = null;
  await act(() => {
    tree = create(createElement(LibrarySettingsScreen));
  });
  try {
    const page = () => tree.root.find((node) => String(node.type) === "page");
    const rows = tree.root.find((node) => String(node.type) === "rows");
    assert.equal(page().children.length, 1);
    phone.scan = { status: "scanning", phase: "finding", filesFound: 5 };
    await act(() => tree.update(createElement(LibrarySettingsScreen)));
    const progress = tree.root.findByProps({ accessibilityRole: "progressbar" });
    assert.equal(progress.props.style.paddingBottom, 24);
    assert.equal(progress.props.style.marginBottom, 40);
    phone.scan = { status: "failed", message: "Offline" };
    await act(() => tree.update(createElement(LibrarySettingsScreen)));
    const failure = tree.root.findByProps({ accessibilityLiveRegion: "polite" });
    assert.equal(failure.parent?.props.style.marginBottom, 40);
    phone.scan = null;
    await act(() => tree.update(createElement(LibrarySettingsScreen)));
    assert.equal(page().children.length, 1);
    assert.equal(tree.root.findAll((node) => node.props.style?.marginBottom === 40).length, 0);
    assert.equal(
      tree.root.find((node) => String(node.type) === "rows"),
      rows,
    );
  } finally {
    await act(() => tree.unmount());
  }
});

test("scan counts stay in place and completion yields the space to the list, including a quick restart", async () => {
  let tree!: ReactTestRenderer;
  const scan = (filesRead: number) => ({
    status: "scanning",
    phase: "reading",
    filesFound: 50,
    filesUnchanged: 0,
    filesRead,
  });
  phone.scan = scan(1);
  await act(() => {
    tree = create(createElement(ScanProgressBanner));
  });
  try {
    const update = async (value: unknown, height: number) => {
      phone.scan = value;
      await act(() => tree.update(createElement(ScanProgressBanner)));
      tree.root
        .find((node) => typeof node.type === "string" && !!node.props.onLayout)
        .props.onLayout({ nativeEvent: { layout: { height } } });
    };
    resetTimedAnimations();
    await update(scan(2), 100);
    await update(scan(3), 100);
    assert.equal(timedAnimations(), 1, "only the bar's fill moves");
    await update(null, 0);
    assert.equal(timedAnimations(), 2);
    await update(scan(0), 140);
    assert.equal(timedAnimations(), 3);
    phone.reduced = true;
    await update(null, 0);
    assert.equal(timedAnimations(), 3);
  } finally {
    await act(() => tree.unmount());
    phone.reduced = false;
  }
});

test("album failure and retry, the completed song index and About shows resize in place", async () => {
  let retries = 0;
  const note = (state: "loading" | "error" | "ready") =>
    createElement(LibraryReadNote, {
      queryKey: "albums",
      state,
      list: state === "ready" ? "songMatches" : "albums",
      shape: "albums",
      onRetry: () => retries++,
    });
  const shows = (on: boolean) =>
    createElement(ArtistShowsList, { shows: on ? [{ id: "a", startsAt: 0 } as never] : [] });
  for (const [before, after, done] of [
    [note("loading"), note("error"), note("ready")],
    [shows(false), shows(true), shows(false)],
  ] as const) {
    let tree!: ReactTestRenderer;
    await act(() => {
      tree = create(before);
    });
    try {
      const measure = (height: number) =>
        tree.root
          .find((node) => typeof node.type === "string" && !!node.props.onLayout)
          .props.onLayout({ nativeEvent: { layout: { height } } });
      resetTimedAnimations();
      measure(before.type === ArtistShowsList ? 0 : 200);
      await act(() => tree.update(after));
      measure(120);
      assert.equal(timedAnimations(), 1);
      if (after.type === LibraryReadNote) {
        tree.root
          .find((node) => typeof node.type === "string" && !!node.props.onPress)
          .props.onPress();
        assert.equal(retries, 1);
        await act(() => tree.update(before));
        measure(200);
      }
      await act(() => tree.update(done));
      measure(0);
      assert.equal(timedAnimations(), before.type === ArtistShowsList ? 2 : 3);
    } finally {
      await act(() => tree.unmount());
    }
  }
});

test("a visible read replaces a placeholder, leaving buffered and recycled songs still", async () => {
  let tree!: ReactTestRenderer;
  const draw = (id: number, ready: boolean) => createElement(ReadSong, { id, ready }, String(id));
  await act(() => {
    tree = create(draw(1, false));
  });
  try {
    const enter = () => tree.root.findByType("view" as never).props.entering;
    assert.equal(enter(), undefined);
    await act(() => tree.update(draw(1, true)));
    resetTimedAnimations();
    enter()({ targetGlobalOriginY: 810, targetHeight: 60, windowHeight: 800 });
    assert.equal(timedAnimations(), 0);
    enter()({ targetGlobalOriginY: 200, targetHeight: 60, windowHeight: 800 });
    assert.equal(timedAnimations(), 1);
    await act(() => tree.update(draw(2, true)));
    assert.equal(enter(), undefined);
  } finally {
    await act(() => tree.unmount());
  }
});

test("the last favorite and Undo swap the body while ordinary list changes keep it mounted", async () => {
  const body = (empty: boolean) =>
    createElement(FavoritesBody, { empty }, empty ? "empty" : "songs");
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(body(false));
  });
  try {
    const frame = () => tree.root.findByType("view" as never);
    const list = frame();
    await act(() => tree.update(body(false)));
    assert.equal(frame(), list);
    await act(() => tree.update(body(true)));
    assert.notEqual(frame(), list);
    assert.equal(typeof frame().props.entering, "function");
    await act(() => tree.update(body(false)));
    assert.equal(frame().props.children, "songs");
    phone.reduced = true;
    await act(() => tree.update(body(true)));
    assert.equal(frame().props.entering, undefined);
  } finally {
    phone.reduced = false;
    await act(() => tree.unmount());
  }
});

test("an in-memory summary replaces an earlier order skeleton only on that first load", async () => {
  let tree!: ReactTestRenderer;
  const draw = (id: number, opening: boolean) =>
    createElement(ReadSong, { id, ready: true, opening }, String(id));
  await act(() => {
    tree = create(draw(1, true));
  });
  try {
    const enter = () => tree.root.findByType("view" as never).props.entering;
    assert.equal(typeof enter(), "function");
    await act(() => tree.update(draw(2, false)));
    assert.equal(enter(), undefined);
    await act(() => tree.update(createElement(ReadSong, { key: "new", id: 3, ready: true })));
    assert.equal(enter(), undefined);
  } finally {
    await act(() => tree.unmount());
  }
});
