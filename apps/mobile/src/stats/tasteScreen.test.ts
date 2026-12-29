import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const scope = { shown: undefined as unknown };
Object.assign(globalThis, { __tasteScreen: scope });

const MODULES = [import.meta.resolve("../app/library/stats/taste.tsx")];
const [{ default: StatsTasteScreen }] = await loadWithStubs<
  [typeof import("../app/library/stats/taste.tsx")]
>(MODULES as never, {
  ...stubImports(MODULES, /^(?:react|@wave\/core)$/, {
    "react-native": {
      View: `"view"`,
      useWindowDimensions: `() => ({ fontScale: 1 })`,
    },
    "@/catalog/grid": {
      BODY_LINE: `22`,
      CELL: `8`,
      grid: `{ row: 56 }`,
      SUBHEADLINE_LINE: `20`,
    },
    "@/catalog/SkeletonLine": { SkeletonLine: `"skeletonLine"` },
    "@/catalog/Skeletons": { SkeletonGroup: `"skeletonGroup"` },
    "@/catalog/TitledSection": { TitledSection: `"section"` },
    "@/components/EmptyState": { EmptyState: `"empty"` },
    "@/components/StagedSections": { StagedSections: `({ children }) => children` },
    "@/components/Text": { Text: `"text"` },
    "@/stats/StatsPage": { StatsPage: `({ children }) => children` },
    "@/stats/taste": { useStatsTaste: `() => globalThis.__tasteScreen.shown` },
    "@/stats/TasteViews": {
      MusicalAge: `"age"`,
      DecadesHeard: `"decades"`,
      LibraryHeard: `"library"`,
      DevicesHeard: `"devices"`,
    },
  }),
  ...nativeStubs(),
});

test("Taste and Library shows placeholders while first read, then its sections", () => {
  scope.shown = undefined;
  let tree: ReactTestRenderer | undefined;
  try {
    act(() => {
      tree = create(createElement(StatsTasteScreen));
    });
    const loading = tree!.root.findAllByType("skeletonGroup" as never);
    assert.equal(loading.length, 1, "the page shows placeholders while it is first read");
    assert.equal(loading[0]!.props.label, catalogueOf("en").statsTaste.loading);
    assert.equal(tree!.root.findAllByType("section" as never).length, 0);

    scope.shown = { age: 38, decades: null, library: null, devices: [] };
    act(() => tree!.update(createElement(StatsTasteScreen)));
    assert.equal(tree!.root.findAllByType("skeletonGroup" as never).length, 0);
    assert.equal(tree!.root.findAllByType("section" as never).length, 1);
    assert.equal(tree!.root.findAllByType("age" as never).length, 1);
  } finally {
    act(() => tree?.unmount());
  }
});
