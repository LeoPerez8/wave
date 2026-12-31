import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useState, type ComponentProps } from "react";
import { act, create } from "react-test-renderer";

import {
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./DisclosureSection.tsx");
const chevron = import.meta.resolve("./DisclosureChevron.tsx");
const [{ DisclosureSection }] = await loadWithStubs<[typeof import("./DisclosureSection.tsx")]>(
  [url],
  {
    ...nativeStubs(),
    ...stubImports([url, chevron], /^react$|^\.\/DisclosureChevron$/, {
      "@/catalog/grid": { CELL: `8`, grid: `{row:56}` },
      "react-native": { View: `"view"` },
      "@/components/SettingsRow": { SettingsRow: `"settingsRow"` },
      "@/components/Text": { Text: `"text"` },
      "@/catalog/Hairline": { Hairline: `"hairline"` },
      "@/theme/useThemeColor": { useThemeColor: `() => "secondary"` },
      "@/motion/Press": {
        Press: `"button"`,
      },
      "@/motion/MotionSwap": { MotionSwap: `({ children }) => children` },
      "@/motion/motionDuration": {
        useReducedMotion: `() => false`,
        motionDuration: `(ms) => ms`,
        timingConfig: `(duration) => ({ duration })`,
      },
    }),
    "@/motion/MotionSlot": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const MotionSlot = ({children}) => createElement("view", null, children);
    `),
    "react-native-reanimated": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const Easing = { out: value => value, cubic: "cubic" };
      export const useAnimatedStyle = read => read();
      export const useSharedValue = initial => ({ get: () => initial, set: () => {} });
      export const withTiming = value => value;
      export default { View: props => createElement("animatedView", props, props.children) };
    `),
    ...iconStubs({ IconChevronDown: "IconChevronDown", IconChevronUp: "IconChevronUp" }),
  },
);

test("a disclosure starts closed and opens its details from the row", async () => {
  const mark = createElement("serviceMark");
  function Harness() {
    const [expanded, setExpanded] = useState(false);
    return createElement(DisclosureSection, {
      title: "Spotify",
      leading: mark,
      detail: "Import playlists",
      value: "Connected",
      children: createElement("details-content", null, "Account actions"),
      expanded,
      onToggle: () => setExpanded((open) => !open),
    } as ComponentProps<typeof DisclosureSection>);
  }

  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(createElement(Harness));
  });
  assert.equal(tree.root.findAllByType("details-content" as never).length, 0);
  assert.equal(tree.root.findByType("settingsRow" as never).props.leading, mark);
  const row = tree.root.findByType("button" as never);
  assert.equal(row.props.accessibilityState.expanded, false);
  await act(async () => row.props.onPress());
  assert.equal(tree.root.findAllByType("details-content" as never).length, 1);
  assert.equal(tree.root.findByType("button" as never).props.accessibilityState.expanded, true);
  await act(async () => tree.unmount());
});

test("account headers keep their spacing, wrap long states, and separate expanded settings", async () => {
  const mark = createElement("serviceMark");
  function Harness() {
    const [expanded, setExpanded] = useState(false);
    return createElement(DisclosureSection, {
      title: "YouTube Music",
      leading: mark,
      detail: "Busca, mixes e reprodução",
      value: "Desconectada",
      accountHeader: true,
      expanded,
      onToggle: () => setExpanded((open) => !open),
      children: createElement("account-settings"),
    } as ComponentProps<typeof DisclosureSection>);
  }
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(createElement(Harness));
  });

  const row = tree.root.findByType("button" as never);
  const header = tree.root.findByProps({ testID: "account-header" });
  assert.ok(header.props.style?.minHeight >= 54);
  assert.equal(header.props.style?.paddingVertical, 5);
  assert.equal(header.props.style?.gap, 12);
  assert.equal(tree.root.findAllByType("settingsRow" as never).length, 0);
  assert.equal(
    row.props.accessibilityLabel,
    "YouTube Music, Busca, mixes e reprodução, Desconectada",
  );
  assert.equal(row.props.accessibilityState.expanded, false);

  const texts = tree.root.findAllByType("text" as never);
  assert.deepEqual(
    texts.map((text) => text.props.children),
    ["YouTube Music", "Busca, mixes e reprodução", "Desconectada"],
  );
  assert.equal(texts[2]!.props.numberOfLines, undefined);
  assert.equal(texts[2]!.props.variant, "footnote");
  assert.equal(texts[2]!.props.style?.fontSize, undefined);
  assert.equal(texts[2]!.props.style?.flexShrink, 1);
  assert.equal(tree.root.findByProps({ testID: "account-status" }).props.style?.flexShrink, 1);
  assert.equal(tree.root.findAllByType("hairline" as never).length, 1);
  assert.equal(tree.root.findAllByType("account-settings" as never).length, 0);

  await act(async () => row.props.onPress());
  assert.equal(tree.root.findByType("button" as never).props.accessibilityState.expanded, true);
  assert.equal(tree.root.findAllByType("account-settings" as never).length, 1);
  assert.equal(tree.root.findAllByType("hairline" as never).length, 1);
  const sectionChildren = tree.root.findByType("view" as never).children;
  assert.equal(sectionChildren.length, 3, "expanded details occupy the disclosure slot");
  await act(async () => tree.unmount());
});

test("English account states use the same wrapped status slot", async () => {
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(
      createElement(DisclosureSection, {
        title: "Spotify",
        detail: "Playlist imports",
        value: "Not connected",
        accountHeader: true,
        expanded: false,
        onToggle: () => {},
        children: null,
      } as ComponentProps<typeof DisclosureSection>),
    );
  });
  const texts = tree.root.findAllByType("text" as never);
  assert.equal(texts[2]!.props.children, "Not connected");
  assert.equal(texts[2]!.props.style?.flexShrink, 1);
  await act(async () => tree.unmount());
});
