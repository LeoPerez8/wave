import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const events: unknown[] = [];
Object.assign(globalThis, { __artistEvents: events });
const [{ ArtistStack }, overlay, { OverlayFill }] = await loadWithStubs<
  [
    typeof import("./ArtistStack.tsx"),
    typeof import("../overlay/overlay.ts"),
    typeof import("../overlay/OverlayFill.tsx"),
  ]
>(
  [
    import.meta.resolve("./ArtistStack.tsx"),
    import.meta.resolve("../overlay/overlay.ts"),
    import.meta.resolve("../overlay/OverlayFill.tsx"),
  ],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(`
      export * from ${JSON.stringify(countingReanimated)};
      import Animated, { withTiming as time } from ${JSON.stringify(countingReanimated)};
      export default { ...Animated, View: "animated-view", ScrollView: "scroll" };
      export const useAnimatedScrollHandler = handler => handler;
      export const withTiming = (...args) => {
        const target = time(...args);
        return globalThis.pickerFrame ?? target;
      };
    `),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'black';"),
    "react-native": stubModule(
      "export const View='view',ScrollView='scroll',StyleSheet={absoluteFill:{},hairlineWidth:1},useWindowDimensions=()=>({width:384,height:832,fontScale:2});",
    ),
    "@/library/ArtistChoice": stubModule(`
export const artistRows = async ids => ids.map(id => ({id, name: "Artist "+id}));
export const followArtistLink = link => globalThis.__artistEvents.push(link);
export const followStreamedArtistLink = followArtistLink;`),
    "@/nowPlaying/sheet": stubModule(
      "export const closeNowPlayingForLink = open => {globalThis.__artistEvents.push('leave');open()};",
    ),
    "@/nowPlaying/playerMorph": stubModule(
      "export const GoneByQueue = ({ children }) => children;",
    ),
    "@/motion/pressedRect": stubModule(
      "export const pressedRect=()=>({left:23,top:529,right:340,bottom:555}),pressedElement=()=>undefined;",
    ),
    "@/motion/Press": stubModule("export const Press = 'press';"),
    "@/catalog/ArtistImage": stubModule("export const ArtistImage = 'portrait';"),
    "@/components/Text": stubModule("export const Text = 'text';"),
    "@/chrome/chrome": stubModule("export const BACKDROP = {root:'root'};"),
    "@/glass/Glass": stubModule("export const Glass = 'glass';"),
    "@/lib/timing": stubModule("export const beginTiming = () => {};"),
    "react-native-safe-area-context": stubModule(
      "export const useSafeAreaInsets = () => ({top:30,bottom:10,left:0,right:0});",
    ),
    "react-native-worklets": stubModule("export const scheduleOnRN = fn => fn();"),
  },
);

const ids = [3, 8];
function Player({ streamed = false, local = ids }: { streamed?: boolean; local?: number[] }) {
  const entries = overlay.useOverlayEntries();
  return [
    createElement(
      ArtistStack,
      {
        key: "stack",
        label: "Artist 3, Artist 8",
        ...(streamed
          ? {
              targets: [
                { kind: "yt" as const, name: "First" },
                { kind: "unread" as const, name: "Guest" },
              ],
            }
          : { ids: local }),
        fallback: "loading",
      },
      "credit",
    ),
    ...entries.map((entry) =>
      createElement(OverlayFill, { key: entry.id, entry, frontmost: !entry.closing }),
    ),
  ];
}

test("the credit keeps the player open until a particular artist is picked", async () => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Player));
  });
  const tap = async (label: string) =>
    act(() => tree.root.findByProps({ accessibilityLabel: label }).props.onPress());
  await tap("Artist 3, Artist 8");
  assert.deepEqual(events, []);
  await tap("Artist 8");
  assert.deepEqual(events, ["leave", { kind: "open", artistId: 8 }]);
  await finishExit();
  await act(() => tree.unmount());
});

test("Back collapses the portraits and keeps the same credit available", async () => {
  events.length = 0;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Player));
  });
  const credit = () => tree.root.findByProps({ accessibilityLabel: "Artist 3, Artist 8" });
  await act(() => credit().props.onPress());
  assert.equal(credit().props.accessibilityState.expanded, true);
  await act(() => {
    assert.ok(overlay.dismissTopOverlay());
  });
  await finishExit();
  assert.equal(credit().props.accessibilityState.expanded, false);
  await act(() => credit().props.onPress());
  const veil = tree.root.findByProps({ accessibilityLabel: "Close" });
  // Touched, a veil that sank would darken the player and bare the window's edges.
  assert.equal(veil.props.motion, "none");
  assert.equal(veil.props.opacity, 0.2);
  await act(() => veil.props.onPress());
  await finishExit();
  assert.equal(tree.root.findAllByProps({ size: 24 }).length, 2);
  assert.deepEqual(events, []);
  await act(() => tree.unmount());
});

