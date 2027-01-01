import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { HeadAction } from "./PlayShuffle.tsx";

// The Album page's cover opened at the screen's width (#2666): drawn by the page's real head and
// the overlay's real entries, with the covers' loading and the fingers driven by the test.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Handlers = Record<string, (event: Record<string, unknown>) => void>;
/** Whether TalkBack runs, what it was moved to, and the viewer's gestures. */
const phone: {
  width: number;
  fontScale: number;
  reader: boolean;
  focused: unknown[];
  lookups: number;
  broken: boolean;
  pan: Handlers;
  pinch: Handlers;
  tap?: { enabled: boolean; onActivate: () => void };
} = {
  width: 400,
  fontScale: 1,
  reader: false,
  focused: [],
  lookups: 0,
  broken: false,
  pan: {},
  pinch: {},
};
Object.assign(globalThis, { __coverViewer: phone });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const react = JSON.stringify(import.meta.resolve("react"));

const [album, overlay, host, coverViewer, artwork] = await loadWithStubs<
  [
    typeof import("./AlbumBackCover.tsx"),
    typeof import("../overlay/overlay.ts"),
    typeof import("../overlay/OverlayFill.tsx"),
    typeof import("./CoverViewer.tsx"),
    typeof import("./Artwork.tsx"),
  ]
