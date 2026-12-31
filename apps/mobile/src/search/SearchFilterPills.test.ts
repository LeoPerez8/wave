import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import type { SearchFilter } from "@wave/core";

import { drawnStyle, flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// A tapped filter slides to the front of the row and back, with every other one still in sight.

const phoneText = { language: "en" };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __pills: phoneText });

const url = import.meta.resolve("./SearchFilterPills.tsx");
const [{ SearchFilterPills }] = await loadWithStubs<[typeof import("./SearchFilterPills.tsx")]>(
  [url],
  {
    ...flightStubs,
    ...stubImports([url], /^react$|^@wave\/core$/, {
      "react-native": {
        ScrollView: '"scroll"',
        useWindowDimensions: "() => ({ fontScale: 1 })",
      },
      "@/catalog/grid": { grid: "({ margin: 16 })" },
      "@/components/FilterPill": {
        FILTER_PILL_SLOP: "4",
        FILTER_PILL_CHECK_WIDTH: "24",
        FilterPill: '"pill"',
      },
      "@/localisation/localisation": {
        useLocalisation:
          '() => ({ language: globalThis.__pills.language, strings: { playbackText: { songs: "songs", coversAndRemixes: "coversAndRemixes", albums: "albums", artists: "artists", lyricsSearchSection: "lyrics", searchFilters: "Search filters" } } })',
      },
    }),
    "react-native-reanimated": stubModule(`
      export * from ${JSON.stringify(flightStubs["react-native-reanimated"])};
      export { default } from ${JSON.stringify(flightStubs["react-native-reanimated"])};
      export const withDelay = (_, timing) => timing;
    `),
    "@/motion/motionDuration": flightStubs["@/motion/motionDuration"],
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
let scrolls: { x: number; animated: boolean }[];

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
const layOut = (extra = 0) =>
  act(async () => {
    for (const pill of pills())
      placeOf(pill).props.onLayout({
        nativeEvent: { layout: { width: WIDTHS[pill.props.label]! + extra } },
      });
  });

const HOME = { songs: 0, coversAndRemixes: 0, albums: 0, artists: 0, lyrics: 0 };
const ALBUMS_FIRST = { ...HOME, songs: 78, coversAndRemixes: 78, albums: -188 };

beforeEach(async () => {
  phone.scale = 1;
  phone.running.clear();
  phoneText.language = "en";
  scrolls = [];
  await act(async () => {
    tree = create(draw([]), {
      createNodeMock: () => ({ scrollTo: (to: (typeof scrolls)[number]) => scrolls.push(to) }),
    });
  });
  await layOut();
});
afterEach(() => act(async () => tree.unmount()));

test("a tapped pill slides to the front, and goes back to its place when it's turned off", async () => {
  assert.deepEqual(shifts(), HOME);
  await show(["albums"]);
  assert.deepEqual(shifts(), HOME);
  await pass(210);
  assert.ok(shifts()["albums"]! < 0 && shifts()["albums"]! > -188);
  await pass(300);
  assert.deepEqual(shifts(), ALBUMS_FIRST);
  assert.deepEqual(scrolls, [{ x: 0, animated: true }]);
  await show([]);
  await pass(500);
  assert.deepEqual(shifts(), HOME);
  assert.equal(scrolls.length, 1);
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

test("a check on its way doesn't count as the pill's width", async () => {
  await show(["albums"]);
  await layOut(11);
  await pass(500);
  assert.deepEqual(shifts(), ALBUMS_FIRST);
});

test("in another language the row is measured anew", async () => {
  await show(["albums"]);
  phoneText.language = "pt-BR";
  await show(["albums"]);
  await act(async () => {
    for (const pill of pills())
      placeOf(pill).props.onLayout({
        nativeEvent: { layout: { width: 80 + (pill.props.selected ? 24 : 0) } },
      });
  });
  assert.deepEqual(shifts(), { ...HOME, songs: 108, coversAndRemixes: 108, albums: -168 });
});

test("with Remove animations the pills are in place at once", async () => {
  phone.scale = 0;
  await show(["albums"]);
  assert.deepEqual(shifts(), ALBUMS_FIRST);
  assert.deepEqual(scrolls, [{ x: 0, animated: false }]);
});
