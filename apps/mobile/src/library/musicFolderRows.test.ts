import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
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
  import.meta.resolve("../components/SettingsRow.tsx"),
];
const [{ default: Folders }] = await loadWithStubs<[typeof import("../app/music-folders.tsx")]>(
  [route],
  {
    ...stubImports(
      modules,
      /^react$|^@wave\/core$|musicFolderGroups$|DisclosureSection$|SettingsRow$|catalog\/grid$/,
      {
        "@/library/hooks": {
          useLoadedScanRoots:
            '() => [{path:"/storage/emulated/0/Music"},{path:"/storage/emulated/0/Downloads"}]',
          useLoadedExcludedFolders: "() => globalThis.excludedFolders",
          useScanStatus: '() => "scanning"',
        },
        "@/components/IconButton": { IconButton: '"action"' },
        "@/components/TextButton": { TextButton: '"button"' },
        "@/components/Text": { Text: '"text"' },
        "./Text": { Text: '"text"' },
        "@/catalog/Hairline": { Hairline: '"divider"' },
        "@/motion/Press": { Press: '"press"' },
        "@/settings/SettingsPage": { SettingsSectionHeading: '"heading"', SettingsNote: '"note"' },
        "@/pageGradient/PageGradient": { PageTopGradient: '"gradient"' },
        "@/components/ScreenHeader": { ScreenHeader: '"header"' },
        "@/components/ScanProgressBanner": { ScanProgressBanner: '"banner"' },
        "@/chrome/previewBarRoom": { usePreviewBarRoom: "() => 0" },
        "react-native-safe-area-context": { useSafeAreaInsets: "() => ({bottom:0})" },
      },
    ),
    ...nativeStubs(),
    ...iconStubs({
      IconFolder: "folder",
      IconFolderMinus: "excluded",
      IconChevronUp: "up",
      IconChevronDown: "down",
    }),
    "react-native-reanimated": stubModule('export default {ScrollView:"scroll"};'),
  },
);

test("only a collapsed parent counts exclusions and scanning locks every folder action", () => {
  Object.assign(globalThis, { excludedFolders: [] });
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
