import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A page that opens never builds the finder in a render (#3358): over a large Library that held the
// thread as the page came in.

const library = {
  songs: null as readonly object[] | null,
  /** Finders built whole, as a lookup does when none is there yet. */
  whole: 0,
  /** The work between frames, finished by the test. */
  sliced: [] as (() => void)[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __finder: library });

const [finder] = await loadWithStubs<[typeof import("./libraryFinder.ts")]>(
  [import.meta.resolve("./libraryFinder.ts")],
  {
    "@wave/core": stubModule(`
      const over = (songs) => ({ title }) => songs.find((song) => song.title === title) ?? null;
      export const libraryFinder = (songs) => (globalThis.__finder.whole++, over(songs));
      export const libraryFinderSteps = function* (songs) { return over(songs); };
      export const playlistInLibrarySteps = function* () {};
    `),
    "@/lib/backgroundWork": stubModule("export const freeTurnEffect = null;"),
    "@/lib/stepped": stubModule(`
      export const namedWork = () => (work) => work;
      export const runSteps = (steps) => ({ pipe: (name) => name(steps) });
    `),
    "@/library/runtime": stubModule(`
      export const appRuntime = {
        runPromise: (steps) => new Promise((done) =>
          globalThis.__finder.sliced.push(() => { for (const _ of steps); done(); })),
      };
    `),
    "@/library/hooks": stubModule("export const libraryListQueries = { songs: { read: null } };"),
    "@/library/LibraryScan": stubModule("export const libraryVersion = { get: () => 1 };"),
    "@/library/sharedQueries": stubModule(
      "export const useLibraryQuery = (query) => query === null ? null : globalThis.__finder.songs;",
    ),
  },
);

const ASKED = { title: "Tide", artists: [], durationMs: 1 };
const finishSlices = () =>
  act(async () => {
    for (const run of library.sliced.splice(0)) run();
  });

test("a page that opens gets the finder once it's built between frames, and follows it from then on", async () => {
  library.songs = [{ title: "Tide", id: 1 }];
  let shown: string | null = null;
  function Page({ active }: { active: boolean; version: number }) {
    const find = finder.useBuiltLibraryFinder(active);
    shown = find === null ? null : String(find(ASKED)?.id ?? "none");
    return null;
  }
  let tree!: ReactTestRenderer;
  const draw = (active: boolean, version = 0) =>
    act(async () => {
      const page = createElement(Page, { active, version });
      if (version === 0 && tree === undefined) tree = create(page);
      else tree.update(page);
    });
  await draw(false);
  assert.equal(library.sliced.length, 0, "nothing is built before the page is at rest");
  await draw(true);
  assert.equal(shown, null);
  assert.equal(library.sliced.length, 1);
  await finishSlices();
  assert.equal(shown, "1");
  // A download changed the Library: the page doesn't lose its songs while another is built.
  library.songs = [{ title: "Tide", id: 2 }];
  library.whole = 0;
  await draw(true, 1);
  assert.equal(shown, "2");
  assert.equal(library.whole, 1);
  await act(async () => tree.unmount());
});

test("rows read a finder that isn't built as none, once, and draw again when it is", async () => {
  library.whole = 0;
  finder.libraryFinderOver([{ title: "Tide", id: 3 }] as never);
  let draws = 0;
  function Rows() {
    const { read } = finder.useBuiltLibraryFinders();
    draws++;
    return createElement("row", null, String(read()?.(ASKED)?.id ?? "none"));
  }
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement("list", null, createElement(Rows), createElement(Rows)));
  });
  assert.equal(library.sliced.length, 1, "both rows wait for one build");
  await finishSlices();
  assert.deepEqual(
    tree.root.findAll((node) => (node.type as unknown) === "row").map((row) => row.children[0]),
    ["3", "3"],
  );
  assert.equal(draws, 4);
  assert.equal(library.whole, 0);
  await act(async () => tree.unmount());
});
