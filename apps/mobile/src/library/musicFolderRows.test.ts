import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const route = import.meta.resolve("../app/music-folders.tsx");
const modules = [
  route,
  import.meta.resolve("../settings/FolderTree.tsx"),
  import.meta.resolve("../components/DisclosureSection.tsx"),
  import.meta.resolve("../components/DisclosureChevron.tsx"),
  import.meta.resolve("../components/SettingsRow.tsx"),
];
const [{ default: Folders }] = await loadWithStubs<[typeof import("../app/music-folders.tsx")]>(
  [route],
  {
    ...stubImports(
      modules,
      /^react$|^@wave\/core$|FolderTree$|musicFolderGroups$|DisclosureSection$|DisclosureChevron$|SettingsRow$|catalog\/grid$/,
      {
        "@/library/hooks": {
          useLoadedScanRoots: "() => globalThis.folderRoots",
          useLoadedExcludedFolders: "() => globalThis.excludedFolders",
          useScanStatus: "() => globalThis.folderScanStatus",
        },
        "@/overlay/alert": {
          confirmAction:
            "({title}) => { globalThis.folderConfirmations.push(title); return false; }",
        },
        "@/native/waveNative": {
          WaveNative:
            "{ get subfolders() { return globalThis.folderListings && (path => Promise.resolve(globalThis.folderListings[path] ?? null)); } }",
        },
        "@/library/promptForExcludedFolder": {
          promptForExcludedFolder: "path => { globalThis.folderChanges.push(['exclude', path]); }",
        },
        "@/library/runtime": {
          includeMusicFolder: "async path => { globalThis.folderChanges.push(['include', path]); }",
          removeMusicFolder: "async () => {}",
        },
        "@/motion/MotionPresence": {
          MotionPresence: "({ shown, children }) => shown ? children : null",
        },
        "@/components/IconButton": { IconButton: '"action"' },
        "@/components/TextButton": { TextButton: '"button"' },
        "@/components/Text": { Text: '"text"' },
        "./Text": { Text: '"text"' },
        "@/catalog/Hairline": { Hairline: '"divider"' },
        "@/motion/Press": { Press: '"press"' },
        "@/motion/MotionRow": {
          MotionRows: "({ children }) => children",
          MotionRow: "({ children }) => children",
        },
        "@/motion/MotionSwap": { MotionSwap: "({ children }) => children" },
        "@/motion/MotionSlot": { MotionSlot: "({ children }) => children" },
        "@/settings/SettingsPage": { SettingsSectionHeading: '"heading"', SettingsNote: '"note"' },
        "@/pageGradient/PageGradient": { PageTopGradient: '"gradient"' },
        "@/components/ScreenHeader": { ScreenHeader: '"header"' },
        "@/components/ScanProgressBanner": { ScanProgressBanner: '"banner"' },
        "@/chrome/previewBarRoom": { usePreviewBarRoom: "() => 0" },
        "react-native-safe-area-context": { useSafeAreaInsets: "() => ({bottom:0})" },
      },
    ),
    ...nativeStubs(),
    "react-native-svg": stubModule(
      `export default "svg"; export const Path = "path", Line = "line";`,
    ),
    "expo-router": stubModule(`
      export const usePathname = () => "/";
      export const useIsFocused = () => true;
      export const useFocusEffect = () => {};
    `),
    ...iconStubs({
      IconFolder: "folder",
      IconMinus: "minus",
      IconPlus: "plus",
      IconFolderMinus: "excluded",
      IconChevronUp: "up",
      IconChevronDown: "down",
    }),
    "react-native-reanimated": stubModule(`
      export * from ${JSON.stringify(countingReanimated)};
      export const useAnimatedProps = read => read();
      export default { View: "AnimatedView", ScrollView: "scroll" };
    `),
  },
);

/** The rows a tap opens. */
const opening = (tree: ReactTestRenderer) =>
  tree.root.findAllByType("press" as never).filter(({ props }) => props.disabled !== true);