async function finishExit() {
  await act(() => {
    (
      globalThis as typeof globalThis & { __waveTimingDone: (finished: boolean) => void }
    ).__waveTimingDone(true);
  });
}

test("a streamed guest still resolves through the artist link on selection", async () => {
  events.length = 0;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Player, { streamed: true }));
  });
  await act(() =>
    tree.root.findByProps({ accessibilityLabel: "Artist 3, Artist 8" }).props.onPress(),
  );
  await act(() => tree.root.findByProps({ accessibilityLabel: "Guest" }).props.onPress());
  assert.deepEqual(events, ["leave", { kind: "open", target: { kind: "unread", name: "Guest" } }]);
  await finishExit();
  await act(() => tree.unmount());
});

test("a long credit keeps names in reach beyond the three stacked portraits", async () => {
  events.length = 0;
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Player, { local: Array.from({ length: 16 }, (_, i) => i + 1) }));
  });
  assert.equal(tree.root.findAllByProps({ size: 24 }).length, 3);
  await act(() =>
    tree.root.findByProps({ accessibilityLabel: "Artist 3, Artist 8" }).props.onPress(),
  );
  const last = tree.root.findByProps({ accessibilityLabel: "Artist 16" });
  const viewport = tree.root.findByProps({ scrollEventThrottle: 16 });
  assert.ok(viewport.findAllByProps({ accessibilityRole: "link" }).includes(last));
  const card = viewport.parent?.props.style;
  assert.ok(card.top >= 46);
  assert.ok(card.top + card.height <= 473);
  assert.ok(card.height >= last.props.style.height);
  await act(() => last.props.onPress());
  assert.deepEqual(events, ["leave", { kind: "open", artistId: 16 }]);
  await finishExit();
  await act(() => tree.unmount());
});

test("short and scrolling credits fade together with only the stacked portraits animated inside", async () => {
  const frame = globalThis as typeof globalThis & { pickerFrame?: number };
  for (const count of [2, 16]) {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(
        createElement(Player, { local: Array.from({ length: count }, (_, i) => i + 1) }),
      );
    });
    frame.pickerFrame = 0.25;
    await act(() =>
      tree.root.findByProps({ accessibilityLabel: "Artist 3, Artist 8" }).props.onPress(),
    );
    const viewport = tree.root.findByProps({ accessibilityLabel: "Artist 1" }).parent!;
    assert.equal(viewport.props.style?.opacity, 0.5);
    assert.equal(viewport.findAllByProps({ accessibilityRole: "link" }).length, count);
    const animated = viewport.findAll(
      (node) => node !== viewport && String(node.type) === "animated-view",
    );
    assert.deepEqual(
      animated.map((node) => node.findByProps({ size: 46 }).props.artist.name),
      count === 2 ? ["Artist 1", "Artist 2"] : ["Artist 1", "Artist 2", "Artist 3"],
    );
    delete frame.pickerFrame;
    await act(() => {
      overlay.dismissTopOverlay();
    });
    await finishExit();
    await act(() => tree.unmount());
  }
});

test("stacked portraits travel outside the scroll clip and return from the scrolled row", async () => {
  const frame = globalThis as typeof globalThis & { pickerFrame?: number };
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Player, { local: [1, 2, 3, 4, 5] }));
  });
  frame.pickerFrame = 0.5;
  await act(() =>
    tree.root.findByProps({ accessibilityLabel: "Artist 3, Artist 8" }).props.onPress(),
  );
  const moving = tree.root
    .findAllByProps({ size: 46 })
    .filter((image) => image.parent?.props.style?.transform);
  assert.equal(moving.length, 3);
  const first = moving[0]!;
  const scroll = tree.root.findByProps({ scrollEventThrottle: 16 });
  assert.ok(!scroll.findAllByProps({ size: 46 }).includes(first));
  // Halfway from the credit (36,542) to the first row (60,104).
  const transform = () => first.parent?.props.style.transform;
  assert.deepEqual(transform(), [{ translateX: 25 }, { translateY: 300 }, { scale: 35 / 46 }]);
  scroll.props.onScroll({ contentOffset: { y: 20 } });
  frame.pickerFrame = 0.25;
  await act(() => {
    overlay.dismissTopOverlay();
  });
  assert.deepEqual(transform(), [{ translateX: 19 }, { translateY: 404.5 }, { scale: 29.5 / 46 }]);
  delete frame.pickerFrame;
  await finishExit();
  await act(() => tree.unmount());
});
