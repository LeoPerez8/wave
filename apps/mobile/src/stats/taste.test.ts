import assert from "node:assert/strict";
import { test } from "node:test";
import { longListBurstPace, type LibraryQueryTraits, type LibraryReads } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Drawn {
  readonly reads: LibraryReads;
  readonly traits?: LibraryQueryTraits<unknown>;
}
const drawn: Drawn[] = [];
Object.assign(globalThis, { __tasteQueries: drawn });

const MODULES = [import.meta.resolve("./taste.ts")];
const [taste] = await loadWithStubs<[typeof import("./taste.ts")]>(
  MODULES as never,
  {
    "react-native": stubModule(
      "export const AppState = { addEventListener: () => ({ remove() {} }) };",
    ),
    ...stubImports(MODULES, /^(?:react|effect\/.*|@wave\/.*|@\/home\/useLocalDay)$/, {
      "@/library/sharedQueries": {
        libraryQuery: `(key, reads, read, traits) => ({ key, reads, traits })`,
        useLibraryQuery: `(query) => void globalThis.__tasteQueries.push(query)`,
      },
      "@/localisation/localisation": { useLocalisation: `() => ({ language: "en" })` },
    }),
  },
  { compiled: true },
);

/** The query [useQuery] draws. */
const queryOf = (useQuery: () => unknown): Drawn => {
  function Page() {
    useQuery();
    return null;
  }
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(Page));
  });
  act(() => tree!.unmount());
  return drawn.at(-1)!;
};

test("the age, the decades and a decade's songs follow release dates, and Never played doesn't", () => {
  assert.equal(queryOf(taste.useStatsTaste).reads.releaseDates, true);
  assert.equal(queryOf(() => taste.useStatsDecade(1990)).reads.releaseDates, true);
  assert.equal(queryOf(taste.useNeverPlayed).reads.releaseDates, undefined);
});

test("a decade's songs and Never played pace their reads as other long lists do", () => {
  for (const useList of [() => taste.useStatsDecade(1990), taste.useNeverPlayed])
    assert.equal(queryOf(useList).traits?.burstPace?.(Array(2000)), longListBurstPace(2000));
});
