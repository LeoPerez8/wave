import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  resetTimedAnimations,
  timedAnimations,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

const changes = {
  home: { recentlyAdded: [1], recentlyPlayed: [2], mostPlayed: [3], favorites: [4] },
  stages: 0,
  rendered: [] as string[],
  nothing: false,
  tickets: 0,
  hold: undefined as unknown,
  estimates: [] as number[],
  onScroll: undefined as unknown,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __DEV__: false, __homeRows: changes });

const noop = (name: string) => stubModule(`export const ${name} = () => null;`);
const [{ default: Home }] = await loadWithStubs<[typeof import("../app/(tabs)/index.tsx")]>(
  [import.meta.resolve("../app/(tabs)/index.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({ IconSettings: "IconSettings" }),
    "expo-router": stubModule("export const Link = null; export const useFocusEffect = () => {};"),
    "react-native": stubModule(`export const View = "view", Pressable = "press";
      export const useWindowDimensions = () => ({ width: 400, height: 800, fontScale: 1 });`),
    "react-native-safe-area-context": stubModule(
      "export const useSafeAreaInsets = () => ({ top: 0 });",
    ),
    "@/lib/renderCost": noop("useRenderCost"),
    "@/lib/screenTiming": noop("useScreenContent"),
    "@/lib/timingRouter": stubModule("export const router = {};"),
    "@/localisation/localisation": stubModule(
      "export const useLocalisation = () => ({ strings: { home: {}, settings: {} } });",
    ),
    "@/catalog/grid": stubModule("export const CELL = 8; export const grid = {margin: 16};"),
    "@/components/EmptyState": stubModule('export const EmptyState = () => "empty";'),
    "@/components/IconButton": noop("IconButton"),
    "@/components/LargeTitleScreen":
      stubModule(`export const LargeTitleScreen = ({ children, onScroll }) => {
      globalThis.__homeRows.onScroll = onScroll;
      return children;
    };`),
    "@/lib/backgroundWork": stubModule(
      "export const fingerDown = { isDown: () => false, subscribe: () => () => {} };",
    ),
    "@/components/Text": noop("Text"),
    "@/components/StagedSections":
      stubModule(`export const StagedSections = ({ children, hold, estimate }) => {
      globalThis.__homeRows.stages++;
      globalThis.__homeRows.hold = hold;
      globalThis.__homeRows.estimates = children.map((_, index) => estimate(index));
      return children;
    };`),
    "@/home/useHomeFollow":
      stubModule(`export const HomeFollowProvider = ({ children }) => children;
      export const useOpeningTickets = () => globalThis.__homeRows.tickets;`),
    "@/home/homeArrangement":
      stubModule(`const arrangement = { sections: ["upcoming-shows", "artist-mixes", "stats", "most-played", "in-your-orbit"] };
      export const useHomeArrangement = () => arrangement;
      export const homeTitleLongPress = () => {};`),
    "@/home/homeTitleHint": noop("useHomeTitleFlow"),
    "@/home/HomeSection": stubModule(`
      export const HomeDiscoverRowsProvider = ({ children }) => children;
      export const HomeSection = ({ id, home }) => {
        globalThis.__homeRows.rendered.push(id);
        return id === "most-played" ? String(home.favorites[0]) : null;
      };`),
    "@/home/HomeRefreshControl": noop("HomeRefreshControl"),
    "@/home/homeContent": stubModule(
      "export const useHomeScreenContent = () => globalThis.__homeRows.home;",
    ),
    "@/home/homeContentDrawn": noop("useHomeContentDrawn"),
    "@/settings/ytMusic": noop("useYtMusicEnabled"),
    "@/library/nothingToShow": stubModule(
      "export const useNothingToShow = () => globalThis.__homeRows.nothing;",
    ),
    "@/home/homeSnapshot": stubModule(
      "export const startSavingHomeSnapshot=()=>{}, usePersonalPlaylistCount=()=>0;",
    ),
    "@/home/useHomeWorkSight": noop("useHomeWorkSight"),
    "@/selection/useHomeSelection": stubModule(
      "const selection = { end: () => {} }; export const useHomeSelection = () => selection;",
    ),
    "@/perf/perf": noop("useRenderCount"),
    "@/stats/hooks": noop("useRecapToAnnounce"),
    "@/home/HomeRecap": noop("HomeRecap"),
    "@/motion/menuRequest": noop("openArmedAnchoredMenu"),
  },
);

test("changing Favorites bypasses staging and every sibling, but clearing play history updates the layout", () => {
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Home));
    });
    assert.equal(changes.rendered.length, 5);
    changes.rendered = [];
    changes.home = { ...changes.home, favorites: [5] };
    act(() => renderer!.update(createElement(Home)));
    assert.equal(changes.stages, 1);
    assert.deepEqual(changes.rendered, ["most-played"]);
    assert.ok(JSON.stringify(renderer!.toJSON()).includes('"5"'));
    changes.home = { ...changes.home, mostPlayed: [], recentlyPlayed: [] };
    act(() => renderer!.update(createElement(Home)));
    assert.equal(changes.stages, 2);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("Home's empty state shows only when there is nothing to show (#2452)", () => {
  let renderer: ReactTestRenderer | undefined;
  const drawn = () => JSON.stringify(renderer!.toJSON());
  try {
    // Someone who only streams: no Library song, but something else to show.
    changes.home = { recentlyAdded: [], recentlyPlayed: [2], mostPlayed: [3], favorites: [4] };
    changes.nothing = false;
    act(() => {
      renderer = create(createElement(Home));
    });
    assert.ok(!drawn().includes('"empty"'));
    assert.ok(drawn().includes('"4"'), "Home's sections show");
    changes.home = { recentlyAdded: [], recentlyPlayed: [], mostPlayed: [], favorites: [] };
    changes.nothing = true;
    act(() => renderer!.update(createElement(Home)));
    assert.ok(drawn().includes('"empty"'));
  } finally {
    act(() => renderer?.unmount());
  }
});

