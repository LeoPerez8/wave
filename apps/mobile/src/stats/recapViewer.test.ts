import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

const strings = catalogueOf("en");
const state = {
  strings,
  landed: false,
  crossings: [] as number[],
  taste: undefined as { age: number } | undefined,
  cover: undefined as { cover: { from?: unknown; open: boolean } } | undefined,
  back: undefined as (() => boolean) | undefined,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __viewer: state });

const modules = [import.meta.resolve("./RecapStories.tsx")] as const;
const [{ RecapStories }] = await loadWithStubs<[typeof import("./RecapStories.tsx")]>(modules, {
  ...stubImports(modules, /^(react|@wave\/core|\.\/posterRail|\.\/recapPath)$/, {
    "react-native": { Platform: '{ OS: "web" }', View: '"view"', ScrollView: '"scroll"' },
    "react-native-safe-area-context": { useSafeAreaInsets: "() => ({ top: 0, bottom: 0 })" },
    "expo-router": { Stack: '({Screen: "screen"})' },
    "expo-status-bar": { StatusBar: '"status"' },
    "@/catalog/grid": { CELL: "8", grid: "({ gutter: 16 })" },
    "@/localisation/localisation": { useLocalisation: "() => globalThis.__viewer" },
    "@/motion/Liquid": { LiquidPager: '"pager"' },
    "@/motion/Press": { Press: '"press"' },
    "@/components/IconButton": { IconButton: '"button"' },
    "@/components/Text": { PlainText: '"text"' },
    "@/overlay/back": {
      addScreenBackHandler:
        "(fn) => { globalThis.__viewer.back = fn; return () => { globalThis.__viewer.back = undefined; }; }",
    },
    "@/motion/Arrival": { Arrival: "({ children }) => children ?? null" },
    "@/motion/MotionSwap": { MotionSwap: "({ children }) => children" },
    "@/share/SharePreviewLayer": { SharePreviewLayer: "({ children }) => children" },
    "@/motion/FlightLayer": {
      FlightEnd: '"flightEnd"',
      useFlightProgress: "() => ({ get: () => 1 })",
      useFlightLanded: "() => globalThis.__viewer.landed",
    },
    "@/motion/flightScene": { FlightStage: '"stage"' },
    "./recapFlight": { POSTER_PART: '"poster"' },
    "./recapViewerMotion": {
      useViewerArea: `await (async () => {
        const { useState } = await import(${JSON.stringify(import.meta.resolve("react"))});
        return () => {
          const [area, setArea] = useState({ width: 0, height: 0 });
          return { area, onLayout: ({ nativeEvent }) => setArea(nativeEvent.layout) };
        };
      })()`,
      ViewerChrome: "({ children }) => children",
      ViewerControl: "({ children }) => children",
      PageMarker: '"marker"',
      CoverGrowing: "(props) => { globalThis.__viewer.cover = props; return null; }",
    },
    "./recapFields": { useRecapPosterTint: "() => ({ ink: 'teal' })" },
    "./recapMusic": { useRecapMusic: "() => ({ song: null, canMute: true })" },
    "./taste": { useRecapTaste: "() => globalThis.__viewer.taste" },
    "./RecapPoster": { RecapPoster: '"poster"' },
    "./RecapShare": { RecapSharePreview: '"share"' },
  }),
  "react-native-reanimated": stubModule(`
      import { useRef } from ${JSON.stringify(import.meta.resolve("react"))};
      export default { ScrollView: "scroll", View: "view" };
      export const LayoutAnimationConfig = ({ children }) => children;
      export const useAnimatedStyle = read => read();
      export const useAnimatedScrollHandler = fn => e => fn(e.nativeEvent);
      export const useSharedValue = initial => useRef({
        get: () => initial, set: value => { initial = value; }
      }).current;
    `),
  "react-native-worklets": stubModule(`
      export const scheduleOnRN = (fn, id) => {
        globalThis.__viewer.crossings.push(id);
        fn(id);
      };
    `),
});

