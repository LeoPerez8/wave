import assert from "node:assert/strict";
import { test } from "node:test";

import { homeViewportSnapshot, runHomeViewportAction } from "./homeViewport.ts";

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
  assert.deepEqual(homeViewportSnapshot(4, [dj, shows], colors), {
    revision: 4,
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
