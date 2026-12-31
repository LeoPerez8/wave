import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { act, create } from "react-test-renderer";

import { PLAYLIST_SONG_SORTS, songSortsFor, type MenuSort } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Every Sort menu: a row per criterion with its directions as pills, Custom its own row (#2373).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Pan {
  readonly onUpdate: (event: object) => void;
  readonly onDeactivate: (event: object) => void;
  readonly onFinalize: () => void;
}
interface Opened {
  readonly label: string;
  readonly render: (close: () => void) => ReactNode;
}
const state = globalThis as unknown as {
  __sortMenuOpened: Opened[];
  __sortMenuPlaces: number[][];
  __sortMenuPan: Pan;
};
state.__sortMenuPlaces = [];
state.__sortMenuOpened = [];

const react = JSON.stringify(import.meta.resolve("react"));
const host = (name: string) =>
  stubModule(`
    import { createElement } from ${react};
    export const ${name} = (props) => createElement(${JSON.stringify(name)}, props);
  `);

const [{ openSortMenu }] = await loadWithStubs<[typeof import("./SortMenu.tsx")]>(
  [import.meta.resolve("./SortMenu.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
      export const Text = "text";
      const window = (x, y, width, height) => ({ measureInWindow: (told) => told(x, y, width, height) });
      const pills = [];
      export const View = (props) => {
        useImperativeHandle(props.ref, () => {
          if (props.pointerEvents === "none") return window(0, 0, 300, 400);
          // Pills in pairs, a row of 64 each; anything else measured is a row.
          const place = globalThis.__sortMenuPlaces.shift() ?? [0, 0, 1, 1];
          return window(...place);
        }, []);
        return createElement("view", props);
      };
      import { createElement, useImperativeHandle } from ${react};
    `),
    "react-native-gesture-handler": stubModule(`
      export const usePanGesture = (config) => (globalThis.__sortMenuPan = config);
      export const GestureDetector = ({ children }) => children;
    `),
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (run, ...args) => run(...args);`,
    ),
    "@/catalog/CardChoiceRow": host("CardChoiceRow"),
    "@/catalog/CatalogLine": host("CatalogLine"),
    "@/catalog/Hairline": host("Hairline"),
    "@/components/Text": host("Text"),
    "@/components/TextButton": stubModule(`
      import { createElement } from ${react};
      export const TextButton = ({ children, ...props }) =>
        createElement("TextButton", props, children("#000"));
    `),
    "@/overlay/CardEntries": host("CardEntries"),
    "@/overlay/flow": stubModule(`export const useOverlayFlow = () => "down";`),
    "@/motion/pressedRect": stubModule(`export const pressedRect = () => undefined;`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#000";`),
    "@/overlay/overlay": stubModule(`
      export const openOverlay = (request) => { globalThis.__sortMenuOpened.push(request); };
    `),
    "@/localisation/localisation": stubModule(`
      const localisation = { language: "en", strings: { library: { sortBy: "Sort by" } } };
      export const useLocalisation = () => localisation;
      export const currentLocalisation = () => localisation;
    `),
  },
);

/** Opens a menu, draws its card and reads what screen readers and fingers find on it. */
const draw = async <S extends MenuSort>(sorts: readonly S[], current: MenuSort) => {
  const chosen: S[] = [];
  let closed = 0;
  openSortMenu(sorts, current, (sort) => chosen.push(sort));
  const request = state.__sortMenuOpened.pop()!;
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(createElement(() => request.render(() => closed++)));
  });
  const root = renderer!.root;
  const pills = root.findAll((node) => (node.type as unknown) === "TextButton");
  const rows = root.findAll((node) => (node.type as unknown) === "CardChoiceRow");
  return {
    request,
    root,
    pills: pills.map((pill) => ({
      label: pill.props.accessibilityLabel as string,
      selected: (pill.props.accessibilityState as { selected: boolean }).selected,
      press: () => (pill.props.onPress as () => void)(),
    })),
    rows: rows.map((row) => ({
      label: row.props.label as string,
      selected: row.props.selected as boolean,
      press: () => (row.props.onPress as () => void)(),
    })),
    chosen,
    closed: () => closed,
    unmount: () => act(() => renderer!.unmount()),
  };
};

