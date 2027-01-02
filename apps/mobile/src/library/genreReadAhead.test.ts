import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { SongSort } from "@wave/core";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

// A genre's songs are read from the tap that opens it, by the very query its page shows (#3448).

interface Read {
  readonly id: number;
  readonly sort: SongSort;
  readonly answer: (opening: unknown) => void;
  readonly fail: () => void;
}
const phone = {
  page: "0",
  events: [] as string[],
  reads: [] as Read[],
  drawn: [] as unknown[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __genre: phone });
const shared = "globalThis.__genre";

const MODULES = [
  "./routes.ts",
  "./hooks.ts",
  "./songSort.ts",
  "./genreOpening.ts",
  "./sharedQueries.ts",
  "./GenreSongList.tsx",
  "../app/library/genre/[id].tsx",
].map((path) => import.meta.resolve(path));
const REAL =
  /^(?:react|effect\/.*|@wave\/core|@\/lib\/(?:sight|persistedSetting)|@\/library\/(?:GenreSongList|routes|songSort)|\.\/(?:readAhead|genreOpening|sharedQueries|songSort))$/;
const native = nativeStubs();

const [{ openGenre }, , { setSongSort }, { genreOpeningQuery }, { keepLibraryQuery }, , page] =
  await loadWithStubs<
    [
      typeof import("./routes.ts"),
      typeof import("./hooks.ts"),
      typeof import("./songSort.ts"),
      typeof import("./genreOpening.ts"),
      typeof import("./sharedQueries.ts"),
      typeof import("./GenreSongList.tsx"),
      { readonly default: ComponentType },
    ]
  >(
    MODULES as never,
    {
      ...stubImports(MODULES, REAL, {
        "@/lib/timingRouter": { router: `{ push: () => ${shared}.events.push("push") }` },
        "@/motion/pageFlight": { opensUnseen: "() => false" },
        "@wave/client/externalStore": {
          makeExternalStore: "(value) => ({ get: () => value, subscribe: () => () => {} })",
        },
        "@/lib/backgroundWork": { inSlice: "(_, run) => run()", firstContentShown: "() => {}" },
        "@/lib/screenSight": {
          CoveredByNowPlaying: `(await import(${JSON.stringify(import.meta.resolve("react"))})).createContext(false)`,
          useScreenSight:
            "(() => { const sight = { visible: () => true, subscribe: () => () => {} }; return () => sight; })()",
        },
        "./libraryChanges": { onLibraryChange: "() => () => {}" },
        "./LibraryStore": { LibraryStore: "{ use: (ask) => ask }" },
        "./runtime": {
          appRuntime: `{ runPromise: (ask) => new Promise((answer, fail) => ask({
            openGenre: (id, sort) => {
              ${shared}.events.push("read");
              ${shared}.reads.push({ id, sort, answer, fail: () => fail(new Error("disk")) });
            },
          })) }`,
        },
        "expo-router": { useLocalSearchParams: `() => ({ id: ${shared}.page })` },
        "@/library/DetailFrame": {
          DetailFrame: `({ detail }) => (${shared}.drawn.push(detail?.opening), null)`,
        },
      }),
      "react-native": native["react-native"]!,
      "expo-sqlite/kv-store": native["expo-sqlite/kv-store"]!,
    },
    { compiled: true },
  );

let leave = () => {};
const mount = (id: number) => {
  phone.page = String(id);
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(page.default));
  });
  leave = () => act(() => tree.unmount());
};
/** Lets the reads asked for start, and what they answered arrive. */
const turn = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));

afterEach(() => {
  leave();
  leave = () => {};
  setSongSort("genre", { key: "title", descending: false });
  phone.events.length = phone.reads.length = phone.drawn.length = 0;
});

for (const [name, id, sort] of [
  ["the usual sort", 101, { key: "title", descending: false }],
  ["a chosen sort", 102, { key: "added", descending: true }],
] as const)
  test(`a tap and the page it opens read a genre once, in ${name}`, async () => {
    setSongSort("genre", sort);
    openGenre(id);
    await turn();
    assert.deepEqual(phone.events, ["push", "read"], "read before the page mounts");
    mount(id);
    const opening = { genre: { id, name: "Jazz" } };
    phone.reads[0]!.answer(opening);
    await turn();
    assert.equal(phone.drawn.at(-1), opening, "the page shows what the tap read");
    assert.deepEqual(
      phone.reads.map((read) => [read.id, read.sort]),
      [[id, sort]],
    );
  });

test("a genre kept ready isn't read again by its tap", async () => {
  const release = keepLibraryQuery(
    genreOpeningQuery(103, { key: "title", descending: false }) as never,
  );
  await turn();
  const opening = { genre: { id: 103, name: "Jazz" } };
  phone.reads[0]!.answer(opening);
  await turn();
  openGenre(103);
  await turn();
  mount(103);
  assert.equal(phone.drawn[0], opening, "there on the first frame");
  await turn();
  assert.equal(phone.reads.length, 1);
  release();
});

test("a tap's read that fails says nothing, and the page asks again", async (t) => {
  const unhandled = t.mock.fn();
  process.on("unhandledRejection", unhandled);
  t.after(() => process.off("unhandledRejection", unhandled));
  openGenre(104);
  await turn();
  phone.reads[0]!.fail();
  await turn();
  assert.equal(unhandled.mock.callCount(), 0);
  mount(104);
  await turn();
  assert.equal(phone.reads.length, 2);
  const opening = { genre: { id: 104, name: "Jazz" } };
  phone.reads[1]!.answer(opening);
  await turn();
  assert.equal(phone.drawn.at(-1), opening);
});

test("genres tapped and never opened are let go as others are opened", async () => {
  for (let id = 200; id < 220; id++) {
    openGenre(id);
    await turn();
    phone.reads.at(-1)!.answer({ genre: { id, name: "Jazz" } });
    await turn();
  }
  const before = phone.reads.length;
  // Twenty were read: 8 stay as opened last and 8 more as shown last, so the first is gone.
  openGenre(200);
  await turn();
  assert.equal(phone.reads.length, before + 1);
});
