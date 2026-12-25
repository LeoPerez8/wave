import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SELECTION_OPACITY, SWITCH_TRACK_OPACITY, withOpacity } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The one text field and the one switch (#2740): their colours come from here and nowhere else.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const COLOURS = {
  accent: "#59c0ad",
  secondary: "#a5b0b3",
  foreground: "#e0ecef",
  tertiary: "#606b6e",
};
const [{ TextField }, { ThemedSwitch }] = await loadWithStubs<
  [typeof import("./TextField.tsx"), typeof import("./ThemedSwitch.tsx")]
>([import.meta.resolve("./TextField.tsx"), import.meta.resolve("./ThemedSwitch.tsx")], {
  ...nativeStubs(),
  "react-native": stubModule(`
    export const TextInput = "input", Switch = "switch";
    export const useWindowDimensions = () => ({ fontScale: globalThis.waveFontScale ?? 1 });
  `),
  "@/theme/useThemeColor": stubModule(`
    const colours = ${JSON.stringify(COLOURS)};
    export const useThemeColor = names => names.map(name => colours[name]);
  `),
});

const drawn = (element: Parameters<typeof create>[0], type: string) => {
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(element);
  });
  const { props } = renderer!.root.find((node) => (node.type as unknown) === type);
  act(() => renderer!.unmount());
  return props;
};

test("a text field highlights its selection with a translucent accent, its caret solid", () => {
  const props = drawn(createElement(TextField, { value: "New Playlist" }), "input");
  assert.equal(props.value, "New Playlist");
  assert.equal(props.selectionColor, withOpacity(COLOURS.accent, SELECTION_OPACITY));
  assert.equal(props.cursorColor, COLOURS.accent);
  assert.equal(props.selectionHandleColor, COLOURS.accent);
  assert.equal(props.placeholderTextColor, COLOURS.secondary);
});

// Android resizes only the fields on screen; one under another page resizes when this prop changes
// (#2834). React Native ignores a limit below 1, and one below the scale would hold the text back.
test("a text field gets a new font limit, above the scale, at each text size", () => {
  const phone = globalThis as { waveFontScale?: number };
  const scales = [0.85, 1, 1.15, 1.3, 2];
  try {
    const limits = scales.map((scale) => {
      phone.waveFontScale = scale;
      return drawn(createElement(TextField, {}), "input").maxFontSizeMultiplier as number;
    });
    assert.equal(new Set(limits).size, scales.length);
    limits.forEach((limit, i) => assert.ok(limit >= 1 && limit > scales[i]!));
  } finally {
    delete phone.waveFontScale;
  }
});

test("a switch draws an opaque thumb over a translucent track, on and off", () => {
  const track = {
    true: withOpacity(COLOURS.accent, SWITCH_TRACK_OPACITY),
    false: withOpacity(COLOURS.tertiary, SWITCH_TRACK_OPACITY),
  };
  const on = drawn(createElement(ThemedSwitch, { value: true }), "switch");
  assert.deepEqual([on.thumbColor, on.trackColor], [COLOURS.foreground, track]);
  const off = drawn(createElement(ThemedSwitch, { value: false }), "switch");
  assert.deepEqual([off.thumbColor, off.trackColor], [COLOURS.secondary, track]);
});

test("no screen draws React Native's own switch or picks a field's selection colour", () => {
  const src = fileURLToPath(new URL("..", import.meta.url));
  const offenders = readdirSync(src, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".tsx") && !file.startsWith("canvas/"))
    .filter((file) => !/^components\/(TextField|ThemedSwitch)\.tsx$/.test(file))
    .filter((file) =>
      /<Switch\b|<TextInput\b|selectionColor=/.test(readFileSync(`${src}/${file}`, "utf8")),
    );
  assert.deepEqual(offenders, []);
});
