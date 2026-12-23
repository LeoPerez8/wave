import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = { counts: 0, focused: [] as (() => void)[] };
Object.assign(globalThis, { __settingsRoot: phone });

const MODULES = [import.meta.resolve("../app/settings/index.tsx")];
const [{ default: SettingsScreen }] = await loadWithStubs<
  [typeof import("../app/settings/index.tsx")]
>(
  MODULES as never,
  {
    ...stubImports(MODULES, /^(?:react|@wave\/core)$/, {
      "expo-router": {
        useFocusEffect: `(effect) => { globalThis.__settingsRoot.focused.push(effect); }`,
      },
      "react-native": { View: `"view"` },
      "@/catalog/grid": { CELL: "8", grid: "{ row: 64, margin: 16 }" },
      "@/chrome/previewBarRoom": { usePreviewBarRoom: "() => 0" },
      "@/components/StagedSections": { StagedSections: "() => null" },
      "@/components/ScreenHeader": { ScreenHeader: `"header"` },
      "@/pageGradient/PageGradient": { PageTopGradient: `"gradient"` },
      "@/lib/useListScroll": {
        useListScroll: "() => ({ scrollRef: { current: null }, scroll: { get: () => 0 } })",
      },
      "@/library/FindInPlaylist": {
        FindFrame: `"frame"`,
        FindHead: `"head"`,
        useFindInList: "() => ({ initialOffset: 0, minHeight: 0, found: null, shown: [] })",
      },
      "@/library/playlistHealth": {
        ensurePlaylistHealth: "() => { globalThis.__settingsRoot.counts++; }",
      },
      "@/settings/settingsSummaries": {
        useSettingsSummaries: "() => ({ summaries: {}, signedIn: false })",
      },
      "@/theme/useThemeColor": { useThemeColor: `() => "grey"` },
    }),
    "react-native-reanimated": stubModule(`export default { ScrollView: "scroll" };`),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
      export const useLocalisation = () => ({ strings: catalogueOf("en") });`),
  },
  { compiled: true },
);

test("Library Health's playlists are counted from when Settings shows, not while it's built ahead (#2701)", () => {
  act(() => {
    create(createElement(SettingsScreen));
  });
  // Startup builds this page before anyone opens it (`prebuiltDestinations`).
  assert.equal(phone.counts, 0);
  phone.focused.forEach((shown) => shown());
  assert.equal(phone.counts, 1);
});
