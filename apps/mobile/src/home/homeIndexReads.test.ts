import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// #1699 review: each index of Home reads In your orbit, From your library and Community
// playlists only when it holds their row, so an index of history rows asks YouTube Music
// nothing and adds no focus listener.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Reads {
  calls: string[];
  orbit: number | undefined;
  library: number | undefined;
  community: number;
}
const reads: Reads = { calls: [], orbit: 9, library: 4, community: 3 };
Object.assign(globalThis, { __homeIndexReads: reads, __homeIndexStrings: catalogueOf("en") });

const read = (name: string, value: string) =>
  `export const ${name} = () => { globalThis.__homeIndexReads.calls.push(${JSON.stringify(name)}); return ${value}; };`;

const [{ HomeIndex }] = await loadWithStubs<[typeof import("./HomeIndex.tsx")]>(
  [import.meta.resolve("./HomeIndex.tsx")],
  {
    ...nativeStubs(),
    "./inYourOrbit": stubModule(
      read(
        "useInYourOrbit",
        "globalThis.__homeIndexReads.orbit === undefined ? undefined : Array(globalThis.__homeIndexReads.orbit).fill(0)",
      ),
    ),
    "./fromYourLibrary": stubModule(
      read(
        "useFromYourLibrary",
        "globalThis.__homeIndexReads.library === undefined ? undefined : Array(globalThis.__homeIndexReads.library).fill(0)",
      ),
    ),
    "./communityPlaylists": stubModule(
      [
        read("useCommunityPlaylists", "Array(globalThis.__homeIndexReads.community).fill(0)"),
        read("useKeptCommunityPlaylists", "Array(globalThis.__homeIndexReads.community).fill(0)"),
      ].join("\n"),
    ),
    "./mostPlayedOfAllTime": stubModule(
      `export const useMostPlayedOfAllTime = () => ({ albums: [1], artists: [1, 2] });`,
    ),
    "@/library/hooks": stubModule(
      `export const useLibraryCounts = () => ({ albums: 12, favorites: 5 });`,
    ),
    "@/localisation/localisation": stubModule(
      `export const useLocalisation = () => ({ strings: globalThis.__homeIndexStrings });`,
    ),
    "@/catalog/EntryRow": stubModule(`export const EntryRow = "entryRow";`),
    "@/catalog/Hairline": stubModule(`export const Hairline = "hairline";`),
    "@/lib/renderCost": stubModule(`export const RenderCost = ({ children }) => children;`),
    "./homeOpening": stubModule(`export const SECTION_GAP = 24;`),
    "./homeIndexPages": stubModule(`export const HOME_INDEX_PAGES = {};`),
  },
);

type Ids = Parameters<typeof HomeIndex>[0]["ids"];

const drawn = (ids: Ids): ReactTestRenderer => {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(HomeIndex, { ids, home: {} as never }));
  });
  return renderer!;
};

/** Each entry row's label and count, in order. */
const rows = (renderer: ReactTestRenderer): [string, number | undefined][] =>
  renderer.root
    .findAllByType("entryRow" as never)
    .map((row) => [row.props.label as string, row.props.count as number | undefined]);

const readsFor = (ids: Ids): string[] => {
  reads.calls = [];
  const renderer = drawn(ids);
  const called = [...new Set(reads.calls)].sort();
  act(() => renderer.unmount());
  return called;
};

test("an index of history rows reads none of the playlist sections", () => {
  assert.deepEqual(readsFor(["recently-added", "favorites", "stats"]), []);
});

test("an index reads only the playlist sections whose rows it holds", () => {
  assert.deepEqual(readsFor(["in-your-orbit", "favorites"]), ["useInYourOrbit"]);
  assert.deepEqual(readsFor(["from-your-library"]), ["useFromYourLibrary"]);
  assert.deepEqual(readsFor(["stats", "community-playlists"]), ["useCommunityPlaylists"]);
});

test("each playlist row shows how many things its page holds", () => {
  const renderer = drawn([
    "in-your-orbit",
    "from-your-library",
    "community-playlists",
    "favorites",
  ]);
  assert.deepEqual(rows(renderer), [
    ["In your orbit", 9],
    ["From your library", 4],
    ["Community playlists", 3],
    ["Favorites", 5],
  ]);
  act(() => renderer.unmount());
});

test("a playlist section still unread or holding nothing leaves its row out", () => {
  reads.library = undefined;
  reads.community = 0;
  const renderer = drawn(["in-your-orbit", "from-your-library", "community-playlists"]);
  assert.deepEqual(rows(renderer), [["In your orbit", 9]]);
  act(() => renderer.unmount());
  reads.library = 4;
  reads.community = 3;
});
