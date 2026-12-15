import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { HomeCardMenu, HomeViewportSection } from "./homeViewport.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const shelf = { renders: 0, marks: [] as string[] };
Object.assign(globalThis, { __homeShelf: shelf });
const [{ HomeViewport }] = await loadWithStubs<[typeof import("./NativeHomeViewport.tsx")]>(
  [import.meta.resolve("./NativeHomeViewport.tsx")],
  {
    expo: stubModule(
      "export const requireNativeView = () => function Shelf() { globalThis.__homeShelf.renders++; return null }",
    ),
    "react-native": stubModule("export const processColor = () => -1"),
    "@/localisation/localisation": stubModule(
      "export const useLocalisation = () => ({ language: 'en' })",
    ),
    "@/perf/perf": stubModule(
      "export const perfMark = (name) => globalThis.__homeShelf.marks.push(name)",
    ),
    "@/settings/longPressDelay": stubModule("export const useLongPressDelayMs = () => 300"),
    "@/theme/useThemeColor": stubModule(
      "export const useThemeColor = (names) => names.map(() => '#000')",
    ),
  },
);

const section = (title: string): HomeViewportSection => ({
  id: "upcoming-shows",
  presentation: "show",
  cards: [
    {
      id: "show:1",
      presentation: "show",
      title,
      detail: "",
      artwork: null,
      accessibilityLabel: title,
      pressLabel: "Opens tickets",
      menuLabel: "More actions",
      ticket: {
        day: "14",
        month: "Dec",
        weekday: "Mon",
        time: null,
        city: "City",
        venue: "Venue",
        cardWidth: 272,
        stubWidth: 80,
      },
    },
  ],
});

test("an unchanged shelf republishes nothing, a changed one once, without a second render", async () => {
  const ran: string[] = [];
  const menus = (): ReadonlyMap<string, HomeCardMenu> =>
    new Map([
      [
        "show:1",
        {
          title: "Artist",
          entries: [
            { action: "goToArtist", label: "Go to Artist" },
            { action: "openTickets", label: "Open Tickets" },
          ],
          run: (action: string) => ran.push(action),
        },
      ],
    ]);
  const screen = (title: string) =>
    createElement(HomeViewport, {
      section: section(title),
      menus: menus(),
      onPress: (id: string) => ran.push("press:" + id),
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(screen("Artist"));
  });
  try {
    const native = () => tree.root.find((node) => typeof node.props.snapshot === "string");
    const first = native().props.snapshot as string;
    const published = JSON.parse(first);
    assert.equal(published.revision, 1);
    assert.equal(published.section.cards[0].menu.rows.length, 2);
    assert.equal(shelf.renders, 1);
    // A parent render with equal content: the same string, the same revision, one render.
    await act(() => tree.update(screen("Artist")));
    assert.equal(native().props.snapshot, first);
    assert.equal(shelf.renders, 2);
    await act(() => tree.update(screen("Renamed")));
    const second = JSON.parse(native().props.snapshot as string);
    assert.equal(second.revision, 2);
    // The menu didn't change, so its plan kept its revision.
    assert.equal(second.section.cards[0].menu.revision, 1);
    assert.equal(shelf.renders, 3);

    const send = (event: object) =>
      native().props.onAction({
        nativeEvent: { requestId: 1, revision: 2, cardId: "show:1", action: "press", ...event },
      });
    send({ revision: 1 });
    send({});
    send({});
    const row = { action: "menu", item: "show:1", menuRevision: 1, menuAction: "openTickets" };
    send({ ...row, requestId: 2, gesture: 5 });
    send({ ...row, requestId: 3, gesture: 5 });
    send({ ...row, requestId: 4, gesture: 6, menuRevision: 7 });
    send({ ...row, requestId: 5, gesture: 7, menuAction: "deletePlaylist" });
    assert.deepEqual(ran, ["press:show:1", "openTickets"]);

    native().props.onTiming({ nativeEvent: { gesture: 5, phase: "open", atMs: 1 } });
    native().props.onTiming({ nativeEvent: { gesture: 5, inputMs: 1, readyMs: 2, drawMs: 3 } });
    assert.deepEqual(shelf.marks, ["menu.open", "interaction"]);
  } finally {
    await act(() => tree.unmount());
  }
});
