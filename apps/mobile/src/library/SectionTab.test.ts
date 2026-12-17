import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import {
  act,
  create,
  type ReactTestRenderer,
  type ReactTestRendererJSON,
} from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A Library section looks the same from its tab and from Library: Back before the title is the
// only difference (#2384).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

const [{ SectionTabScreen }] = await loadWithStubs<[typeof import("./SectionTab.tsx")]>(
  [import.meta.resolve("./SectionTab.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
      export const Text = "text", View = "view", Pressable = "pressable";
      export const StyleSheet = { hairlineWidth: 1, absoluteFill: {}, create: (styles) => styles };
      export const useWindowDimensions = () => ({ width: 400, height: 800, fontScale: 1, scale: 3 });
    `),
    ...iconStubs(
      Object.fromEntries(
        ["ArrowLeft", "Category", "Disc", "Microphone2", "Music", "Playlist", "Star"].map(
          (name) => [`Icon${name}`, `Icon${name}`],
        ),
      ),
    ),
    "expo-router": stubModule(`
      export const Stack = "stack";
      export const useFocusEffect = () => {};
      export const useScrollToTop = () => {};
    `),
    "react-native-safe-area-context": stubModule(
      `export const useSafeAreaInsets = () => ({ top: 24, bottom: 0, left: 0, right: 0 });`,
    ),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
      export const useLocalisation = currentLocalisation;
    `),
    "@/chrome/tabScreens": stubModule(`export const useStackScreenOptions = () => ({});`),
    "@/chrome/chrome": stubModule(`export const useChromeInset = () => 0;`),
    "@/lib/timing": stubModule(`export const timingStackListeners = {};`),
    "@/lib/timingRouter": stubModule(`export const router = { back: () => {} };`),
    "@/pageGradient/PageGradient": stubModule(`
      export const pageScreenLayout = undefined;
      export const PageTopGradient = "pageTopGradient";
    `),
    "@/motion/HeldScrollLock": stubModule(`export const HeldScrollView = "scrollView";`),
    "@/motion/menuRequest": stubModule(`export const openArmedAnchoredMenu = () => {};`),
    "@/perf/perf": stubModule(`export const useRenderCount = () => {};`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = (names) => names;`),
    "./Text": stubModule(`
      import { createElement } from ${react};
      export const Text = (props) => createElement("text", props, props.children);
    `),
    "./WaveMark": stubModule(`export const WaveMark = "waveMark";`),
    "./IconButton": stubModule(`export const IconButton = "iconButton";`),
    "./TitleLongPress": stubModule(`
      import { createElement } from ${react};
      export const TitlePress = (props) => createElement("titlePress", null, props.children);
      export const TitleMenuButton = () => null;
    `),
    "./SectionList": stubModule(`
      import { createElement } from ${react};
      export const SectionList = ({ section }) => createElement("sectionList", { slug: section?.slug });
    `),
    "./sectionTitleLongPress": stubModule(`export const sectionTitleLongPress = () => undefined;`),
  },
);

type Node = ReactTestRendererJSON | string;

const screen = (slug: string, back: boolean): ReactTestRendererJSON => {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(SectionTabScreen, { slug, back }));
  });
  const json = renderer!.toJSON();
  assert.ok(json !== null && !Array.isArray(json));
  return json;
};

/** [node] with Back and the view that places it before the title taken out. */
const withoutBack = (node: Node): Node | null => {
  if (typeof node === "string") return node;
  const only = node.children?.length === 1 ? node.children[0] : undefined;
  if (node.type === "view" && typeof only === "object" && only.type === "iconButton") return null;
  const children = (node.children ?? [])
    .map(withoutBack)
    .filter((child): child is Node => child !== null);
  return { ...node, children: children.length === 0 ? null : children };
};

const backButtons = (node: Node): ReactTestRendererJSON[] =>
  typeof node === "string"
    ? []
    : node.type === "iconButton"
      ? [node]
      : (node.children ?? []).flatMap(backButtons);

for (const slug of ["playlists", "artists", "albums", "songs", "genres", "favorites"]) {
  test(`${slug} from Library is its tab with Back before the title, and nothing else`, () => {
    const tab = screen(slug, false);
    const pushed = screen(slug, true);
    assert.deepEqual(backButtons(tab), [], "the tab has no Back");
    const [back] = backButtons(pushed);
    assert.equal(back?.props.label, "Back");
    assert.equal(back?.props.size, 48);
    assert.deepEqual(withoutBack(pushed), withoutBack(tab));
  });
}

test("Back overhangs the title's line evenly, so the line keeps the tab's height", () => {
  const find = (node: Node, parent: ReactTestRendererJSON | null): ReactTestRendererJSON | null => {
    if (typeof node === "string") return null;
    if (node.type === "iconButton") return parent;
    for (const child of node.children ?? []) {
      const found = find(child, node);
      if (found !== null) return found;
    }
    return null;
  };
  const wrapper = find(screen("songs", true), null);
  // A 48dp target on a 32dp title line: 8dp over it and 8dp under it.
  assert.deepEqual(wrapper?.props.style, { marginLeft: -12, marginVertical: -8 });
});
