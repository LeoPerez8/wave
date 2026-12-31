/** Search in Settings on its screen (#2664): the field narrows the page, and a result opens. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { catalogueOf } from "@wave/core";

import { loadWithStubs, stillFlights, stubImports, stubModule } from "../perf/renderHarness.ts";

const pushed: string[] = [];
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  settingsSearchTest: { pushed, strings: catalogueOf("pt-BR"), pinned: true, needs: () => true },
});
const localisation = {
  "@/localisation/localisation": {
    useLocalisation:
      '() => ({ language: "pt-BR", strings: globalThis.settingsSearchTest.strings })',
  },
};
const urls = [
  import.meta.resolve("../app/settings/index.tsx"),
  import.meta.resolve("../library/FindInPlaylist.tsx"),
] as const;
const [{ default: SettingsScreen }] = await loadWithStubs<
  [typeof import("../app/settings/index.tsx"), typeof import("../library/FindInPlaylist.tsx")]
>(urls, {
  ...stubImports(urls, /^(react$|@wave\/|@\/library\/FindInPlaylist$)/, {
    ...localisation,
    "react-native": {
      View: '"view"',
      Keyboard: "{ dismiss() {} }",
      useWindowDimensions: "() => ({ height: 800 })",
    },
    "@/catalog/grid": { CELL: "8", grid: "{ row: 48, margin: 24 }" },
    "@/catalog/CatalogLine": { CatalogLine: '"line"' },
    "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
    "@/catalog/Hairline": { Hairline: '"hairline"' },
    "@/components/ScreenHeader": { ScreenHeader: '"header"' },
    "@/components/StagedSections": { StagedSections: '"sections"' },
    "@/components/Text": { Text: '"text"' },
    "@/chrome/previewBarRoom": { usePreviewBarRoom: "() => 0" },
    "@/lib/timingRouter": {
      router: "{ push: (route) => globalThis.settingsSearchTest.pushed.push(route) }",
    },
    "@/lib/useListScroll": {
      useListScroll:
        "(() => { const ref = { current: { scrollTo() {} } }, scroll = { get: () => 0 }; return () => ({ scrollRef: ref, scroll }); })()",
    },
    "@/motion/MotionRow": {
      MotionRows: "({ children }) => children",
      MotionRow: "({ children }) => children",
    },
    "@/pageGradient/PageGradient": { PageTopGradient: '"gradient"' },
    // The index is built with the first query: nothing prepares it here.
    "./runtime": { appRuntime: "{ runPromise: async () => {} }" },
    "@/search/SearchField": { SearchField: '"search"' },
    "@/settings/SettingsPage": { SettingsPageRow: '"row"' },
    "@/settings/keepFindVisible": {
      useKeepFindVisible: "() => globalThis.settingsSearchTest.pinned",
    },
    "@/settings/settingsSummaries": {
      useSettingsSummaries: "() => ({ summaries: {}, signedIn: {} })",
    },
    "@/settings/settingNeeds": { useSettingNeeds: "() => globalThis.settingsSearchTest.needs" },
    "@/theme/useThemeColor": { useThemeColor: '() => "grey"' },
  }),
  ...stillFlights,
  "react-native-reanimated": stubModule('export default { ScrollView: "scroll" };'),
});

const open = async (pinned: boolean) => {
  Object.assign((globalThis as never as Record<string, object>)["settingsSearchTest"]!, { pinned });
  let screen!: ReactTestRenderer;
  await act(() => {
    screen = create(createElement(SettingsScreen));
  });
  const all = (type: string) => screen.root.findAllByType(type as never);
  return {
    field: () => all("search")[0]!,
    rows: () => all("row").map(({ props }) => [props["title"], props["summary"]]),
    lines: () => all("text").map(({ props }) => props["children"] as string),
    row: (at: number) => all("row")[at]!,
    scroll: () => all("scroll")[0]!,
    type: (text: string) => act(() => all("search")[0]!.props["onChange"](text)),
  };
};

test("a query leaves the settings it finds, each with its page, and a tap opens that page", async () => {
  const screen = await open(true);
  const pages = screen.rows().length;
  assert.ok(pages > 10);
  assert.equal(screen.field().props["placeholder"], "Buscar nos Ajustes");
  await screen.type("cross");
  assert.deepEqual(screen.rows(), [["Crossfade", "Reprodução"]]);
  await screen.type("smart crossfade");
  assert.deepEqual(screen.rows(), [["Crossfade", "Reprodução"]]);
  screen.row(0).props["onPress"]();
  assert.deepEqual(pushed.splice(0), ["/settings/playback"]);
  await screen.type("zeppelin");
  assert.deepEqual(screen.rows(), []);
  assert.deepEqual(screen.lines(), ["Nenhum ajuste encontrado"]);
  await screen.type("");
  assert.equal(screen.rows().length, pages);
});

test("unless it's kept visible, the field waits above the page until it's pulled down", async () => {
  const waiting = (await open(false)).scroll().props;
  assert.deepEqual(waiting["contentOffset"], { x: 0, y: 56 });
  // Tall enough to hide the field however few rows are found.
  assert.equal(waiting["contentContainerStyle"].minHeight, 856);
  assert.deepEqual((await open(true)).scroll().props["contentOffset"], { x: 0, y: 0 });
});

test("a setting its page hides now isn't found", async () => {
  const state = (globalThis as never as Record<string, object>)["settingsSearchTest"]!;
  Object.assign(state, { needs: (need: string) => need !== "ytMusic" });
  const screen = await open(true);
  await screen.type("recomendacoes");
  assert.deepEqual(screen.rows(), []);
  Object.assign(state, { needs: () => true });
  const back = await open(true);
  await back.type("recomendacoes");
  assert.deepEqual(back.rows(), [["Ajustar recomendações", "Reprodução"]]);
});