test("an expanded cover swipes to another poster, tap or Back restores controls, Share keeps the album when age arrives", () => {
  const screen = () =>
    createElement(RecapStories, {
      recap: { period: { kind: "year", year: 2026 }, slides: [{ kind: "topAlbum" }] } as never,
      onClose: () => assert.fail("the Recap should stay open"),
    });
  let tree!: ReactTestRenderer;
  const all = (kind: string) => tree.root.findAllByType(kind as never);
  const share = () => tree.root.findByProps({ label: strings.recap.shareSlide }).props.onPress();
  let offset = 0;
  const resize = (width: number, height: number) => {
    act(() =>
      all("view")
        .find((v) => v.props.onLayout)!
        .props.onLayout({ nativeEvent: { layout: { width, height } } }),
    );
    act(() => all("scroll")[0]!.props.onContentSizeChange());
  };
  try {
    act(() => {
      tree = create(screen(), {
        createNodeMock: () => ({
          scrollTo: ({ x }: { x: number }) => {
            offset = x;
          },
        }),
      });
    });
    resize(320, 480);
    assert.equal(all("poster").length, 1, "the card grows over the first poster alone");
    assert.equal(all("scroll")[0]!.children.length, 2, "the others keep their places");
    state.landed = true;
    act(() => tree.update(screen()));
    assert.equal(all("poster").length, 2);
    const [firstPage] = all("scroll")[0]!.findAllByType("press" as never);
    assert.equal(firstPage!.props.style.width, 320);
    assert.notEqual(firstPage!.props.accessibilityRole, "button");
    const segments = all("press").filter((p) => p.props.accessibilityState);
    assert.equal(segments[0]!.props.style.height, 48);
    resize(360, 640);
    // A single native batch can cross the midpoint and come back before React renders.
    act(() => {
      const { onScroll } = all("scroll")[0]!.props;
      for (const x of [150, 200, 211, 170, 0]) onScroll({ nativeEvent: { contentOffset: { x } } });
    });
    assert.deepEqual(state.crossings, [5, 0]);
    assert.equal(
      tree.root.findByProps({ label: strings.recap.previousSlide }).props.disabled,
      true,
    );
    act(() => all("poster")[0]!.props.onExpandCover(() => "cover", "place"));
    assert.equal(all("poster")[0]!.props.onExpandCover, undefined);
    assert.deepEqual([state.cover!.cover.from, state.cover!.cover.open], ["place", true]);
    act(() => all("press")[0]!.props.onPress());
    assert.deepEqual(
      [state.cover!.cover.from, state.cover!.cover.open],
      ["place", false],
      "a tap sends it back to its place",
    );
    assert.equal(all("status")[0]!.props.hidden, false);
    act(() => all("poster")[0]!.props.onExpandCover(() => "cover"));
    assert.equal(all("button").length, 0);
    assert.equal(all("status")[0]!.props.hidden, true);
    act(() => {
      all("scroll")[0]!.props.onScrollBeginDrag();
    });
    assert.equal(state.cover!.cover.from, undefined, "a poster swiped away has no place for it");
    act(() => {
      all("scroll")[0]!.props.onScroll({ nativeEvent: { contentOffset: { x: 360 } } });
    });
    assert.equal(all("button").length, 0);
    resize(800, 360);
    assert.equal(offset, 800);
    act(() => all("press")[1]!.props.onPress());
    resize(360, 640);
    assert.equal(offset, 360);
    assert.equal(all("status")[0]!.props.hidden, false);
    act(() => all("press")[1]!.props.onPress());
    act(() => {
      assert.equal(state.back?.(), true);
    });
    act(share);
    state.taste = { age: 42 };
    act(() => tree.update(screen()));
    assert.equal(all("poster")[0]!.props.taste, undefined);
    assert.equal(all("poster")[1]!.props.taste.age, 42);
    assert.equal(all("poster")[2]!.props.taste, undefined);
    const exported = all("share")[0]!.props.renderPoster(360);
    assert.equal(exported.props.index, 5);
    assert.equal(exported.props.onExpandCover, undefined);
    act(() => all("share")[0]!.props.onClose());
    assert.equal(offset, 720);
    assert.equal(tree.root.findByProps({ label: strings.recap.nextSlide }).props.disabled, true);
  } finally {
    act(() => tree.unmount());
  }
});
