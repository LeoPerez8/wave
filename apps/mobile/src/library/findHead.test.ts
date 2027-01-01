import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The first letter typed at the top of a playlist: Reanimated went on drawing the removed cover as it
// faded, and it showed between the rows closing up over its place (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** What left the screen under the header, and whether it left with no fade, nor any of its own views. */
const left: { what: string; atOnce: boolean }[] = [];
Object.assign(globalThis, { __findHead: left });
const react = JSON.stringify(import.meta.resolve("react"));
const { "react-native-reanimated": reanimated, ...stubs } = nativeStubs();

const [{ FindHead, useFindInList }] = await loadWithStubs<[typeof import("./FindInPlaylist.tsx")]>(
  [import.meta.resolve("./FindInPlaylist.tsx")],
  {
    ...Object.fromEntries(Object.entries(stubs).filter(([name]) => name !== "@/motion/Crossfade")),
    // As Reanimated's: what it holds skips its fades when it was last drawn with `skipExiting`.
    "react-native-reanimated": stubModule(`
    export * from ${JSON.stringify(reanimated)};
    export { default } from ${JSON.stringify(reanimated)};
    import { Component } from ${react};
    export class LayoutAnimationConfig extends Component {
      componentWillUnmount() {
        const { skipEntering, skipExiting, children } = this.props;
        if (skipEntering === undefined)
          globalThis.__findHead.push({ what: children.key, atOnce: skipExiting === true });
      }
      render() { return this.props.children; }
    }
  `),
    "react-native": stubModule('export const View="view", useWindowDimensions=()=>({height:800});'),
    "@/catalog/grid": stubModule("export const CELL=8,grid={row:48};"),
    "@/components/Text": stubModule('export const Text="text";'),
    "@/motion/motionDuration": stubModule(
      "export const motionDuration=ms=>ms,useReducedMotion=()=>false;",
    ),
    "@/settings/keepFindVisible": stubModule("export const useKeepFindVisible=()=>true;"),
    "@/localisation/localisation": stubModule(
      'export const useLocalisation=()=>({language:"en"});',
    ),
    "@/search/SearchField": stubModule('export const SearchField="search";'),
    "@/lib/backgroundWork": stubModule("export const freeTurnEffect=null;"),
    "@/lib/stepped": stubModule(
      "export const runSteps=steps=>({pipe:()=>steps}),namedWork=()=>null;",
    ),
    "./listJump": stubModule("export const holdRows=(_,run)=>run(),landWithRows=()=>true;"),
    "./runtime": stubModule(
      "export const appRuntime={runPromise:async steps=>{ for(const _ of steps); }};",
    ),
  },
);

const songs = ["even", "odd"];
const describe = (title: string) => ({ title });
let type: (words: string) => Promise<void>;
let tree: ReactTestRenderer;
const heads = () => tree.root.findAll(({ type: is }) => String(is) === "cover").length;

const open = async () => {
  let find!: ReturnType<typeof useFindInList<string>>;
  function Page() {
    const now = useFindInList(songs, describe, {
      offset: () => 0,
      scrollTo: () => {},
      land: () => true,
    });
    useLayoutEffect(() => void (find = now));
    return createElement(FindHead, { find: now, of: "songs", header: createElement("cover") });
  }
  await act(async () => void (tree = create(createElement(Page))));
  type = (words) => act(async () => find.onChange(words));
};

beforeEach(() => void left.splice(0));

test("the head goes at once under the rows found, so it never shows between them", async () => {
  await open();
  assert.equal(heads(), 1);
  await type("odd");
  assert.equal(heads(), 0);
  assert.deepEqual(left, [{ what: "header", atOnce: true }]);
});

test("a query with no match, whose rows go, fades from the head to its words", async () => {
  await open();
  await type("zzz");
  assert.deepEqual(left, [{ what: "header", atOnce: false }]);
  await type("odd");
  assert.deepEqual(left[1], { what: "noMatch", atOnce: true });
  await type("");
  assert.equal(heads(), 1);
  assert.deepEqual(left[2], { what: "none", atOnce: false });
});