test("Songs' menu shows four criteria, each direction a pill named in full", async () => {
  const menu = await draw(songSortsFor("songs"), { key: "added", descending: true });
  assert.equal(menu.request.label, "Sort by");
  const names = menu.root
    .findAll((node) => (node.type as unknown) === "Text" && node.props.variant === "body")
    .map((text) => text.props.children as string);
  assert.deepEqual(names, ["Song name", "Artist", "Album", "Date added"]);
  assert.deepEqual(
    menu.pills.map(({ label, selected }) => `${label}${selected ? " (on)" : ""}`),
    [
      "Song name, A to Z",
      "Song name, Z to A",
      "Artist, A to Z",
      "Artist, Z to A",
      "Album, A to Z",
      "Album, Z to A",
      "Date added, newest first (on)",
      "Date added, oldest first",
    ],
  );
  await menu.unmount();
});

test("one tap on a pill closes the menu and applies its sort", async () => {
  const menu = await draw(songSortsFor("songs"), { key: "title", descending: false });
  menu.pills[3]!.press();
  assert.equal(menu.closed(), 1);
  assert.deepEqual(menu.chosen, [{ key: "artist", descending: true }]);
  await menu.unmount();
});

test("a playlist's Custom stays a row of its own, chosen with one tap", async () => {
  const menu = await draw(PLAYLIST_SONG_SORTS, PLAYLIST_SONG_SORTS[0]!);
  assert.deepEqual(
    menu.rows.map(({ label, selected }) => [label, selected]),
    [["Custom", true]],
  );
  assert.deepEqual(
    menu.pills.slice(-2).map(({ label }) => label),
    ["Release date, oldest first", "Release date, newest first"],
  );
  menu.rows[0]!.press();
  assert.equal(menu.closed(), 1);
  assert.deepEqual(menu.chosen, [PLAYLIST_SONG_SORTS[0]]);
  await menu.unmount();
});

test("a finger slides over the choices and only letting go sorts", async () => {
  state.__sortMenuPlaces = [0, 1, 2, 3].flatMap((row) => [
    [150, row * 64 + 16, 60, 32],
    [220, row * 64 + 16, 60, 32],
  ]);
  const menu = await draw(songSortsFor("songs"), { key: "title", descending: false });
  const at = (absoluteX: number, absoluteY: number) => ({ absoluteX, absoluteY, canceled: false });
  const filled = () =>
    menu.root.findAll(
      (node) =>
        (node.type as unknown) === "view" && node.props.className === "rounded-full bg-foreground",
    ).length;
  assert.equal(filled(), 1, "the sort shown is filled before a touch");
  const touch = menu.root.find(
    (node) => (node.type as unknown) === "view" && node.props.onTouchStart,
  );
  await act(() => touch.props.onTouchStart({ nativeEvent: { pageX: 170, pageY: 30 } }));
  assert.equal(filled(), 0, "the one highlight takes over");
  await act(() => state.__sortMenuPan.onUpdate(at(240, 90)));
  await act(() => state.__sortMenuPan.onUpdate(at(240, 160)));
  assert.deepEqual([menu.chosen, menu.closed()], [[], 0], "the list waits for the finger");
  await act(() => {
    state.__sortMenuPan.onDeactivate(at(240, 160));
    state.__sortMenuPan.onFinalize();
  });
  assert.deepEqual(menu.chosen, [{ key: "album", descending: true }]);
  assert.equal(menu.closed(), 1);
  await menu.unmount();
});

test("a finger lifted away from the card sorts nothing and leaves it open", async () => {
  state.__sortMenuPlaces = Array.from({ length: 8 }, (_, at) => [150, at * 32, 60, 32]);
  const menu = await draw(songSortsFor("songs"), { key: "title", descending: false });
  const touch = menu.root.find(
    (node) => (node.type as unknown) === "view" && node.props.onTouchStart,
  );
  await act(() => touch.props.onTouchStart({ nativeEvent: { pageX: 170, pageY: 10 } }));
  const away = { absoluteX: 170, absoluteY: 700, canceled: false };
  await act(() => {
    state.__sortMenuPan.onUpdate(away);
    state.__sortMenuPan.onDeactivate(away);
    state.__sortMenuPan.onFinalize();
  });
  assert.deepEqual([menu.chosen, menu.closed()], [[], 0]);
  await menu.unmount();
});