>(
  [
    import.meta.resolve("./AlbumBackCover.tsx"),
    import.meta.resolve("../overlay/overlay.ts"),
    import.meta.resolve("../overlay/OverlayFill.tsx"),
    import.meta.resolve("./CoverViewer.tsx"),
    import.meta.resolve("./Artwork.tsx"),
  ],
  {
    ...nativeStubs(),
    ...iconStubs({ IconX: "x", IconMusic: "note" }),
    "expo-router": stubModule(`
      export const usePathname = () => "/";
      export const useIsFocused = () => true;
      export const useFocusEffect = () => {};
    `),
    "react-native": stubModule(`
      export const View = "view";
      export const Image = "software-image";
      export const PixelRatio = { getPixelSizeForLayoutSize: side => side * 3 };
      export const StyleSheet = { absoluteFill: {}, create: styles => styles };
      export const useWindowDimensions = () => ({
        width: globalThis.__coverViewer.width, height: 800, scale: 3, fontScale: globalThis.__coverViewer.fontScale,
      });
      export const AccessibilityInfo = {
        sendAccessibilityEvent: (view, event) => globalThis.__coverViewer.focused.push([view, event]),
      };
    `),
    // An animation ends at once, as under reduce motion.
    "react-native-reanimated": stubModule(`
      import { useState } from ${react};
      export const Easing = { out: value => value, exp: value => value };
      const entering = { duration: () => entering, delay: () => entering, reduceMotion: () => entering };
      export const FadeIn = entering, FadeOut = entering;
      export const LayoutAnimationConfig = ({ children }) => children;
      export const ReduceMotion = {};
      export const useReducedMotion = () => false;
      export const useSharedValue = initial => useState(() => {
        let value = initial;
        return { get: () => value, set: next => { value = next; } };
      })[0];
      export const useAnimatedStyle = read => read;
      export const withTiming = (value, _config, done) => { done?.(true); return value; };
      export default { View: "view" };
    `),
    "react-native-gesture-handler": stubModule(`
      export const GestureDetector = ({ children }) => children;
      export const usePanGesture = config => (globalThis.__coverViewer.pan = config);
      export const usePinchGesture = config => (globalThis.__coverViewer.pinch = config);
      export const useTapGesture = config => (globalThis.__coverViewer.tap = config);
      export const useSimultaneousGestures = () => null;
    `),
    "react-native-worklets": stubModule(
      "export const scheduleOnRN = (run, ...args) => run(...args); export const scheduleOnUI = (run, ...args) => run(...args);",
    ),
    "react-native-safe-area-context": stubModule(
      "export const useSafeAreaInsets = () => ({ top: 36, bottom: 16, left: 0, right: 0 });",
    ),
    "expo-status-bar": stubModule("export const StatusBar = 'status-bar';"),
    "@/lib/screenReader": stubModule(
      "export const useScreenReader = () => globalThis.__coverViewer.reader;",
    ),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
      export const currentLocalisation = () => localisation;
    `),
    "@/motion/FlightLayer": stubModule(`
    export const FlightEnd = ({ children }) => children;
    export const useFlightProgress = () => ({ get: () => 1 });
  `),
    "@/motion/flight": stubModule(`
    export const flights = { get: () => new Map(), subscribe: () => () => {} };
    export const settleFlight = () => {}, landFlight = () => {};
  `),
    "expo-image": stubModule(`export const Image = "image";`),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'white';"),
    "@/motion/Crossfade": stubModule("export const Crossfade = ({ children }) => children;"),
    "@/motion/ArtworkOpeningView": stubModule(
      "export const ArtworkOpeningView = ({ children }) => children;",
    ),
    "@/motion/useArrival": stubModule("export const useArrival = () => false;"),
    "@/share/imageCapture": stubModule(
      "export const useInCapture = () => false, useCapturedImage = () => undefined;",
    ),
    "./TimedCover": stubModule("export const TimedCover = 'timed';"),
    "./CoverArrival": stubModule(
      "export const CoverArrival = 'arrival', loadFade = () => undefined;",
    ),
    "./songArtwork": stubModule(`
      import { useState } from ${react};
      import { coverKeys } from ${core};
      const saved = JSON.stringify(["album", "transa", "caetano veloso"]);
      const phone = globalThis.__coverViewer;
      export const useShownCover = (uri, identity) => {
        const [, redraw] = useState(false);
        if (!identity) return { uri };
        phone.lookups++;
        if (phone.broken || !coverKeys(identity, uri).has(saved)) return { uri };
        return {
          uri: "file:///transa.jpg",
          failed: () => { phone.broken = true; redraw(true); },
        };
      };
    `),
    "@/motion/Press": stubModule("export const Press = 'press';"),
    "@/components/IconButton": stubModule("export const IconButton = 'icon-button';"),
    "@/components/Text": stubModule("export const Text = 'text';"),
    "@/components/CompactTitle": stubModule(
      "export const CompactTitleMark = ({ children }) => children;",
    ),
    "@/catalog/PlayShuffle": stubModule(
      `import { createElement } from ${react};
      export const PlayShuffle = () => null, LINE_ACTION_ROOM = 44;
      export const HeadActionButton = () => "download";
      export const LineWithActions = ({ children, actions }) =>
        createElement("line", null, children, actions);`,
    ),
    "@/catalog/Skeletons": stubModule(
      "export const HiddenSkeletonBox = () => null, HiddenSkeletonLine = HiddenSkeletonBox, PlayShuffleSkeleton = HiddenSkeletonBox;",
    ),
    "@/ytmusic/DownloadGroupControls": stubModule(
      "export const DownloadProgressLine = () => null;",
    ),
  },
);

const { AlbumBackCover } = album;
const { OverlayFill } = host;
const { openCoverViewer } = coverViewer;
const { Artwork } = artwork;

const COVER = "https://lh3.googleusercontent.com/transa=w544-h544";

/** The Album page's head, with the overlay's entries over it as the host draws them. */
function Page({
  cover,
  title = "Transa",
  artist,
  download = null,
  furniture = null,
}: {
  cover: string | undefined;
  title?: string;
  artist?: string;
  download?: HeadAction | null;
  furniture?: string | null;
}) {
  const entries = overlay.useOverlayEntries();
  return [
    createElement(AlbumBackCover, {
      key: "page",
      title,
      artworkUri: cover,
      artist: artist ? { name: artist, accessibilityLabel: artist, onPress: null } : null,
      furniture,
      download,
      progress: { progress: null, group: null },
      onPlay: null,
    }),
    ...entries.map((entry) =>
      createElement(OverlayFill, { key: entry.id, entry, frontmost: !entry.closing }),
    ),
  ];
}

let tree: ReactTestRenderer | undefined;
const mount = async (cover: string | null = COVER, title?: string): Promise<ReactTestInstance> => {
  await act(() => {
    tree = create(createElement(Page, { cover: cover ?? undefined, title }), {
      createNodeMock: (element) =>
        (element.props as { accessibilityRole?: string }).accessibilityRole,
    });
  });
  return tree!.root;
};
afterEach(async () => {
  await act(() => tree?.unmount());
  for (const entry of overlay.hostCards().entries) overlay.removeOverlay(entry.id);
  Object.assign(phone, {
    width: 400,
    fontScale: 1,
    reader: false,
    focused: [],
    lookups: 0,
    broken: false,
  });
});

const all = (root: ReactTestInstance, type: string) =>
  root.findAll((node) => (node.type as unknown) === (type === "artwork" ? Artwork : type));
const viewer = (root: ReactTestInstance) =>
  root.findAll((node) => (node.type as unknown) === "view" && node.props.testID === "overlay-fill");
/** Taps the page's cover; the button it came from is "page cover". */
const tapCover = (root: ReactTestInstance) =>
  act(() => all(root, "press")[0]!.props.onPress({ currentTarget: "page cover" }));

/** A one-finger drag [dy] dp down, let go at [velocityY]. */
const drag = (dy: number, velocityY = 0) =>
  act(() => {
    phone.pan.onUpdate!({ changeX: 0, changeY: dy });
    phone.pan.onDeactivate!({ velocityY, canceled: false });
    phone.pan.onFinalize!({});
  });

test("the page's cover is a button named for what it opens, with nothing mounted until the tap", async () => {
  const root = await mount();
  const [button] = all(root, "press");
  assert.equal(button?.props.accessibilityRole, "button");
  assert.equal(button.props.accessibilityLabel, "View cover of Transa");
  assert.equal(viewer(root).length, 0);
  assert.equal(all(root, "artwork").length, 1);
  await tapCover(root);
  assert.equal(viewer(root).length, 1);
  assert.equal(phone.tap?.enabled, false);
});

test("a tap closes the menu preview", async () => {
  const root = await mount();
  await act(() => {
    openCoverViewer({ title: "Transa", uri: COVER, pageSide: 44, from: null, tapToClose: true });
  });
  assert.equal(viewer(root).length, 1);
  assert.equal(phone.tap?.enabled, true);
  await act(() => phone.tap!.onActivate());
  assert.equal(viewer(root).length, 0);
});

test("a short title leaves room for the tracks with the small cover beside the credits", async () => {
  const root = await mount(COVER, "After Hours");
  const [row] = root.findAll(
    (node) => node.type === "view" && node.props.className === "flex-row items-center",
  );
  const [cover] = all(root, "artwork");
  assert.ok(row, "cover and album credits share one row");
  assert.equal(cover?.props.size, 103);
  assert.equal(row.props.style.gap, 15);
  assert.equal(root.findByProps({ accessibilityRole: "header" }).props.variant, "albumTitle");
  await tapCover(root);
  const [first] = viewer(root).flatMap((node) => all(node, "artwork"));
  assert.equal(
    first?.props.size,
    cover?.props.size,
    "the expanded cover starts from the displayed size",
  );
});

test("a two-line title stays beside the cover on a 360dp phone and adapts on resize", async () => {
  phone.width = 360;
  const title = "The Dark Side of the Moon";
  const root = await mount(COVER, title);
  assert.equal(all(root, "artwork")[0]?.props.size, 103);
  for (const width of [320, 360]) {
    phone.width = width;
    await act(() => tree!.update(createElement(Page, { cover: COVER, title })));
    assert.deepEqual(
      all(root, "artwork").map((cover) => cover.props.size),
      [width === 320 ? 145 : 103],
    );
    assert.equal(all(root, "text").filter((node) => node.props.children === title).length, 1);
  }
});

test("the download icon ends the title's line beside the cover, and the info line when the title needs the width", async () => {
  const furniture = "2026 · 8 songs · 31 min";
  const download: HeadAction = {
    icon: () => null,
    label: "Download",
    accessibilityLabel: "Download Album",
    onPress: () => {},
  };
  const root = await mount();
  const page = (title: string, action: HeadAction | null) =>
    act(() =>
      tree!.update(createElement(Page, { cover: COVER, title, furniture, download: action })),
    );
  /** The text of each line that ends in the download icon. */
  const downloadLines = () =>
    all(root, "line")
      .filter((line) => line.findAll((node) => node.props.action === download).length > 0)
      .map((line) => all(line, "text")[0]?.props.children as unknown);

  await page("eternamente", download);
  assert.deepEqual(downloadLines(), ["eternamente"]);
  const title = root.findByProps({ accessibilityRole: "header" });
  await page("eternamente", null);
  assert.deepEqual(downloadLines(), []);
  assert.equal(all(root, "line")[0]?.children.length, 2, "its room stays once it goes");
  assert.equal(root.findByProps({ accessibilityRole: "header" }), title);

  await page("An Album Title Long Enough to Wrap Beside the Cover", download);
  assert.deepEqual(downloadLines(), [furniture]);
  phone.width = 360;
  await page("The Dark Side of the Moon", download);
  assert.equal(all(root, "artwork")[0]?.props.size, 103);
  assert.deepEqual(downloadLines(), [furniture]);
});

test("a long title wraps in full under one centred cover that still opens at its displayed size", async () => {
  const title = "An Album Title Long Enough to Wrap Beside the Cover";
  const root = await mount(COVER, title);
  const titleNode = all(root, "text").find((node) => node.props.children === title);
  assert.ok(titleNode, "the full album title remains in the rendered head");
  assert.equal(titleNode.props.className, "text-center");
  assert.equal(titleNode.props.variant, "largeTitle");
  assert.deepEqual(
    all(root, "artwork").map((cover) => cover.props.size),
    [145],
  );
  assert.equal(
    titleNode.props.numberOfLines,
    undefined,
    "the title is not clipped to a fixed line count",
  );
  await tapCover(root);
  assert.equal(viewer(root).flatMap((node) => all(node, "artwork"))[0]?.props.size, 145);
});

for (const [reason, width, fontScale] of [
  ["large text", 400, 1.5],
  ["a narrow window", 320, 1],
] as const) {
  test(`${reason} gives even a short title the full width under the cover`, async () => {
    Object.assign(phone, { width, fontScale });
    const root = await mount(COVER, "21");
    assert.equal(all(root, "artwork")[0]?.props.size, 145);
    assert.equal(root.findByProps({ accessibilityRole: "header" }).props.className, "text-center");
  });
}

test("an album without a cover isn't tappable", async () => {
  const root = await mount(null);
  assert.equal(all(root, "press").length, 0);
  assert.equal(all(root, "artwork").length, 1);
});

test("a broken saved file returns to the placeholder and cannot open on this visit or the next", async () => {
  const root = await mount(null);
  const page = () => createElement(Page, { cover: undefined, artist: "Caetano Veloso" });
  await act(() => tree!.update(page()));
  const [picture] = all(root, "image");
  assert.ok(picture);
  assert.equal(picture.props.source.uri, "file:///transa.jpg");
  await act(() => picture.props.onError?.());
  assert.equal(all(root, "note").length, 1);
  assert.ok(all(root, "press").every((press) => press.props.disabled));
  await act(() => tree!.update(createElement(Page, { cover: COVER })));
  await act(() => tree!.update(page()));
  assert.equal(all(root, "note").length, 1);
  assert.ok(all(root, "press").every((press) => press.props.disabled));
});

test("a cover saved for the album and artist shows on the page and opens full size", async () => {
  const root = await mount(null);
  await act(() =>
    tree!.update(createElement(Page, { cover: undefined, artist: "Caetano Veloso" })),
  );
  const [image] = all(root, "image");
  assert.ok(image);
  assert.equal(image.props.source.uri, "file:///transa.jpg");
  assert.equal(all(root, "press")[0]?.props.disabled, true);
  await act(() => image.props.onLoad());
  assert.equal(all(root, "press")[0]?.props.disabled, false);
  await tapCover(root);
  const [, larger] = viewer(root).flatMap((node) => all(node, "artwork"));
  assert.equal(larger?.props.uri, "file:///transa.jpg");
});

test("a matching title alone cannot supply a different artist's cover", async () => {
  const root = await mount(null);
  assert.equal(phone.lookups, 0);
  await act(() => tree!.update(createElement(Page, { cover: undefined, artist: "Another" })));
  assert.equal(all(root, "artwork")[0]?.props.uri, undefined);
  assert.equal(all(root, "note").length, 1);
  assert.ok(all(root, "press").every((press) => press.props.disabled));
});

test("an explicit cover needs no album lookup even when another edition was saved", async () => {
  const root = await mount();
  await act(() => tree!.update(createElement(Page, { cover: COVER, artist: "Caetano Veloso" })));
  assert.equal(all(root, "artwork")[0]?.props.uri, COVER);
  assert.equal(phone.lookups, 0);
});

test("the page's cover shows first, and the larger one over it only once it has loaded", async () => {
  const root = await mount();
  const [onPage] = all(root, "artwork");
  await tapCover(root);
  const [first, larger] = viewer(root).flatMap((node) => all(node, "artwork"));
  // The same picture at the same size: the one the page has in memory.
  assert.equal(first?.props.uri, onPage?.props.uri);
  assert.equal(first?.props.size, onPage?.props.size);
  assert.equal(larger?.props.uri, COVER);
  assert.equal(larger.props.sharp, true);
  const opacity = () => Object.assign({}, ...[larger.parent!.props.style].flat()).opacity;
  assert.equal(opacity(), 0);
  await act(() => larger.props.onReady(undefined));
  assert.equal(opacity(), 0, "not loaded, or never: the first stays");
  await act(() => larger.props.onReady(COVER));
  assert.equal(opacity(), 1);
  await act(() => larger.props.onReady(undefined));
  assert.equal(opacity(), 1, "a file kept meanwhile never uncovers the first");
});

for (const how of ["Back", "×", "a drag down"] as const)
  test(`${how} closes the viewer and leaves the page`, async () => {
    const root = await mount();
    await tapCover(root);
    if (how === "Back") await act(() => assert.equal(overlay.dismissTopOverlay(), true));
    else if (how === "×") {
      const [close] = all(root, "icon-button");
      assert.equal(close?.props.label, "Close");
      await act(() => close.props.onPress());
    } else await drag(300);
    assert.equal(viewer(root).length, 0);
    assert.equal(overlay.dismissTopOverlay(), false, "the next Back is the page's");
    assert.equal(all(root, "artwork").length, 1);
  });

test("a short drag down settles back", async () => {
  const root = await mount();
  await tapCover(root);
  await drag(30);
  assert.equal(viewer(root).length, 1);
});

test("zoomed in, a drag down moves the cover instead of closing it", async () => {
  const root = await mount();
  await tapCover(root);
  await act(() => phone.pinch.onUpdate!({ scaleChange: 3, focalX: 200, focalY: 400 }));
  await drag(300, 3000);
  await drag(300, 3000);
  assert.equal(viewer(root).length, 1);
});

test("TalkBack moves onto the large cover, and back to the page's once it closes", async () => {
  phone.reader = true;
  const root = await mount();
  await tapCover(root);
  assert.deepEqual(phone.focused, [["image", "focus"]]);
  const [picture] = root.findAll((node) => node.props.accessibilityRole === "image");
  assert.equal(picture?.props.accessibilityLabel, "Cover of Transa");
  await act(() => void overlay.dismissTopOverlay());
  assert.deepEqual(phone.focused.at(-1), ["page cover", "focus"]);
  assert.equal(phone.focused.length, 2);
});
