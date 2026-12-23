import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));

const [{ PlayShuffle }] = await loadWithStubs<[typeof import("./PlayShuffle.tsx")]>(
  [import.meta.resolve("./PlayShuffle.tsx")],
  {
    ...nativeStubs(),
    "@tabler/icons-react-native/IconPlayerPlay": stubModule(`export default "play-icon";`),
    "@/components/IconButton": stubModule(`
      import { createElement } from ${react};
      export const IconButton = (props) => createElement("action", props);
    `),
    "@/components/Text": stubModule(`export const Text = "text";`),
    "@/nowPlaying/ShuffleMenu": stubModule(
      `export const useShuffleControl = () => ({ icon: "shuffle-icon", label: "Aleatório" });`,
    ),
    "@/localisation/localisation": stubModule(`
      const strings = { library: { play: "Reproduzir" }, playbackText: { shuffle: "Aleatório" } };
      export const useLocalisation = () => ({ language: "pt-BR", strings });
    `),
    "@/theme/useThemeColor": stubModule(
      `export const useThemeColor = (name) => (Array.isArray(name) ? name : String(name));`,
    ),
    "@/components/titleMenu": stubModule(`export const TITLE_CONTROL = 48;`),
  },
);

/** Play's and Shuffle's label sizes on a [line] wide line; undefined where they follow the font. */
const sizes = async (line: number, fontScale: number) => {
  const phone = globalThis as { waveFontScale?: number };
  phone.waveFontScale = fontScale;
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(PlayShuffle, { pills: true, onPlay: () => {}, onShuffle: () => {} }),
    );
  });
  try {
    const row = renderer!.root.findAll(
      (node) => typeof node.type === "string" && node.props.onLayout !== undefined,
    )[0]!;
    await act(() =>
      (row.props.onLayout as (event: object) => void)({
        nativeEvent: { layout: { x: 0, y: 0, width: line, height: 48 } },
      }),
    );
    return renderer!.root
      .findAll((node) => (node.type as unknown) === "action")
      .map(
        (action) =>
          (
            Object.assign(
              {},
              ...[(action.props.captionProps as { style: unknown }).style].flat(9),
            ) as { fontSize?: number }
          ).fontSize,
      );
  } finally {
    await act(() => renderer!.unmount());
    delete phone.waveFontScale;
  }
};

test("Play and Shuffle share a size their line holds, never under font scale 1's", async () => {
  assert.deepEqual(await sizes(312, 1), [undefined, undefined]);
  const [play, shuffle] = await sizes(312, 2);
  assert.equal(play, shuffle);
  assert.ok(play! > 16 && play! < 32, String(play));
  assert.deepEqual(await sizes(600, 2), [undefined, undefined]);
});
