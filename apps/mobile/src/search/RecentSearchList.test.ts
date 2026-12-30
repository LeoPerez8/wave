import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

const state = {
  rows: ["one", "two", "three"],
  opened: null as object | null,
  menus: [] as unknown[],
  reduced: false,
  visible: true,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __recent: state });
const [{ RecentSearchList }] = await loadWithStubs<[typeof import("./RecentSearchList.tsx")]>(
  [import.meta.resolve("./RecentSearchList.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({ IconX: "x", IconSearch: "search" }),
    "react-native": stubModule('export const View="view", StyleSheet={absoluteFill:{}};'),
    "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const FadeIn = { duration: () => ({ reduceMotion: () => ({}) }) };
      export const FadeOut = { duration: () => ({ reduceMotion: () => ({}) }) };
      export const ReduceMotion = { Never: "never" };
      export const useReducedMotion=()=>globalThis.__recent.reduced, LayoutAnimationConfig=({children})=>children;
    `),
    "@/motion/HeldScrollLock": stubModule('export const HeldScrollView="scroll";'),
    "@/motion/motionDuration": stubModule(`
      export const useReducedMotion = () => globalThis.__recent.reduced;
      export const motionDuration = value => value;
      export const layoutDuration = value => value;
      export const timingConfig = duration => ({ duration });
    `),
    "@/catalog/ArtistImage": stubModule('export const ArtistImage="artist";'),
    "@/catalog/Artwork": stubModule('export const Artwork="art";'),
    "@/catalog/cards/CardParts": stubModule('export const CardRow="card";'),
    "@/catalog/CatalogLine": stubModule('export const CatalogLine="line";'),
    "@/lib/screenSight": stubModule(
      "export const useScreenSight=()=>({visible:()=>globalThis.__recent.visible,subscribe:()=>()=>{}});",
    ),
    "@/chrome/chrome": stubModule("export const useChromeInset=()=>0;"),
    "@/components/EmptyState": stubModule('export const EmptyState="empty";'),
    "@/components/IconButton": stubModule('export const IconButton="remove";'),
    "@/components/TextButton": stubModule('export const TextButton="clear";'),
    "@/theme/useThemeColor": stubModule('export const useThemeColor=()=>"ink";'),
    "./openRecent": stubModule("export const openRecentResult=()=>{};"),
    "./recentMenu": stubModule(
      "export const openRecentMenu=entry=>void globalThis.__recent.menus.push(entry);",
    ),
    "./recentSearches": stubModule(`
      const state=globalThis.__recent;
      export const useRecentSearches=()=>[...(state.opened ? [state.opened] : []), ...state.rows.map(query=>({kind:"text",query}))],
      removeRecentSearch=entry=>state.rows=state.rows.filter(query=>query!==entry.query),
      clearRecentSearches=()=>state.rows=[];
    `),
  },
);
test("removing one recent keeps its neighbour, clearing and undo replace only the history", () => {
  let tree!: ReactTestRenderer;
  const draw = () =>
    act(() => {
      const element = createElement(RecentSearchList, { onPick: () => {} });
      if (tree) tree.update(element);
      else tree = create(element);
    });
  const cards = () => tree.root.findAllByType("card" as never);
  const moving = () =>
    tree.root.findAll((node) => node.type === ("view" as never) && !!node.props.layout);
  try {
    draw();
    const last = cards()[2];
    assert.equal(moving().length, 3);
    tree.root.findAllByType("remove" as never)[1]!.props.onPress();
    draw();
    assert.equal(cards()[1], last);
    tree.root.findByType("clear" as never).props.onPress();
    draw();
    assert.equal(cards().length, 0);
    assert.ok(tree.root.findByType("empty" as never).parent!.props.entering);
    state.rows = ["one", "three"];
    state.reduced = true;
    draw();
    assert.equal(cards().length, 2);
    assert.equal(moving().length, 0);
    state.reduced = false;
    state.visible = false;
    draw();
    assert.equal(moving().length, 0);
  } finally {
    act(() => tree.unmount());
  }
});

test("a long press opens an opened result's menu; a text searched has none", () => {
  const opened = {
    kind: "opened",
    id: 1,
    at: 1,
    result: { kind: "artist", name: "Night Ferry", browseId: null },
  };
  Object.assign(state, { rows: ["one"], opened, visible: true, reduced: false });
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(createElement(RecentSearchList, { onPick: () => {} }))));
  try {
    const [artist, text] = tree.root.findAllByType("card" as never);
    artist!.props.onLongPress();
    assert.deepEqual(state.menus, [opened]);
    assert.equal(text!.props.onLongPress, undefined);
  } finally {
    act(() => tree.unmount());
    state.opened = null;
  }
});
