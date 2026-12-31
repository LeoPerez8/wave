import assert from "node:assert/strict";
import test from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ useFindInList, FindField }] = await loadWithStubs<[typeof import("./FindInPlaylist.tsx")]>(
  [import.meta.resolve("./FindInPlaylist.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule('export const View="view", useWindowDimensions=()=>({height:800});'),
    "@/catalog/grid": stubModule("export const CELL=8,grid={row:48};"),
    "@/components/Text": stubModule('export const Text="text";'),
    "@/settings/keepFindVisible": stubModule("export const useKeepFindVisible=()=>false;"),
    "@/localisation/localisation": stubModule(
      'export const useLocalisation=()=>({language:"en"});',
    ),
    "@/search/SearchField": stubModule('export const SearchField="search";'),
    "@/lib/backgroundWork": stubModule("export const freeTurnEffect=null;"),
    "@/lib/stepped": stubModule(
      "export const runSteps=steps=>({pipe:()=>steps}),namedWork=()=>null;",
    ),
    "./runtime": stubModule(
      `export const appRuntime={runPromise:async (steps,{signal})=>{
        const held=globalThis.findTurns;
        for(const _ of steps){ if(held) await new Promise(next=>held.push(next)); if(signal.aborted) throw new Error("aborted"); }
      }};`,
    ),
  },
);

test("Find builds no index behind a list and prepares it on first focus", async () => {
  let calls = 0;
  const songs = ["Pearl", "Moon"];
  const describe = (title: string) => {
    calls++;
    return { title, artist: "Band", album: "Record" };
  };
  function List() {
    const find = useFindInList(songs, describe, { offset: () => 0, scrollTo: () => {} });
    return createElement(FindField, { find, of: "playlist" });
  }
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(List));
  });
  try {
    assert.equal(calls, 0);
    const field = () => renderer!.root.findByType("search" as never);
    await act(() => field().props.onFocusChange(true));
    assert.equal(calls, 2);
    await act(() => field().props.onChange("Pearl"));
    assert.equal(calls, 2);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a long list's query waits for its index, built a song a turn, and keeps what it showed meanwhile", async () => {
  const turns: (() => void)[] = [];
  Object.assign(globalThis, {
    findTurns: turns,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  });
  /** Lets every turn asked for go on, until none is. */
  const settle = () =>
    act(async () => {
      while (turns.length > 0) {
        turns.shift()!();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
  let calls = 0;
  const describe = (title: string) => {
    calls++;
    return { title };
  };
  type Find = ReturnType<typeof useFindInList<string>>;
  let find!: Find;
  const keep = (shown: Find) => {
    find = shown;
  };
  function List({ songs, index }: { songs: readonly string[]; index: "notYet" | "inTurns" }) {
    const shown = useFindInList(
      songs,
      describe,
      { offset: () => 0, scrollTo: () => {} },
      true,
      false,
      false,
      index,
    );
    useLayoutEffect(() => keep(shown));
    return null;
  }
  const first = ["Pearl", "Moon", "Pearl Two", "Sun"];
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(List, { songs: first, index: "notYet" }));
  });
  try {
    // Typed before what finds the songs is read: nothing is described, the whole list stays.
    await act(() => find.onChange("pearl"));
    assert.equal(find.wanted, true);
    assert.equal(calls, 0);
    assert.equal(find.found, null);
    assert.deepEqual(find.shown, first);

    // Read: one song a turn, never the rest at once for the query's sake.
    await act(() => renderer!.update(createElement(List, { songs: first, index: "inTurns" })));
    assert.equal(calls, 1);
    assert.equal(find.found, null);
    await settle();
    assert.equal(calls, first.length);
    assert.deepEqual(find.shown, ["Pearl", "Pearl Two"]);

    // The list changed under the query: its last matches stay until the new index is in.
    const next = ["Pearl Zero", ...first];
    await act(() => renderer!.update(createElement(List, { songs: next, index: "inTurns" })));
    assert.deepEqual(find.shown, ["Pearl", "Pearl Two"]);
    await act(() => find.onChange("pearl t"));
    assert.deepEqual(find.shown, ["Pearl Two"]);
    await act(() => find.onChange("pearl"));
    await settle();
    assert.deepEqual(find.shown, ["Pearl Zero", "Pearl", "Pearl Two"]);
    assert.equal(calls, first.length + next.length);

    // Cleared: the whole list as it is now.
    await act(() => find.onChange(""));
    assert.equal(find.found, null);
    assert.deepEqual(find.shown, next);
  } finally {
    await act(() => renderer?.unmount());
    Object.assign(globalThis, {
      findTurns: undefined,
      requestAnimationFrame: undefined,
      cancelAnimationFrame: undefined,
    });
  }
});

test("a field in a tab clears where it is; over a list, the list goes back (#3358)", async () => {
  Object.assign(globalThis, {
    requestAnimationFrame: (run: () => void) => (run(), 0),
    cancelAnimationFrame: () => {},
  });
  const songs = ["Pearl", "Moon"];
  const describe = (title: string) => ({ title });
  let change!: (query: string) => void;
  let scrolls: number[] = [];
  const keep = (onChange: typeof change) => {
    change = onChange;
  };
  function List({ inTab }: { inTab: boolean }) {
    const { onChange } = useFindInList(
      songs,
      describe,
      { offset: () => 120, scrollTo: (y) => scrolls.push(y) },
      true,
      inTab,
    );
    useLayoutEffect(() => keep(onChange));
    return null;
  }
  try {
    for (const inTab of [true, false]) {
      scrolls = [];
      let renderer: ReactTestRenderer | undefined;
      await act(() => {
        renderer = create(createElement(List, { inTab }));
      });
      await act(() => change("pearl"));
      await act(() => change(""));
      assert.deepEqual(scrolls, inTab ? [] : [0, 120]);
      await act(() => renderer?.unmount());
    }
  } finally {
    Object.assign(globalThis, {
      requestAnimationFrame: undefined,
      cancelAnimationFrame: undefined,
    });
  }
});
