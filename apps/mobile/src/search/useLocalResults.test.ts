/**
 * Local Search's keystroke (#2248): over the indexed catalog, a query's complete ranking lands
 * in the keystroke's own render when it fits the render's budget; only what doesn't fit goes on
 * in free turns, and a partial ranking is never shown.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import * as core from "../../../../packages/core/src/index.ts";

/** Hits shaped as the app's: a song carries its row. */
type Hit = core.SearchEntry & { readonly song: { readonly id: number } };

/** A 10,000-song Library's index, as the app's catalog builds it. */
const libraryIndex = (): core.SearchIndex<Hit> => {
  const words = ["sun", "song", "samba", "love", "night", "blue", "rain", "star", "day", "moon"];
  const catalog = core.createSearchCatalog<"songs", Hit>(["songs"]);
  const songs = Array.from({ length: 10_000 }, (_, id) => ({
    id,
    title: `${words[id % 10]} ${words[(id * 7) % 10]} ${id}`,
    artist: `${words[(id * 3) % 10]} band`,
  }));
  catalog.update(
    "songs",
    songs,
    (song) => ({ kind: "song", name: song.title, also: [song.artist], song }),
    (song) => song.id,
  );
  while (catalog.work(500));
  return catalog.index()!;
};

const same = (a: unknown[] | undefined, b: unknown[]) =>
  a !== undefined && a.length === b.length && a.every((value, n) => Object.is(value, b[n]));

/** useLocalResults with React and the scheduler faked: each render runs the hook again. */
const harness = (now: () => number) => {
  const turns: (() => void)[] = [];
  const state: unknown[] = [];
  const memo: { deps: unknown[]; value: unknown }[] = [];
  const effects: { deps: unknown[]; cleanup?: (() => void) | void }[] = [];
  let slot = 0;
  let memoSlot = 0;
  let effectSlot = 0;
  const deps = {
    useState: (initial: unknown) => {
      const at = slot++;
      if (!(at in state)) state[at] = initial;
      return [state[at], (value: unknown) => (state[at] = value)];
    },
    useMemo: (make: () => unknown, inputs: unknown[]) => {
      const at = memoSlot++;
      if (!same(memo[at]?.deps, inputs)) memo[at] = { deps: inputs, value: make() };
      return memo[at]!.value;
    },
    useEffect: (run: () => (() => void) | void, inputs: unknown[]) => {
      const at = effectSlot++;
      if (same(effects[at]?.deps, inputs)) return;
      effects[at]?.cleanup?.();
      effects[at] = { deps: inputs, cleanup: run() };
    },
    whenFree: (run: () => void) => {
      turns.push(run);
      return () => {
        const at = turns.indexOf(run);
        if (at >= 0) turns.splice(at, 1);
      };
    },
    performance: { now },
  };
  const source = readFileSync(new URL("./useLocalResults.ts", import.meta.url), "utf8")
    .replace(/import[\s\S]*?from "[^"]+";/g, "")
    .replace(/export /g, "");
  // Called by another name: these renders are the fake React's, not a component's.
  const { useLocalResults: localResults } = new Function(
    ...Object.keys(deps),
    stripTypeScriptTypes(source) + "\nreturn { useLocalResults };",
  )(...Object.values(deps)) as typeof import("./useLocalResults");
  const render = (...args: Parameters<typeof localResults>) => {
    slot = 0;
    memoSlot = 0;
    effectSlot = 0;
    return localResults(...args);
  };
  return { render, turns };
};

const NO_DOWNLOADS: ReadonlySet<number> = new Set();

test("a first letter on 10,000 songs is ranked complete in the keystroke's own render", () => {
  const index = libraryIndex();
  // A clock that never moves: the render's budget never runs out.
  const { render, turns } = harness(() => 0);
  for (const query of ["s", "sa", "sam", "l", "b"]) {
    const results = render(index as never, query, NO_DOWNLOADS, 30);
    assert.deepEqual(results, index.search(query, { limit: 30 }), query);
  }
  assert.equal(turns.length, 0);
});

test("past the render's budget, the rest goes on in free turns and only the complete ranking shows", () => {
  const index = libraryIndex();
  let clock = 0;
  const { render, turns } = harness(() => (clock += 5));
  const downloads = new Set([3, 13]);
  assert.equal(render(index as never, "s", downloads, 30), null);
  assert.ok(turns.length > 0);
  while (turns.length > 0) {
    turns.shift()!();
    if (turns.length > 0) assert.equal(render(index as never, "s", downloads, 30), null);
  }
  const skip = (hit: Hit) => hit.kind === "song" && downloads.has(hit.song.id);
  assert.deepEqual(
    render(index as never, "s", downloads, 30),
    index.search("s", { limit: 30, skip }),
  );
});

// AGENTS.md: work in the keystroke's render is on the tap-to-pixel path. With the lookup most
// keystrokes finish in well under a millisecond (docs/performance/2248-indexed-search.md), so the
// render searches for 4 ms at most; a broad query that needs more shows a frame or two later,
// complete, instead of holding the keystroke's frame for up to 16 ms.
test("a keystroke's render searches for at most 4 ms", () => {
  const index = libraryIndex();
  let steps = 0;
  const all = index.searchSteps("s", { limit: 30 });
  while (!all.next().done) steps++;
  assert.ok(steps > 6, `"s" takes ${steps} steps`);
  // Each look at the clock is a millisecond later.
  let clock = 0;
  const { render, turns } = harness(() => (clock += 1));
  assert.equal(render(index as never, "s", NO_DOWNLOADS, 30), null);
  assert.ok(clock <= 6, `the render read the clock up to ${clock} ms`);
  assert.ok(turns.length > 0);
});