test("first play closes the hint in place and clearing history brings it back", () => {
  let tree!: ReactTestRenderer;
  changes.nothing = false;
  changes.home = { recentlyAdded: [1], recentlyPlayed: [], mostPlayed: [], favorites: [] };
  act(() => {
    tree = create(createElement(Home));
  });
  try {
    const measure = (height: number) =>
      tree.root
        .find(
          (node) =>
            node.type === ("view" as never) &&
            node.props.collapsable === false &&
            node.props.pointerEvents !== "box-none" &&
            node.props.onLayout,
        )
        .props.onLayout({ nativeEvent: { layout: { height } } });
    resetTimedAnimations();
    measure(82);
    assert.equal(timedAnimations(), 0);
    changes.home = { ...changes.home, recentlyPlayed: [2], mostPlayed: [2] };
    act(() => tree.update(createElement(Home)));
    measure(0);
    assert.equal(timedAnimations(), 1);
    changes.home = { ...changes.home, recentlyPlayed: [], mostPlayed: [] };
    act(() => tree.update(createElement(Home)));
    measure(82);
    assert.equal(timedAnimations(), 2);
  } finally {
    act(() => tree.unmount());
  }
});

test("Home's sections are held by its own scroll, and kept tickets count in the opening estimate", () => {
  let tree!: ReactTestRenderer;
  const opening = (tickets: number) => {
    changes.tickets = tickets;
    act(() => {
      tree = create(createElement(Home));
    });
    const estimate = changes.estimates[0]!;
    act(() => tree.unmount());
    return estimate;
  };
  assert.equal(opening(0), 0);
  assert.ok(opening(2) > 200);
  changes.tickets = 0;
  assert.ok(changes.onScroll);
  assert.equal(changes.onScroll, (changes.hold as { onScroll: unknown }).onScroll);
});
