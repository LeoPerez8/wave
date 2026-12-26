import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const MODULES = [import.meta.resolve("./NewReleases.tsx")];
const FAKES = {
  "react-native": {
    View: `"view"`,
    AppState: `{ addEventListener: () => ({ remove() {} }) }`,
  },
  "@/localisation/localisation": {
    useLocalisation: `await (async () => {
      const { catalogueOf } = await import(${JSON.stringify(import.meta.resolve("@wave/core"))});
      const localisation = { language: "en", strings: catalogueOf("en") };
      return () => localisation;
    })()`,
  },
  "@/catalog/Artwork": { Artwork: `"artwork"` },
  "@/catalog/CoverRow": { CoverRow: `"row"`, COVER_ROW_TILE: "104" },
  "@/catalog/cards/CardParts": {
    CardTile: `"tile"`,
    CardTitle: `"title"`,
    CardDetail: `"detail"`,
  },
  "@/catalog/grid": { CELL: "8" },
  "@/catalog/TitledSection": { TitledSection: `"section"` },
  "@/library/hooks": { useAlbumSongCounts: `() => new Map()` },
  "@/playback/mixedItems": { followReleaseItem: `() => null` },
  "@/selection/useHomeSelection": { useHomeTiles: `() => {}` },
  "./AlbumSongCard": { ytAlbumShape: `() => ({ kind: "other" })`, homeSongKey: `() => ""` },
  "./useHomeFollow": {
    useHomeFollow: `(() => {
      const follow = {
        releaseCards: [
          { key: "r1", artistKey: "ana", title: "New", type: "album", releaseDate: "2026-11-20" },
        ],
        follows: [{ key: "ana", name: "Ana" }],
        refresh() {},
      };
      return () => follow;
    })()`,
  },
  "./ytAlbumSongCounts": { useYtAlbumSongCounts: `() => ({})` },
};

const [{ NewReleases }] = await loadWithStubs<[typeof import("./NewReleases.tsx")]>(
  MODULES as never,
  stubImports(
    [...MODULES, import.meta.resolve("../lib/localDay.ts")],
    /^(?:react|effect\/.*|@wave\/core|\.\/useLocalDay)$/,
    FAKES,
  ),
  { compiled: true },
);

test("a release out today says Yesterday once midnight passes with Home open", (t) => {
  const midnight = new Date(2026, 10, 21).getTime();
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: midnight - 60_000 });
  let tree: ReactTestRenderer | undefined;
  const label = () => tree!.root.findByType("tile" as never).props.label as string;
  try {
    act(() => {
      tree = create(
        createElement(NewReleases, { title: "", selection: { selecting: false } } as never),
      );
    });
    assert.match(label(), /Today$/);
    act(() => t.mock.timers.tick(61_000));
    assert.match(label(), /Yesterday$/);
  } finally {
    act(() => tree?.unmount());
    t.mock.timers.reset();
  }
});
