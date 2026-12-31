import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import type { GenreRow } from "@wave/client";
import { catalogueOf } from "@wave/core";
import type { ActionItems } from "../playback/actionTargets.ts";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// Library › Genres (#2856): the families and every genre, unfolding and switching from what is in
// memory, and what a family's Play and menu act on.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const genre = (id: number, name: string, trackCount: number, more: Partial<GenreRow> = {}) => ({
  id,
  name,
  sort: name.toLowerCase(),
  trackCount,
  ...more,
});
const phone = {
  strings: catalogueOf("en"),
  fontScale: 1,
  query: "",
  genres: [
    genre(1, "Bossa Nova", 12),
    genre(2, "Metalcore", 61),
    genre(3, "Nu Metal", 84, { shared: [{ genreId: 2, trackCount: 5 }] }),
  ] as readonly GenreRow[],
  kept: new Map<string, string>(),
  createElement,
  splits: [] as string[],
  opened: [] as number[],
  played: [] as { target: ActionItems; shuffle: boolean }[],
  menus: [] as { readonly id: number; readonly genres?: readonly GenreRow[] }[],
};
Object.assign(globalThis, { waveGenres: phone });
const PHONE = "globalThis.waveGenres";

const url = import.meta.resolve("./GenresList.tsx");
const react = JSON.stringify(import.meta.resolve("react"));

const [{ GenresList }] = await loadWithStubs<[typeof import("./GenresList.tsx")]>([url], {
  ...nativeStubs(),
  ...stubImports([url], /^react$|^@wave\/|^\.\/genreView$/, {
    "react-native": {
      View: '"view"',
      useWindowDimensions: `() => ({ fontScale: ${PHONE}.fontScale })`,
    },
    "@/localisation/localisation": {
      useLocalisation: `(() => {
        const localisation = { strings: globalThis.waveGenres.strings };
        return () => localisation;
      })()`,
    },
    "@/catalog/grid": { grid: "{ margin: 24 }" },
    "@/catalog/GenreBarRow": { GenreBarRow: '"genre"' },
    "./FamilySplit": {
      FamilyPlace: "({ children }) => children",
      SplitFade: "({ children }) => children",
      SplitGenreRow: `({ flight, index, ...row }) => ${PHONE}.createElement("genre", { ...row, inFamily: true })`,
      useFamilySplit: `(() => {
        const say = (what) => (family) => ${PHONE}.splits.push(what + " " + family.key);
        const split = { flightOf: ({ key }) => key, open: say("open"), close: say("close"), drop() {} };
        return () => split;
      })()`,
    },
    "@/catalog/genreBars": {
      FAMILY_PLAY: "{ paddingLeft: 24, height: 54, after: 12 }",
      genreRowHeight: "(fontScale, line) => 32 + 20 * fontScale + (line ? 18 * fontScale : 0)",
      familyGenreRowHeight: "(fontScale) => 35 + 20 * fontScale",
    },
    "@/catalog/PlayShuffle": { PlayShuffle: '"play"' },
    "@/components/TextButton": { TextButton: '"button"' },
    "@/lib/useListScroll": { useListScroll: "() => ({ legendProps: {} })" },
    "@/playback/ActionsMenu": { openGenreActions: `(item) => ${PHONE}.menus.push(item)` },
    "@/playback/playTarget": {
      playTarget: `(target, shuffle) => ${PHONE}.played.push({ target, shuffle })`,
    },
    "@/selection/useListSelection": {
      useListSelection: "() => (globalThis.waveGenreSelection ??= { selecting: false })",
    },
    "@/selection/selectableRow": {
      selectableRow: "(item, selection, onPress, onLongPress) => ({ onPress, onLongPress })",
    },
    "./BrowseLists": {
      ListHead: '"head"',
      ListTop: "({ head }) => head",
      ListOrNothing: "({ children }) => children",
      browseOrder: "({ key }) => key",
    },
    "@/catalog/ListSpine": { ListSpine: "() => null" },
    "@/motion/PartingRows": {
      PartingRows: "({ children }) => children",
      PartingRow: "({ children }) => children",
    },
    "@/motion/rowArrivals": {
      useRowArrivals: `(() => {
        const arrivals = { arrivalOf: () => undefined, moveRow: undefined };
        return () => arrivals;
      })()`,
    },
    "./browseSort": {
      useBrowseSort: '(() => { const s = { key: "name", descending: false }; return () => s; })()',
    },
    "./sharedQueries": { useLibraryQueryState: '() => "ready"' },
    "./LibraryReadFeedback": { ReadList: "({ children }) => children", useWaited: "() => false" },
    "./hooks": { useGenres: `() => ${PHONE}.genres` },
    "./routes": { openGenre: `(id) => ${PHONE}.opened.push(id)` },
    "./FindInPlaylist": {
      FindFrame: "({ children }) => children",
      useFindInLegendList: `(list, items, describe) => {
        const query = ${PHONE}.query;
        return query === ""
          ? { shown: items, found: null }
          : { shown: items.filter((item) => describe(item).title.includes(query)), found: [] };
      }`,
    },
    "./useSpine": { useSpineEntries: "() => ({ show: false, rowInset: 0 })" },
  }),
  "@/lib/persistedSetting": stubModule(`
    import { useSyncExternalStore } from ${react};
    export const persistedSetting = ({ key, read, write }) => {
      const listeners = new Set();
      const get = () => read(${PHONE}.kept.get(key) ?? null);
      return {
        get,
        set: (value) => {
          ${PHONE}.kept.set(key, write(value));
          for (const listener of listeners) listener();
        },
        useValue: () => useSyncExternalStore((listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        }, get),
      };
    };
  `),
  // Like Legend List, a drawn row renders again only when its item or extraData changes.
  "@legendapp/list/reanimated": stubModule(`
    import { createElement, memo } from ${react};
    const Cell = memo(
      ({ item, renderItem }) => renderItem({ item, index: 0 }),
      (before, after) => before.item === after.item && before.extraData === after.extraData,
    );
    export const AnimatedLegendList = (props) => {
      const { data, renderItem, extraData, keyExtractor, getFixedItemSize } = props;
      return createElement("list", { heights: data.map(getFixedItemSize) },
        props.ListHeaderComponent,
        data.map((item) => createElement(Cell, { key: keyExtractor(item), item, renderItem, extraData })));
    };
  `),
});