test("only a collapsed parent counts exclusions and scanning locks every folder action", () => {
  Object.assign(globalThis, {
    folderRoots: [{ path: "/storage/emulated/0/Music" }, { path: "/storage/emulated/0/Downloads" }],
    excludedFolders: [],
    folderScanStatus: "scanning",
  });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Folders));
  });
  assert.equal(tree.root.findAllByType("press" as never).length, 0);
  Object.assign(globalThis, { excludedFolders: ["/storage/emulated/0/Music/Live/Rehearsals"] });
  act(() => tree.update(createElement(Folders)));
  const [parent, ...others] = opening(tree);
  assert.equal(others.length, 0);
  const lines = () => tree.root.findAllByType("text" as never).map((n) => n.props.children);
  assert.ok(lines().includes("In Music/Live"));
  assert.ok(lines().includes("Excluded"));
  assert.ok(!lines().includes("1 excluded subfolder"));
  assert.ok(parent!.props.style.minHeight >= 48);
  assert.equal(tree.root.findAllByType("action" as never).length, 3);
  assert.ok(tree.root.findAllByType("action" as never).every((n) => n.props.disabled));
  act(() => parent!.props.onPress());
  assert.ok(lines().includes("1 excluded subfolder"));
  assert.ok(!lines().includes("Excluded"));
  act(() => tree.unmount());
});

test("remove actions and confirmations name the parent only for repeated folder names", () => {
  const folderConfirmations: string[] = [];
  Object.assign(globalThis, {
    folderRoots: ["Music/Rock", "Archive/Rock", "Archive/Jazz"].map((name) => ({
      path: `/storage/emulated/0/${name}`,
    })),
    excludedFolders: ["/storage/emulated/0/Music/Rock/Demos"],
    folderScanStatus: "idle",
    folderConfirmations,
  });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Folders));
  });
  const actions = tree.root.findAllByType("action" as never);
  for (const action of actions) {
    if (action.props.label.startsWith("Remove ")) action.props.onPress();
  }
  assert.deepEqual(folderConfirmations, [
    "Remove Music/Rock?",
    "Remove Archive/Rock?",
    "Remove Jazz?",
  ]);
  assert.deepEqual(
    actions.map((action) => action.props.label),
    ["Remove Music/Rock", "Stop excluding Demos", "Remove Archive/Rock", "Remove Jazz"],
  );
  act(() => tree.unmount());
});

test("matching paths on two cards identify the card on rows, actions and confirmations", () => {
  const folderConfirmations: string[] = [];
  const cards = ["/storage/1234-ABCD", "/storage/5678-EFAB"];
  Object.assign(globalThis, {
    folderRoots: cards.map((card) => ({ path: `${card}/Music/Rock` })),
    excludedFolders: cards.flatMap((card) => [`${card}/Music/Rock/Demos`, `${card}/Old/Demos`]),
    folderScanStatus: "idle",
    folderConfirmations,
  });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Folders));
  });
  const actions = tree.root.findAllByType("action" as never);
  assert.deepEqual(
    actions.map((action) => action.props.label),
    [
      "Remove SD card 1234-ABCD · Music/Rock",
      "Stop excluding SD card 1234-ABCD · Music/Rock/Demos",
      "Stop excluding SD card 1234-ABCD · Old/Demos",
      "Remove SD card 5678-EFAB · Music/Rock",
      "Stop excluding SD card 5678-EFAB · Music/Rock/Demos",
      "Stop excluding SD card 5678-EFAB · Old/Demos",
    ],
  );
  const toggles = opening(tree);
  assert.match(toggles[0]!.props.accessibilityLabel, /1234-ABCD/);
  assert.match(toggles[1]!.props.accessibilityLabel, /5678-EFAB/);
  actions[3]!.props.onPress();
  assert.deepEqual(folderConfirmations, ["Remove SD card 5678-EFAB · Music/Rock?"]);
  act(() => tree.unmount());
});

