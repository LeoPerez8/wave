import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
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
      "export const appRuntime={runPromise:async steps=>{for(const _ of steps){} }};",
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
    const find = useFindInList(
      songs,
      describe,
      () => 0,
      () => {},
    );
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
