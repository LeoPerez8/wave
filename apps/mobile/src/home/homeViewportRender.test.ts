import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { HomeCardMenu, HomeViewportSection } from "./homeViewport.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const shelf = { renders: 0, marks: [] as string[], details: [] as string[], perf: true };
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
    "@/lib/ignoredTap": stubModule(
      "export const noteIgnoredTap = (why, on) => void (globalThis.__ignoredTaps ??= []).push(`${on}: ${why}`)",
    ),
    "@/perf/perf": stubModule(
      "export const PERF_ENABLED = globalThis.__homeShelf.perf, PERF_PAYLOAD_BYTES = true; export const perfMark = (name, detail) => { globalThis.__homeShelf.marks.push(name); globalThis.__homeShelf.details.push(detail) }",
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
        more: "+2",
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
          opened: () => ran.push("opened"),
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
    tree = create(screen("Björk 🎶"));
  });
  try {
    const native = () => tree.root.find((node) => typeof node.props.snapshot === "string");
    const first = native().props.snapshot as string;
    const published = JSON.parse(first);
    assert.equal(published.revision, 1);
    assert.equal(published.section.cards[0].ticket.more, "+2");
    assert.equal(published.section.cards[0].menu.rows.length, 2);
    assert.equal(shelf.renders, 1);
    // Each publish says what it serialized: the whole snapshot, once.
    assert.deepEqual(shelf.marks, ["home.publish"]);
    const cost = JSON.parse(shelf.details[0]!);
    assert.deepEqual(
      [cost.shelf, cost.revision, cost.cards, cost.bytes],
      ["upcoming-shows", 1, 1, Buffer.byteLength(first)],
    );
    assert.ok(cost.serializeMs >= 0);
    // A parent render with equal content: the same string, the same revision, one render, no publish.
    await act(() => tree.update(screen("Björk 🎶")));
    assert.equal(native().props.snapshot, first);
    assert.equal(shelf.renders, 2);
    assert.equal(shelf.marks.length, 1);
    await act(() => tree.update(screen("Renamed")));
    const second = JSON.parse(native().props.snapshot as string);
    assert.equal(second.revision, 2);
    // The menu didn't change, so its plan kept its revision.
    assert.equal(second.section.cards[0].menu.revision, 1);
    assert.equal(shelf.renders, 3);
    assert.deepEqual(shelf.marks, ["home.publish", "home.publish"]);
    shelf.marks.length = 0;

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
    assert.deepEqual(
      (globalThis as { __ignoredTaps?: string[] }).__ignoredTaps,
      ["a Home card: the row has changed"],
      "only the press on the older shelf is noted as ignored",
    );

    // An open menu tells its card, in every build.
    ran.length = 0;
    native().props.onMenuOpen({ nativeEvent: { cardId: "show:1" } });
    native().props.onMenuOpen({ nativeEvent: { cardId: "show:9" } });
    assert.deepEqual(ran, ["opened"]);

    // Native timing crosses the bridge only in perf builds.
    assert.equal(native().props.timing, true);
    native().props.onTiming({ nativeEvent: { gesture: 5, phase: "open", atMs: 1 } });
    native().props.onTiming({ nativeEvent: { gesture: 5, inputMs: 1, readyMs: 2, drawMs: 3 } });
    native().props.onTiming({
      nativeEvent: { gesture: 0, publish: 2, decodeMs: 0.4, applyMs: 0.2 },
    });
    assert.deepEqual(shelf.marks, ["menu.open", "interaction", "home.apply"]);
    assert.deepEqual(JSON.parse(shelf.details.at(-1)!), {
      shelf: "upcoming-shows",
      revision: 2,
      decodeMs: 0.4,
      applyMs: 0.2,
    });
  } finally {
    await act(() => tree.unmount());
  }
});
