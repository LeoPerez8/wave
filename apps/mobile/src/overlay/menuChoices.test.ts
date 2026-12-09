import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Only a collection's menu, which has a Shuffle entry, follows the shuffle kind (#1642).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __menuChoicesShuffles: 0 });

const shuffles = () =>
  (globalThis as unknown as { __menuChoicesShuffles: number }).__menuChoicesShuffles;

const [{ MenuChoices }] = await loadWithStubs<[typeof import("./MenuChoices.tsx")]>(
  [import.meta.resolve("./MenuChoices.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      `export const View = "view", ScrollView = "scroll-view", Text = "text";`,
    ),
    "@/nowPlaying/ShuffleMenu": stubModule(`
      export const useShuffleControl = () => {
        globalThis.__menuChoicesShuffles++;
        return { icon: "smart", label: "Smart Shuffle" };
      };
    `),
    "@/nowPlaying/SleepTimer": stubModule(`export const useSleepTimerEntryLabel = () => "Sleep";`),
    "./MenuRow": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const MenuRow = (props) => createElement("row", { label: props.label });
    `),
    "react-native-svg": stubModule(`export default "svg"; export const Path = "path";`),
    "@/playback/actionIcons": stubModule(`export const ACTION_ICONS = {};`),
    "@/components/IconButton": stubModule(`export const IconButton = () => null;`),
    "@/localisation/localisation": stubModule(
      `export const useLocalisation = () => ({ strings: { itemActions: { playLabels: {} } } });`,
    ),
  },
);

const draw = async (actions: readonly ("addToQueue" | "shuffle")[]) => {
  let host: ReturnType<typeof create> | undefined;
  await act(() => {
    host = create(
      createElement(MenuChoices, {
        cards: [],
        entries: actions.map((action) => ({ action, label: action, onPress: () => {} })),
      }),
    );
  });
  const labels = host!.root
    .findAll((node) => (node.type as unknown) === "row")
    .map((row) => row.props.label as string);
  await act(() => host!.unmount());
  return labels;
};

test("a menu without Shuffle doesn't follow the shuffle kind", async () => {
  const before = shuffles();
  assert.deepEqual(await draw(["addToQueue"]), ["addToQueue"]);
  assert.equal(shuffles(), before);
});

test("a collection's Shuffle is drawn as the chosen kind names it", async () => {
  const before = shuffles();
  assert.deepEqual(await draw(["addToQueue", "shuffle"]), ["addToQueue", "Smart Shuffle"]);
  assert.ok(shuffles() > before);
});

test("a long-press menu arms no slide to choose: lifting the finger leaves it open to tap (#2000)", async () => {
  for (const file of [
    "./MenuChoices.tsx",
    "../library/UnavailableEntry.tsx",
    "../playback/ActionsMenu.tsx",
  ]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /SlideToChoose|heldTouch/, file);
  }
});
