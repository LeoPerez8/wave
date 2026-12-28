import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueOf, failedDownloadRows } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const strings = catalogueOf("pt-BR");
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __failureStrings: strings });
const urls = [import.meta.resolve("./FailedDownloadsSection.tsx")];
const [{ FailedSectionHeader, FailedDownloadRow, FailedGroupHeader }] = await loadWithStubs<
  [typeof import("./FailedDownloadsSection.tsx")]
>(
  [urls[0]!],
  stubImports(urls, /^(react|@wave\/core)$/, {
    "react-native": { View: '"view"' },
    "@/components/TextButton": { TextButton: '"button"' },
    "@/components/Text": { Text: '"text"' },
    "@/settings/DownloadSongRow": { DownloadSongRow: '"song"' },
    "@/catalog/Hairline": { Hairline: '"line"' },
    "@/catalog/grid": { CELL: "8" },
    "@/settings/SettingsPage": { SECTION_GAP: "40" },
    "@/localisation/localisation": {
      useLocalisation: "() => ({strings:globalThis.__failureStrings})",
    },
  }),
  { compiled: true },
);

const song = {
  videoId: "a",
  title: "A",
  artists: ["Artist"],
  album: null,
  albumId: null,
  durationMs: null,
  artworkUrl: null,
  explicit: false,
};
const failure = {
  id: "a",
  song,
  line: "Offline",
  detail: null,
  retry: { kind: "song" as const, song },
  clear: ["a"],
};
const retired = { ...failure, id: "b", retry: null };

test("only the disclosure remains collapsed and retired downloads never offer retry", () => {
  for (const failed of [[failure], [failure, retired], [retired, { ...retired, id: "c" }]]) {
    let tree: ReactTestRenderer;
    const render = (expanded: boolean) =>
      failedDownloadRows(failed, { expanded, compact: true }, strings).map((row) => {
        const key = row.key;
        if (row.kind === "failedHeader")
          return createElement(FailedSectionHeader, {
            key,
            row,
            failed,
            onToggle: () => tree.update(createElement("view", {}, render(!expanded))),
          });
        if (row.kind === "failedGroup")
          return createElement(FailedGroupHeader, { key, row, first: true });
        return createElement(FailedDownloadRow, { key, failed: row.failed, covers: false });
      });
    act(() => {
      tree = create(createElement("view", {}, render(false)));
    });
    const buttons = () => tree.root.findAllByType("button" as never);
    const labels = () => buttons().map((b) => b.props.label);
    const single = failed.length === 1;
    assert.deepEqual(labels(), [single ? "Ver falha" : "Ver falhas"]);
    act(() => buttons()[0]!.props.onPress());
    assert.deepEqual(
      labels(),
      single
        ? ["Recolher", "Tentar de novo", "Remover"]
        : failed[0] === failure
          ? [
              "Recolher",
              "Tentar todas novamente",
              "Limpar tudo",
              "Tentar de novo",
              "Remover",
              "Tentar de novo",
              "Remover",
              "Remover",
            ]
          : ["Recolher", "Limpar tudo", "Remover", "Remover", "Remover"],
    );
    for (const button of buttons()) {
      assert.match(button.parent?.props.className, /flex-wrap/);
      assert.equal(button.props.style.maxWidth, "100%");
    }
    act(() => buttons()[0]!.props.onPress());
    assert.deepEqual(labels(), [single ? "Ver falha" : "Ver falhas"]);
    act(() => tree.unmount());
  }
});
