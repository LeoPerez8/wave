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
  import.meta.resolve("../components/DisclosureSection.tsx"),
  import.meta.resolve("../components/DisclosureChevron.tsx"),
  import.meta.resolve("../components/SettingsRow.tsx"),
];
const [{ default: Folders }] = await loadWithStubs<[typeof import("../app/music-folders.tsx")]>(
  [route],
  {
    ...stubImports(
      modules,
      /^react$|^@wave\/core$|musicFolderGroups$|DisclosureSection$|DisclosureChevron$|SettingsRow$|catalog\/grid$/,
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
        "@/components/IconButton": { IconButton: '"action"' },
        "@/components/TextButton": { TextButton: '"button"' },
        "@/components/Text": { Text: '"text"' },
        "./Text": { Text: '"text"' },
        "@/catalog/Hairline": { Hairline: '"divider"' },
        "@/motion/Press": { Press: '"press"' },
        "@/motion/MotionRows": {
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
    "expo-router": stubModule(`
      export const usePathname = () => "/";
      export const useIsFocused = () => true;
      export const useFocusEffect = () => {};
    `),
    ...iconStubs({
      IconFolder: "folder",
      IconFolderMinus: "excluded",
      IconChevronUp: "up",
      IconChevronDown: "down",
    }),
    "react-native-reanimated": stubModule(`
      export * from ${JSON.stringify(countingReanimated)};
      export default { View: "AnimatedView", ScrollView: "scroll" };
    `),
  },
);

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
  const parent = tree.root.findByType("press" as never);
  const lines = () => tree.root.findAllByType("text" as never).map((n) => n.props.children);
  assert.ok(lines().includes("In Music/Live"));
  assert.ok(lines().includes("Excluded"));
  assert.ok(!lines().includes("1 excluded subfolder"));
  assert.ok(parent.props.style.minHeight >= 48);
  assert.equal(tree.root.findAllByType("action" as never).length, 3);
  assert.ok(tree.root.findAllByType("action" as never).every((n) => n.props.disabled));
  act(() => parent.props.onPress());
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
  const toggles = tree.root.findAllByType("press" as never);
  assert.match(toggles[0]!.props.accessibilityLabel, /1234-ABCD/);
  assert.match(toggles[1]!.props.accessibilityLabel, /5678-EFAB/);
  actions[3]!.props.onPress();
  assert.deepEqual(folderConfirmations, ["Remove SD card 5678-EFAB · Music/Rock?"]);
  act(() => tree.unmount());
});
