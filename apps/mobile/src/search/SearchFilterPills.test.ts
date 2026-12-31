import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import type { SearchFilter } from "@wave/core";

import { drawnStyle, flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// A tapped filter slides to the front of the row and back, with every other one still in sight.

const phoneText = { language: "en", scrolled: () => 0 };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __pills: phoneText });

const url = import.meta.resolve("./SearchFilterPills.tsx");
const [{ SearchFilterPills }] = await loadWithStubs<[typeof import("./SearchFilterPills.tsx")]>(
  [url],
  {
    ...flightStubs,
    ...stubImports([url], /^react$|^@wave\/core$/, {
      "react-native": {
        useWindowDimensions: "() => ({ fontScale: 1 })",
      },
      "@/catalog/grid": { grid: "({ margin: 16 })" },
      "@/components/FilterPill": {
        FILTER_PILL_SLOP: "4",
        FilterPill: '"pill"',
      },
      "@/localisation/localisation": {
        useLocalisation:
          '() => ({ language: globalThis.__pills.language, strings: { playbackText: { songs: "songs", coversAndRemixes: "coversAndRemixes", albums: "albums", artists: "artists", lyricsSearchSection: "lyrics", searchFilters: "Search filters" } } })',
      },
    }),
    "react-native-reanimated": stubModule(`
      export * from ${JSON.stringify(flightStubs["react-native-reanimated"])};
      import Animated from ${JSON.stringify(flightStubs["react-native-reanimated"])};
      export default { ...Animated, ScrollView: "scroll" };
      export const cancelAnimation = value => value.set(value.get());
      export const useAnimatedRef = () => null;
      export const useAnimatedScrollHandler = handlers => handlers;
      export const useAnimatedReaction = read => { globalThis.__pills.scrolled = read; };
      export const scrollTo = () => {};
    `),
    "@/motion/motionDuration": flightStubs["@/motion/motionDuration"],
    "react-native-worklets": flightStubs["react-native-worklets"],
  },
);

const WIDTHS: Readonly<Record<string, number>> = {
  songs: 60,
  coversAndRemixes: 120,
  albums: 50,
  artists: 60,
  lyrics: 50,
};
let tree: ReactTestRenderer;

const draw = (on: SearchFilter[]) => createElement(SearchFilterPills, { on, onToggle: () => {} });
const show = (on: SearchFilter[]) => act(async () => tree.update(draw(on)));
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
const pills = () => tree.root.findAll((node) => (node.type as unknown) === "pill");
const placeOf = (pill: ReactTestInstance): ReactTestInstance => {
  let node = pill.parent!;
  while ((node.type as unknown) !== "view") node = node.parent!;
  return node;
};
/** How far each pill stands from its own place, by its label. */
const shifts = (): Record<string, number> =>
  Object.fromEntries(
    pills().map((pill) => {
      const { transform } = drawnStyle(placeOf(pill).props.style);
      return [pill.props.label, (transform as [{ translateX: number }])[0].translateX];
    }),
  );
const layOut = () =>
  act(async () => {
    for (const pill of pills())
      placeOf(pill).props.onLayout({
        nativeEvent: { layout: { width: WIDTHS[pill.props.label]! } },
      });
  });

const HOME = { songs: 0, coversAndRemixes: 0, albums: 0, artists: 0, lyrics: 0 };
const ALBUMS_FIRST = { ...HOME, songs: 54, coversAndRemixes: 54, albums: -188 };

beforeEach(async () => {
  phone.scale = 1;
  phone.running.clear();
  phoneText.language = "en";
  await act(async () => {
    tree = create(draw([]));
  });
  await layOut();
});
afterEach(() => act(async () => tree.unmount()));

/** Drags the row to [x], and lets go. */
const scrollBy = (x: number) =>
  tree.root.findByType("scroll" as never).props.onScroll.onScroll({ contentOffset: { x } });

test("a tapped pill slides to the front, and goes back to its place when it's turned off", async () => {
  assert.deepEqual(shifts(), HOME);
  scrollBy(80);
  await show(["albums"]);
  assert.deepEqual(shifts(), HOME);
  await pass(210);
  assert.deepEqual(
    shifts(),
    { ...HOME, songs: 27, coversAndRemixes: 27, albums: -94 },
    "all of them halfway at once",
  );
  assert.equal(phoneText.scrolled(), 40, "and the row's scroll with them");
  await pass(300);
  assert.deepEqual(shifts(), ALBUMS_FIRST);
  assert.equal(phoneText.scrolled(), 0);
  await show([]);
  await pass(500);
  assert.deepEqual(shifts(), HOME);
});

test("turned off halfway, it goes back from where it is", async () => {
  await show(["albums"]);
  await pass(210);
  const reached = shifts()["albums"]!;
  await show([]);
  assert.equal(shifts()["albums"], reached);
  await pass(500);
  assert.deepEqual(shifts(), HOME);
});

test("no pill changes places in the tree, so a screen reader stays on the one tapped", async () => {
  const labels = () => pills().map(({ props }) => props.label);
  const before = labels();
  await show(["lyrics", "albums"]);
  assert.deepEqual(labels(), before);
  assert.deepEqual(
    pills()
      .filter(({ props }) => props.selected)
      .map(({ props }) => [props.label, props.appearance]),
    [
      ["albums", "search"],
      ["lyrics", "search"],
    ],
  );
});

test("in another language the row is measured anew", async () => {
  await show(["albums"]);
  phoneText.language = "pt-BR";
  await show(["albums"]);
  await act(async () => {
    for (const pill of pills())
      placeOf(pill).props.onLayout({
        nativeEvent: { layout: { width: 80 } },
      });
  });
  assert.deepEqual(shifts(), { ...HOME, songs: 84, coversAndRemixes: 84, albums: -168 });
});

test("with Remove animations the pills are in place at once", async () => {
  phone.scale = 0;
  scrollBy(80);
  await show(["albums"]);
  await pass(1);
  assert.deepEqual(shifts(), ALBUMS_FIRST);
  assert.equal(phoneText.scrolled(), 0);
});
