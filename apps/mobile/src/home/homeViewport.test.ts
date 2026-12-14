import assert from "node:assert/strict";
import { test } from "node:test";

import { homeViewportSnapshot } from "./homeViewport.ts";

test("Home viewport snapshots preserve ranked order and the supplied card data", () => {
  const shows = {
    id: "upcoming-shows",
    title: "Upcoming Shows",
    cards: [
      {
        id: "show-7",
        title: "Artist",
        detail: "Tonight · São Paulo",
        artwork: "file:///artist.jpg",
      },
    ],
  };
  const dj = { id: "dj", title: "DJ", cards: [] };
  assert.deepEqual(homeViewportSnapshot(4, [dj, shows]), { revision: 4, sections: [dj, shows] });
});

test("Home viewport snapshots reject duplicate identities and data above the bound", () => {
  const card = { id: "same", title: "Track", detail: "Artist", artwork: null };
  assert.equal(
    homeViewportSnapshot(1, [
      { id: "first", title: "First", cards: [card] },
      { id: "second", title: "Second", cards: [card] },
    ]),
    null,
  );
  assert.equal(
    homeViewportSnapshot(1, [
      {
        id: "one",
        title: "One",
        cards: Array.from({ length: 241 }, (_, index) => ({ ...card, id: `card-${index}` })),
      },
    ]),
    null,
  );
});
