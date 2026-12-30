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

const [{ MenuChoices }, { OverlayContentWidth }] = await loadWithStubs<
  [typeof import("./MenuChoices.tsx"), typeof import("./overlay.ts")]
>([import.meta.resolve("./MenuChoices.tsx"), import.meta.resolve("./overlay.ts")], {
  ...nativeStubs(),
  "react-native-gesture-handler": stubModule(
    'export const ScrollView = "gesture-scroll", GestureDetector = "detector", usePanGesture = value => value;',
  ),
  "react-native": stubModule(
    `export const View = "view", ScrollView = "scroll-view", Text = "text";
       export const useWindowDimensions = () => ({ width: 360, height: 800, fontScale: globalThis.waveFontScale ?? 1 });`,
  ),
  "@/nowPlaying/ShuffleMenu": stubModule(`
      export const useShuffleControl = () => {
        globalThis.__menuChoicesShuffles++;
        return { icon: "smart", label: "Smart Shuffle" };
      };
    `),
  "./MenuRow": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const MenuRow = (props) =>
        createElement("row", { label: props.label, hint: props.accessibilityHint, onPress: props.onPress });
    `),
  "react-native-svg": stubModule(`export default "svg"; export const Path = "path";`),
  "@/playback/actionIcons": stubModule(`export const ACTION_ICONS = {};`),
  "@/components/IconButton": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const IconButton = (props) =>
        createElement("card", { label: props.label, caption: props.caption, captionProps: props.captionProps });
    `),
  "@tabler/icons-react-native/IconDots": stubModule(`export default "dots";`),
  "@/localisation/localisation": stubModule(`
      export const useLocalisation = () => ({
        language: "en",
        strings: {
          library: { more: "More" },
          itemActions: {
            moreHint: "Shows more actions",
            playLabels: { playNext: "Play Next" },
            labels: { favorite: "Favorite" },
          },
        },
      });
    `),
});

const flat = (style: unknown) =>
  Object.assign({}, ...[style].flat(Infinity).filter(Boolean)) as {
    flex?: number;
    opacity?: number;
  };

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

const choice = (action: "magicQueue" | "goToAlbum" | "dislike" | "delete") => ({
  action,
  label: action,
  onPress: () => {},
});

test("cards caption with their short label, and screen readers read the full one", async () => {
  let host: ReturnType<typeof create> | undefined;
  await act(() => {
    host = create(
      createElement(MenuChoices, {
        cards: [
          { action: "playNext", onPress: () => {} },
          { action: "addToPlaylist", label: "Add to Playlist", onPress: () => {} },
          { action: "favorite", onPress: () => {} },
        ],
        entries: [],
      }),
    );
  });
  const cards = host!.root
    .findAll((node) => (node.type as unknown) === "card")
    .map((card) => [card.props.label as string, card.props.caption as string]);
  await act(() => host!.unmount());
  assert.deepEqual(cards, [
    ["Play Next", "Next"],
    ["Add to Playlist", "Playlist"],
    ["Favorite", "Favorite"],
  ]);
});

test("cards share one caption size: the font's where it fits, less in a narrow sheet", async () => {
  const phone = globalThis as { waveFontScale?: number };
  const cards = (["playNext", "addToQueue", "addToPlaylist", "unfavorite"] as const).map(
    (action) => ({ action, onPress: () => {} }),
  );
  const sizes = async (width: number) => {
    let host: ReturnType<typeof create> | undefined;
    await act(() => {
      host = create(
        createElement(
          OverlayContentWidth,
          { value: width },
          createElement(MenuChoices, { cards, entries: [] }),
        ),
      );
    });
    const found = host!.root
      .findAll((node) => (node.type as unknown) === "card")
      .map(
        (card) =>
          (card.props.captionProps as { style?: { fontSize: number } }).style?.fontSize ?? null,
      );
    await act(() => host!.unmount());
    return found;
  };
  phone.waveFontScale = 1.3;
  try {
    assert.deepEqual(await sizes(600), [null, null, null, null]);
    // "Unfavorite" at 1.3 is about 83 dp wide; each of these cards has 76 for it.
    const [size, ...others] = await sizes(360);
    assert.ok(size! < 13 * 1.3 && size! >= 13 * 1.3 * 0.85, String(size));
    assert.deepEqual(others, [size, size, size]);
  } finally {
    delete phone.waveFontScale;
  }
});

test("a waiting card is drawn faded, and a finger on it chooses nothing, as a waiting row is", async () => {
  let host: ReturnType<typeof create> | undefined;
  await act(() => {
    host = create(
      createElement(MenuChoices, {
        cards: [
          { action: "playNext", onPress: () => {} },
          { action: "addToPlaylist", label: "Add to Playlist", onPress: () => {}, waiting: true },
        ],
        entries: [],
      }),
    );
  });
  // Each card sits in its own share of the row.
  const wrappers = host!.root
    .findAll((node) => (node.type as unknown) === "view" && flat(node.props.style).flex === 1)
    .map((wrapper) => [flat(wrapper.props.style).opacity, wrapper.props.pointerEvents as string]);
  await act(() => host!.unmount());
  assert.deepEqual(wrappers, [
    [undefined, "auto"],
    [0.4, "none"],
  ]);
});

test("On a floating card, More is the list's last row, and swaps itself for the rare entries in place", async () => {
  let host: ReturnType<typeof create> | undefined;
  await act(() => {
    host = create(
      createElement(MenuChoices, {
        cards: [],
        entries: [choice("magicQueue"), choice("goToAlbum")],
        more: [choice("dislike"), choice("delete")],
      }),
    );
  });
  const rows = () => host!.root.findAll((node) => (node.type as unknown) === "row");
  const labels = () => rows().map((row) => row.props.label as string);
  assert.deepEqual(labels(), ["magicQueue", "goToAlbum", "More"]);
  assert.equal(rows().at(-1)?.props.hint, "Shows more actions");
  const more = rows().at(-1);
  assert.ok(more);
  await act(() => (more.props.onPress as () => void)());
  assert.deepEqual(labels(), ["magicQueue", "goToAlbum", "dislike", "delete"]);
  await act(() => host!.unmount());
});

test("a menu with nothing behind More has no More row", async () => {
  assert.deepEqual(await draw(["addToQueue"]), ["addToQueue"]);
});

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

test("a waiting row lights up in place as its slot settles to another entry (#3310)", async () => {
  const download = (row: object) =>
    createElement(MenuChoices, {
      cards: [],
      entries: [
        choice("magicQueue"),
        { action: "downloadPlaylist", label: "Download", onPress() {}, slot: "download 0", ...row },
      ] as never,
    });
  let host!: ReturnType<typeof create>;
  await act(() => {
    host = create(download({ waiting: true }));
  });
  const rows = () => host.root.findAll((node) => (node.type as unknown) === "row");
  const waiting = rows()[1]!;
  const holder = () => flat(waiting.parent!.parent!.props.style).opacity;
  assert.equal(holder(), 0.4);
  await act(() => host.update(download({ action: "removeDownloads", label: "Remove" })));
  assert.equal(rows()[1], waiting, "the same row, so its label fades from one to the other");
  assert.equal(waiting.props.label, "Remove");
  assert.equal(holder(), 1);
  await act(() => host.unmount());
});