const MUSIC = "/storage/emulated/0/Music";
/** Music folders with [listings] inside its folders, read. */
const openFolders = async (
  listings: Record<string, string[] | null>,
  excludedFolders: string[] = [],
) => {
  const folderChanges: string[][] = [];
  Object.assign(globalThis, {
    folderRoots: [{ path: MUSIC }],
    excludedFolders,
    folderScanStatus: "idle",
    folderListings: listings,
    folderChanges,
  });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(Folders));
  });
  const update = (state: object) =>
    act(async () => {
      Object.assign(globalThis, state);
      tree.update(createElement(Folders));
    });
  const labelled = (type: string, label: RegExp) =>
    tree.root
      .findAllByType(type as never)
      .find(({ props }) => label.test(props.accessibilityLabel ?? props.label))!.props;
  return {
    tree,
    update,
    folderChanges,
    texts: () => tree.root.findAllByType("text" as never).map((n) => n.props.children),
    row: (label: RegExp) => labelled("press", label),
    action: (label: RegExp) => labelled("action", label),
    more: () =>
      tree.root
        .findAllByType("button" as never)
        .find(({ props }) => props.label.startsWith("Show more"))?.props,
    close: () => {
      act(() => tree.unmount());
      Object.assign(globalThis, { folderListings: undefined });
    },
  };
};

test("a music folder's subfolders are left out and put back on their own rows", async () => {
  const page = await openFolders({ [MUSIC]: ["Rock", "Demos"] }, [`${MUSIC}/Demos`]);
  assert.equal(page.row(/^Demos, Excluded$/).disabled, true);
  assert.equal(page.row(/^Rock, Included$/).disabled, false);
  page.action(/^Exclude Music\/Rock$/).onPress();
  page.action(/^Stop excluding Demos$/).onPress();
  assert.deepEqual(page.folderChanges, [
    ["exclude", `${MUSIC}/Rock`],
    ["include", `${MUSIC}/Demos`],
  ]);
  await page.update({ excludedFolders: [`${MUSIC}/Rock`] });
  assert.ok(page.row(/^Rock, Excluded$/) && page.row(/^Demos, Included$/));
  await page.update({ folderScanStatus: "scanning" });
  assert.equal(page.action(/Demos$/).disabled, true);
  page.close();
});

test("a subfolder is read only once it opens, and says what is left out in it while closed", async () => {
  const page = await openFolders(
    { [MUSIC]: ["Rock"], [`${MUSIC}/Rock`]: ["Live", "Studio"], [`${MUSIC}/Rock/Live`]: [] },
    [`${MUSIC}/Rock/Live`],
  );
  assert.ok(!page.texts().includes("Studio"));
  const rock = page.row(/^Rock, 1 excluded subfolder, Included$/);
  await act(async () => rock.onPress());
  assert.ok(page.row(/^Live, Excluded$/) && page.row(/^Studio, Included$/));
  assert.equal(page.row(/^Rock, Included$/).accessibilityState.expanded, true);
  page.close();
});

test("a long list opens in parts, and an empty or unreadable folder says so", async () => {
  const names = Array.from({ length: 70 }, (_, n) => `Disc ${10 + n}`);
  const page = await openFolders({ [MUSIC]: names, [`${MUSIC}/Disc 10`]: [] });
  const shown = () => page.texts().filter((text) => String(text).startsWith("Disc")).length;
  assert.equal(shown(), 30);
  assert.equal(page.more()?.label, "Show more (40)");
  act(() => page.more()!.onPress());
  assert.equal(shown(), 60);
  act(() => page.more()!.onPress());
  assert.equal(shown(), 70);
  assert.equal(page.more(), undefined);
  await act(async () => page.row(/^Disc 10,/).onPress());
  assert.ok(page.texts().includes("No folders inside"));
  await act(async () => page.row(/^Disc 11,/).onPress());
  assert.ok(page.texts().includes("Wave couldn't read what's inside"));
  page.close();
});
