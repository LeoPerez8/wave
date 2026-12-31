import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A tapped tab shows whole from its first frame on every phone: a slide or fade had its start set
// from the commit that shows the tab, and Home showed whole, dimmed and came up again (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  /** The phone's measured verdict; null before it was measured. */
  verdict: null as { effects: "full" | "simple" } | null,
  active: { id: 7 } as { id: number } | null,
  ended: [] as number[],
  /** What Search's glyph was told to do. */
  glyph: [] as string[],
};
Object.assign(globalThis, { __tabEntryTest: harness });
const h = "globalThis.__tabEntryTest";

// No stub of Reanimated or the UI thread: an entry that moves the tab screens can't load here.
const [{ useTabEntry }] = await loadWithStubs<[typeof import("./tabEntry.ts")]>(
  [import.meta.resolve("./tabEntry.ts")],
  {
    "@/lib/timing": stubModule(`
      const scope = ${h};
      export const activeTiming = () => scope.active;
      export const timingTransitionEnd = id => scope.ended.push(id);
    `),
    "@/glass/phoneEffects": stubModule(`export const measuredVerdict = () => ${h}.verdict;`),
    "@/search/glyphFlight": stubModule(`
      const { glyph } = ${h};
      export const sendSearchGlyph = () => glyph.push("send");
      export const recallSearchGlyph = () => glyph.push("recall");
    `),
  },
);

type Enter = ReturnType<typeof useTabEntry>;
const Probe = ({ seen }: { seen: (enter: Enter) => void }) => {
  seen(useTabEntry());
  return null;
};
const mount = (): Enter => {
  const seen: Enter[] = [];
  act(() => {
    create(createElement(Probe, { seen: (enter) => seen.push(enter) }));
  });
  return seen.at(-1)!;
};

beforeEach(() => {
  harness.verdict = null;
  harness.active = { id: 7 };
  harness.ended.length = 0;
  harness.glyph.length = 0;
});

for (const effects of ["full", "simple", null] as const) {
  test(`a tapped tab is whole in the commit that shows it, measured ${effects}`, () => {
    harness.verdict = effects && { effects };
    mount()("library", "index");
    assert.deepEqual(harness.ended, [7], "nothing is left to move once it shows");
  });
}

test("with no tap being timed nothing is ended", () => {
  harness.active = null;
  mount()("index", "library");
  assert.deepEqual(harness.ended, []);
});

test("Search's glyph flies as Search opens, and back as another tab does", () => {
  const enter = mount();
  enter("index", "library");
  assert.deepEqual(harness.glyph, []);
  enter("library", "search");
  assert.deepEqual(harness.glyph, ["send"]);
  enter("search", "library");
  assert.deepEqual(harness.glyph, ["send", "recall"]);
});

test("on a phone measured weak Search's glyph stays put", () => {
  harness.verdict = { effects: "simple" };
  const enter = mount();
  enter("index", "search");
  enter("search", "index");
  assert.deepEqual(harness.glyph, []);
});
