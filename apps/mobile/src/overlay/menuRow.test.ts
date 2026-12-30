import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import {
  animationCounts,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  stubModule,
} from "../perf/renderHarness.ts";

// #1646: a long-press menu's row is light. It was a full `Press` (an animated pressable with its
// own shared values, styles and subscriptions); now it is a plain pressable.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ MenuRow }] = await loadWithStubs<[typeof import("./MenuRow.tsx")]>(
  [import.meta.resolve("./MenuRow.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({ IconCheck: "IconCheck" }),
    "@/catalog/ArtistImage": stubModule(`export const ArtistImage = "ArtistImage";`),
    "@/catalog/Mosaic": stubModule(`export const Mosaic = "Mosaic";`),
    "@/motion/entry": stubModule(`export const ENTRY = { riseMs: 180, fadeMs: 100 };`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
    "@/playback/actionIcons": stubModule(`
      export const ACTION_ICONS = new Proxy({}, { get: () => "ActionIcon" });
    `),
  },
);

test("a menu row arms press feedback on touch, and a tap or TalkBack runs it", async () => {
  resetAnimationCounts();
  let ran = 0;
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(
      createElement(MenuRow, {
        action: "playNext",
        label: "Play Next",
        accessibilityHint: "Closes the menu",
        onPress: () => void ran++,
      }),
    );
  });
  assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
  const press = renderer!.root.findByType("pressable" as never);
  assert.equal(press.props.accessibilityRole, "button");
  assert.equal(press.props.accessibilityLabel, "Play Next");
  assert.equal(press.props.accessibilityHint, "Closes the menu");
  // TalkBack's activation and a tap both reach `onPress`.
  await act(() => press.props.onPress());
  assert.equal(ran, 1);
  // The common Press primitive creates feedback only once the finger touches the row.
  await act(() => press.props.onPressIn({}));
  assert.deepEqual(animationCounts(), { sharedValues: 2, animatedStyles: 1 });
  const animated = (press.props.style as readonly unknown[]).at(-1) as { opacity: number };
  assert.equal(animated.opacity, 0.65);
  await act(() => press.props.onPressOut({}));
  assert.equal(animated.opacity, 1);
  await act(() => renderer!.unmount());
});

test("a card choice has a check and a caption that TalkBack reads even while hidden", async () => {
  let renderer: ReturnType<typeof create> | undefined;
  const props = {
    action: "shuffle" as const,
    label: "Smart Shuffle",
    line: "Your most played, spread among the rest",
    lineShown: false,
    selected: true,
    onPress() {},
  };
  try {
    await act(() => {
      renderer = create(createElement(MenuRow, props));
    });
    const row = () => renderer!.root.findByType("pressable" as never);
    assert.deepEqual(row().props.accessibilityState, { selected: true });
    assert.equal(row().props.accessibilityHint, props.line);
    assert.equal(renderer!.root.findAllByType("IconCheck" as never).length, 1);
    // Hidden, the caption stays laid out (to ease open later) but TalkBack skips it: the hint reads it.
    const caption = () =>
      renderer!.root
        .findAllByType("text" as never)
        .find((text) => text.props.children === props.line);
    const readOut = (node: ReturnType<typeof caption>) => {
      for (let at = node?.parent; at; at = at.parent) {
        if (at.props.importantForAccessibility === "no-hide-descendants") return false;
      }
      return true;
    };
    assert.equal(readOut(caption()), false);
    await act(() => {
      renderer!.update(createElement(MenuRow, { ...props, lineShown: true, lineRead: "label" }));
    });
    assert.equal(row().props.accessibilityLabel, `${props.label}, ${props.line}`);
    assert.equal(row().props.accessibilityHint, undefined);
    assert.ok(caption());
    assert.match(caption()!.props.className, /text-footnote/);
    assert.equal(caption()!.props.numberOfLines, undefined);
    assert.equal(readOut(caption()), false);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("Go to Album names its album under the label, with its cover in the icon's place (#2377)", async () => {
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(
      createElement(MenuRow, {
        action: "goToAlbum",
        label: "Go to Album",
        onPress: () => undefined,
        destination: { line: "ÉTER", thumb: { kind: "cover", image: "cover.jpg" } },
      }),
    );
  });
  const press = renderer!.root.findByType("pressable" as never);
  assert.equal(press.props.accessibilityLabel, "Go to Album, ÉTER");
  assert.equal(renderer!.root.findAllByType("Mosaic" as never).length, 1);
  assert.equal(renderer!.root.findAllByType("ActionIcon" as never).length, 0);
  await act(() => renderer!.unmount());
});

test("Go to Artist without a portrait in memory keeps its icon (#2377)", async () => {
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(
      createElement(MenuRow, {
        action: "goToArtist",
        label: "Go to Artist",
        onPress: () => undefined,
        destination: { line: "Scalene, Fresno", thumb: null },
      }),
    );
  });
  assert.equal(
    renderer!.root.findByType("pressable" as never).props.accessibilityLabel,
    "Go to Artist, Scalene, Fresno",
  );
  assert.equal(renderer!.root.findAllByType("ActionIcon" as never).length, 1);
  assert.equal(renderer!.root.findAllByType("ArtistImage" as never).length, 0);
  await act(() => renderer!.unmount());
});

test("a row's label and a line that comes later change in place (#3310)", async () => {
  resetAnimationCounts();
  let renderer!: ReturnType<typeof create>;
  const draw = (label: string, line?: string) =>
    createElement(MenuRow, { action: "shuffle", label, line, onPress() {} });
  const words = () =>
    renderer.root.findAllByType("text" as never).map((node) => node.props.children as string);
  await act(() => {
    renderer = create(draw("Shuffle Off"));
  });
  assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
  await act(() => renderer.update(draw("Shuffle On", "Up to date")));
  assert.deepEqual(words(), ["Shuffle Off", "Shuffle On", "Up to date"]);
  // Its room opens from nothing.
  const holder = renderer.root.find(
    (node) =>
      (node.type as unknown) === "view" && String(node.props.className).includes("overflow-hidden"),
  );
  assert.equal((holder.props.style as { height?: number }).height, 0);
  await act(() => renderer.unmount());
});
