import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "./renderHarness.ts";

// #2696: what one row mounts, with the app's real icons down to their shapes, so a shape or a
// view added to every row shows here. A budget goes down when a row gets lighter; raising one
// makes every list slower to open.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const natives = Object.fromEntries(
  Object.entries(nativeStubs()).filter(([name]) => !name.startsWith("@tabler/")),
);
const host = (...names: string[]) =>
  stubModule(names.map((name) => `export const ${name} = "${name}";`).join("\n"));

const [{ SongRow }, { PlaylistCardRow, PlaylistCard }, { default: IconGripVertical }] =
  await loadWithStubs<
    [
      typeof import("../songs/SongRow.tsx"),
      typeof import("../catalog/cards/PlaylistCard.tsx"),
      typeof import("@tabler/icons-react-native/IconGripVertical"),
    ]
  >(
    [
      import.meta.resolve("../songs/SongRow.tsx"),
      import.meta.resolve("../catalog/cards/PlaylistCard.tsx"),
      import.meta.resolve("@tabler/icons-react-native/IconGripVertical"),
    ],
    {
      ...natives,
      "react-native": stubModule(`
        export const Text = "text", View = "view", Pressable = "pressable", Image = "image";
        export const StyleSheet = { hairlineWidth: 1, absoluteFill: {}, create: styles => styles };
        export const PixelRatio = { getPixelSizeForLayoutSize: size => size * 3 };
        export const Platform = { OS: "android" };
        export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };
        export const useWindowDimensions = () => ({ width: 400, height: 800, fontScale: 1 });
        export const useColorScheme = () => "dark";
      `),
      "expo-image": host("Image"),
      "react-native-svg": stubModule(`
        export const Svg = "Svg", Path = "Path", Circle = "Circle";
        export default Svg;
      `),
      "react-native-gesture-handler": stubModule(`
        export const usePanGesture = config => config;
        export const GestureDetector = ({ children }) => children;
      `),
      "react-native-worklets": stubModule(
        "export const scheduleOnRN = (fn, ...args) => fn(...args);",
      ),
      "@/localisation/localisation": stubModule(`
        import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
        export const useLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
      `),
      "@/theme/useThemeColor": stubModule(
        `export const useThemeColor = names => (Array.isArray(names) ? names.map(() => "#ffffff") : "#ffffff");`,
      ),
      "@/perf/perf": stubModule("export const useRenderCount = () => {};"),
      // Their own cost is counted as one element each.
      "@/catalog/WavyUnderline": stubModule(`
        export const usePlayingTitleStyle = () => ({});
        export const WavyUnderline = () => null;
      `),
      "@/motion/Press": host("Press"),
      "@/components/Text": host("Text", "PlainText"),
      "@/catalog/Artwork": host("Artwork"),
      "../Mosaic": host("Mosaic"),
      "../CoverRing": host("CoverRing"),
    },
  );

const mount = async (element: ReactElement) => {
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(element);
  });
  return renderer;
};
const count = (renderer: ReactTestRenderer, type?: string) =>
  renderer.root.findAll((node) => type === undefined || (node.type as unknown) === type).length;

const grip = createElement(IconGripVertical, { size: 20, color: "#ffffff", strokeWidth: 1.5 });
const songRow = createElement(SongRow, {
  rowKey: "1",
  title: "Song",
  secondLine: "Artist",
  leading: "artwork",
  trailing: true,
  trailingText: "3:20",
  trailingWidth: "length",
  starred: true,
  downloadedMark: "secondLine",
  progress: null,
  onPress: () => {},
  onSwipe: () => {},
  swipeRight: "addToQueue",
  swipeLeft: "toggleStar",
  accessory: grip,
} as unknown as Parameters<typeof SongRow>[0]);

test("a playlist row excludes its grip from swipes and ignores a swipe ending in selection", async () => {
  const actions: unknown[][] = [];
  const song = (selecting: boolean, handleWidth: number) =>
    createElement(SongRow, {
      ...songRow.props,
      accessory: handleWidth ? grip : undefined,
      handleWidth,
      selecting,
      onSwipe: (...args) => {
        actions.push(args);
      },
    });
  const row = await mount(song(false, 48));
  const pan = () => row.root.find((node) => node.props.gesture !== undefined).props.gesture;
  const swipe = { translationX: 180, velocityX: 0, canceled: false };
  try {
    const started = pan();
    assert.equal(started.hitSlop.right, -48);
    assert.equal(started.enabled.get(), true);
    await act(() => row.update(song(true, 0)));
    assert.equal(pan().enabled, false);
    await act(() => started.onDeactivate(swipe));
    assert.deepEqual(actions, []);
    await act(() => row.update(song(false, 0)));
    assert.ok(pan().hitSlop.right === 0);
    assert.equal(pan().enabled.get(), true);
    await act(() => pan().onDeactivate(swipe));
    assert.deepEqual(actions, [["1", "right", "addToQueue"]]);
  } finally {
    await act(() => row.unmount());
  }
});

test("a playlist's song row mounts exactly its budget", async () => {
  const row = await mount(songRow);
  try {
    assert.deepEqual(
      { shapes: count(row, "Path"), elements: count(row) },
      { shapes: 3, elements: 29 },
    );
  } finally {
    await act(() => row.unmount());
  }
});

test("a playlist's row and its grip mount exactly their budget", async () => {
  const row = await mount(
    createElement(
      "view",
      null,
      createElement(PlaylistCardRow, {
        name: "Playlist",
        detail: "12 songs",
        paths: [],
        sleeves: false,
        onPress: () => {},
      }),
      grip,
    ),
  );
  try {
    assert.deepEqual(
      { shapes: count(row, "Path"), elements: count(row) },
      { shapes: 1, elements: 17 },
    );
  } finally {
    await act(() => row.unmount());
  }
});

test("only a playable mix shortcut adds the play glyph to a playlist mosaic", async () => {
  const shortcut = (playBadge: boolean) =>
    createElement(PlaylistCard, {
      name: "Mix",
      detail: "5 songs",
      paths: ["file://cover"],
      size: 48,
      shortcut: true,
      playBadge,
      onPress: () => {},
    });
  const row = await mount(shortcut(false));
  try {
    assert.equal(count(row, "Svg"), 0);
    await act(() => row.update(shortcut(true)));
    assert.equal(count(row, "Svg"), 1);
    assert.equal(count(row, "Mosaic"), 1);
  } finally {
    await act(() => row.unmount());
  }
});
