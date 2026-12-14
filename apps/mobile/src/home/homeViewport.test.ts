import assert from "node:assert/strict";
import { test } from "node:test";

import { homeViewportSnapshot, runHomeViewportAction, showWindow } from "./homeViewport.ts";

const colors = {
  background: "#000000",
  fill: "#202020",
  foreground: "#ffffff",
  secondary: "#aaaaaa",
  accent: "#ffcc00",
};

test("Home viewport snapshots preserve ranked order and the supplied card data", () => {
  const shows = {
    id: "upcoming-shows",
    title: "Upcoming Shows",
    presentation: "show" as const,
    cards: [
      {
        id: "show-7",
        presentation: "show" as const,
        title: "Artist",
        detail: "Tonight · São Paulo",
        artwork: "file:///artist.jpg",
        accessibilityLabel: "Artist, tonight, São Paulo",
        ticket: {
          day: "14",
          month: "DEC",
          weekday: "Mon",
          time: "20:00",
          city: "São Paulo",
          venue: "Venue",
          cardWidth: 272,
          stubWidth: 80,
        },
        actions: [{ id: "tickets", label: "Open tickets" }],
      },
    ],
  };
  const dj = { id: "dj", title: "DJ", presentation: "dj" as const, cards: [] };
  assert.deepEqual(homeViewportSnapshot(4, [dj, shows], colors, 100), {
    revision: 4,
    longPressDelayMs: 100,
    colors,
    sections: [dj, shows],
  });
});

test("Home viewport snapshots reject duplicate identities and data above the bound", () => {
  const card = {
    id: "same",
    presentation: "song" as const,
    title: "Track",
    detail: "Artist",
    artwork: null,
    accessibilityLabel: "Track, Artist",
    actions: [{ id: "play", label: "Play" }],
  };
  assert.equal(
    homeViewportSnapshot(
      1,
      [
        { id: "first", title: "First", presentation: "song", cards: [card] },
        { id: "second", title: "Second", presentation: "song", cards: [card] },
      ],
      colors,
      500,
    ),
    null,
  );
  assert.equal(
    homeViewportSnapshot(
      1,
      [
        {
          id: "one",
          title: "One",
          presentation: "song",
          cards: Array.from({ length: 241 }, (_, index) => ({ ...card, id: `card-${index}` })),
        },
      ],
      colors,
      500,
    ),
    null,
  );
  assert.equal(
    homeViewportSnapshot(
      1,
      [
        {
          id: "one",
          title: "One",
          presentation: "song",
          cards: [
            {
              ...card,
              actions: [
                { id: "play", label: "Play" },
                { id: "play", label: "Play again" },
              ],
            },
          ],
        },
      ],
      colors,
      500,
    ),
    null,
  );
  assert.equal(
    homeViewportSnapshot(
      2,
      [
        {
          id: "one",
          title: "One",
          presentation: "song",
          cards: [{ ...card, id: "large", title: "x".repeat(513) }],
        },
      ],
      colors,
      500,
    ),
    null,
  );
});

test("Home native actions run the capability for the current card and ignore stale identities", () => {
  const called: string[] = [];
  const actions = {
    "song-1": { play: () => called.push("played") },
    "magic-queue": { refresh: () => called.push("refreshed") },
  };
  assert.equal(runHomeViewportAction(actions, "song-1", "play"), true);
  assert.equal(runHomeViewportAction(actions, "magic-queue", "refresh"), true);
  assert.equal(runHomeViewportAction(actions, "removed-song", "play"), false);
  assert.equal(runHomeViewportAction(actions, "song-1", "remove"), false);
  assert.deepEqual(called, ["played", "refreshed"]);
});

test("ticket windows bound both directions, jumps, large displays and shrinkage", () => {
  for (const first of [0, 1, 513, 9999, 760, 2]) {
    for (const visible of [1, 2, 7]) {
      const { start, end } = showWindow(10000, first, visible);
      assert.ok(start <= first && end >= Math.min(first + visible, 10000));
      assert.ok(end - start <= Math.max(12, visible * 5));
    }
  }
  assert.deepEqual(showWindow(0, 25, 2), { start: 0, end: 0 });
  assert.deepEqual(showWindow(3, 99, 2), { start: 0, end: 3 });
});

test("ticket ranges cannot extend beyond the shelf or expose inherited actions", () => {
  const section = {
    id: "shows",
    title: "Shows",
    presentation: "show" as const,
    cards: [],
    total: 4,
  };
  for (const start of [-1, 1.5, 5]) {
    assert.equal(homeViewportSnapshot(1, [{ ...section, start }], colors, 500), null);
  }
  assert.equal(runHomeViewportAction({ ticket: {} }, "ticket", "toString"), false);
});