let tree: ReactTestRenderer;
const all = (type: string): ReactTestInstance[] => tree.root.findAllByType(type as never);
const row = (name: string) => all("genre").find(({ props }) => props.name === name)!;
/** The rows' names as listed, a genre under its family stepped in. */
const rows = () =>
  all("genre").map(({ props }) => `${props.inFamily === true ? "- " : ""}${props.name}`);
const head = () =>
  all("head")[0]!.props as {
    line: string;
    sortControl: { props: { children: { props: { label: string; onPress: () => void } }[] } };
  };
const button = () => head().sortControl.props.children[0]!.props;
const page = () => createElement(GenresList, { empty: "" });
const shown = async (check: () => Promise<void>) => {
  await act(() => {
    tree = create(page());
  });
  try {
    await check();
  } finally {
    await act(() => tree.unmount());
  }
};
const press = (name: string) => act(() => row(name).props.onPress());

beforeEach(() => {
  Object.assign(phone, { fontScale: 1, query: "", opened: [], splits: [], played: [], menus: [] });
  phone.kept.clear();
});

test("Genres opens on its families, and one unfolds in place into its genres", () =>
  shown(async () => {
    assert.equal(head().line, "2 families");
    assert.deepEqual(rows(), ["Jazz", "Metal"]);
    assert.equal(row("Metal").props.trackCount, 140);
    assert.equal(row("Metal").props.line, "Nu Metal, Metalcore");
    await press("Metal");
    assert.deepEqual(rows(), ["Jazz", "Metal", "- Nu Metal", "- Metalcore"]);
    assert.equal(row("Metal").props.open, true);
    assert.equal(row("Metal").props.line, null, "its genres are listed below");
    assert.deepEqual(phone.splits, ["open metal"], "its bar splits with the tap");
    await press("Nu Metal");
    assert.deepEqual(phone.opened, [3]);
    await press("Metal");
    assert.deepEqual(rows(), ["Jazz", "Metal"]);
    assert.deepEqual(phone.splits, ["open metal", "close metal"]);
  }));

test("a family of one genre opens that genre, with nothing to unfold", () =>
  shown(async () => {
    assert.equal(row("Jazz").props.open, null);
    await press("Jazz");
    assert.deepEqual(phone.opened, [1]);
    assert.deepEqual(rows(), ["Jazz", "Metal"]);
    assert.equal(row("Jazz").props.opens, 1, "its name becomes that genre's title");
    assert.equal(row("Metal").props.opens, undefined);
  }));

test("a family's Play, Shuffle and menu act on the same genres", () =>
  shown(async () => {
    await press("Metal");
    const { onPlay, onShuffle } = all("play")[0]!.props;
    onPlay();
    onShuffle();
    row("Metal").props.onLongPress({});
    assert.deepEqual(
      phone.played.map(({ shuffle }) => shuffle),
      [false, true],
    );
    const items = [
      ...phone.played.flatMap(({ target }) => target.items as readonly unknown[]),
      ...phone.menus,
    ];
    assert.equal(items.length, 3);
    for (const item of items as typeof phone.menus)
      assert.deepEqual(
        item.genres!.map(({ id }) => id),
        [3, 2],
      );
  }));

test("the button switches to every genre, which a restart keeps, and back to the families left open", async () => {
  await shown(async () => {
    await press("Metal");
    assert.equal(button().label, "See genres");
    await act(() => button().onPress());
    assert.equal(head().line, "3 genres");
    assert.deepEqual(rows(), ["Bossa Nova", "Metalcore", "Nu Metal"]);
    assert.equal(row("Bossa Nova").props.line, "Jazz");
    assert.equal(button().label, "See families");
    await act(() => button().onPress());
    assert.deepEqual(rows(), ["Jazz", "Metal", "- Nu Metal", "- Metalcore"]);
    await act(() => button().onPress());
  });
  await shown(async () => assert.equal(head().line, "3 genres"));
});

test("Find reaches every family and genre in both views", () =>
  shown(async () => {
    for (const view of ["families", "genres"]) {
      phone.query = "Metal";
      await act(() => tree.update(page()));
      assert.deepEqual(rows(), ["Metal", "Metalcore", "Nu Metal"], view);
      phone.query = "";
      await act(() => tree.update(page()));
      await act(() => button().onPress());
    }
  }));

test("a new text size gives the rows already drawn their new height (#2755)", () =>
  shown(async () => {
    await press("Metal");
    const heights = () => [
      all("list")[0]!.props.heights,
      all("genre").map(({ props }) => props.height),
    ];
    assert.deepEqual(heights(), [
      [70, 52, 54, 55, 67],
      [70, 52, 55, 55],
    ]);
    phone.fontScale = 2;
    await act(() => tree.update(page()));
    assert.deepEqual(heights(), [
      [108, 72, 54, 75, 87],
      [108, 72, 75, 75],
    ]);
  }));
