import assert from "node:assert/strict";
import { test } from "node:test";

import {
  artworkRevision,
  homeMenuCommand,
  homeMenuPlans,
  homeViewportBody,
  showTicketRowHeight,
  showWindow,
  type HomeCardMenu,
  type HomeViewportBody,
  type HomeViewportCard,
} from "./homeViewport.ts";

const colors = {
  background: -16777216,
  fill: -14671840,
  foreground: -1,
  secondary: -5592406,
  accent: -13312,
};
const menuTheme = {
  surface: -1,
  ink: -16777216,
  danger: -65536,
  hairline: 520093696,
  scrim: -16777216,
};

const ticket: HomeViewportCard = {
  id: "show:7",
  presentation: "show",
  title: "Artist",
  detail: "",
  artwork: "file:///artist.jpg",
  accessibilityLabel: "Artist, tonight, São Paulo",
  pressLabel: "Opens tickets",
  menuLabel: "More actions",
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
};

const song: HomeViewportCard = {
  id: "track:1",
  presentation: "song",
  title: "Track",
  detail: "Artist",
  artwork: null,
  accessibilityLabel: "Start a Magic Queue from Track",
  pressLabel: "Start a Magic Queue from Track",
  menuLabel: "More actions",
  width: 104,
};

const body = (section: HomeViewportBody["section"]): HomeViewportBody => ({
  longPressDelayMs: 300,
  colors,
  menuTheme,
  section,
});

const showMenu = (run: (action: string) => void = () => {}): HomeCardMenu => ({
  title: "Artist",
  entries: [
    { action: "goToArtist", label: "Go to Artist" },
    { action: "openTickets", label: "Open Tickets" },
  ],
  run,
});

test("a shelf body keeps its cards in Core's order with the data supplied", () => {
  const shelf = body({ id: "upcoming-shows", presentation: "show", cards: [ticket] });
  assert.equal(homeViewportBody(shelf), shelf);
});

test("a shelf body is refused past the bound, with repeated identities or with undrawable cards", () => {
  const songs = (cards: readonly HomeViewportCard[]) =>
    homeViewportBody(body({ id: "magic-queue", presentation: "song", cards }));
  assert.equal(songs([song, song]), null);
  assert.equal(
    songs(Array.from({ length: 241 }, (_, index) => ({ ...song, id: `track:${index}` }))),
    null,
  );
  assert.equal(songs([{ ...song, title: "x".repeat(513) }]), null);
  assert.equal(songs([{ ...song, pressLabel: "" }]), null);
  assert.equal(songs([{ ...song, width: 0 }]), null);
  // A menu with nothing to choose, or none for TalkBack to name, can't be held.
  const plan = { item: "track:1", revision: 1, title: "Track", rows: [] };
  assert.equal(songs([{ ...song, menu: plan }]), null);
  const drawn = {
    ...plan,
    rows: [{ action: "playNext", label: "Play Next", destructive: false, enabled: true }],
  };
  assert.equal(songs([{ ...song, menu: drawn, menuLabel: undefined as never }]), null);
  // Two cards with one menu item: a row's command would run against either.
  assert.equal(
    songs([
      { ...song, menu: drawn },
      { ...song, id: "track:2", menu: drawn },
    ]),
    null,
  );
  const { ticket: _, ...noTicket } = ticket;
  assert.equal(
    homeViewportBody(body({ id: "upcoming-shows", presentation: "show", cards: [noTicket] })),
    null,
  );
});

test("ticket ranges cannot extend beyond the shelf", () => {
  for (const start of [-1, 1.5, 5]) {
    assert.equal(
      homeViewportBody(body({ id: "shows", presentation: "show", cards: [], start, total: 4 })),
      null,
    );
  }
});

test("each card publishes its whole menu ahead of the hold, keeping its revision while unchanged", () => {
  const menus = new Map([[ticket.id, showMenu()]]);
  const first = homeMenuPlans(new Map(), [ticket], menus, "en");
  assert.deepEqual(first.get(ticket.id), {
    item: "show:7",
    revision: 1,
    title: "Artist",
    rows: [
      { action: "goToArtist", label: "Go to Artist", destructive: false, enabled: true },
      { action: "openTickets", label: "Open Tickets", destructive: false, enabled: true },
    ],
  });
  const again = homeMenuPlans(first, [ticket], new Map([[ticket.id, showMenu()]]), "en");
  assert.equal(again.get(ticket.id), first.get(ticket.id));
  const retitled = homeMenuPlans(
    first,
    [ticket],
    new Map([[ticket.id, { ...showMenu(), title: "Renamed" }]]),
    "en",
  );
  assert.equal(retitled.get(ticket.id)?.revision, 2);
});

test("item actions are labelled from the catalogue, and a selecting card publishes no menu", () => {
  const menus = new Map<string, HomeCardMenu>([
    [
      song.id,
      {
        title: "Track",
        entries: [{ action: "playNext" }, { action: "addToQueue" }],
        run: () => {},
      },
    ],
  ]);
  const plans = homeMenuPlans(new Map(), [song], menus, "pt-BR");
  assert.deepEqual(
    plans.get(song.id)?.rows.map(({ label }) => label),
    ["Reproduzir a seguir", "Adicionar à fila"],
  );
  assert.equal(homeMenuPlans(new Map(), [{ ...song, selecting: true }], menus, "en").size, 0);
});

test("a native menu row runs once, only on the revision its card's current plan drew", () => {
  const plans = homeMenuPlans(new Map(), [ticket], new Map([[ticket.id, showMenu()]]), "en");
  const row = {
    requestId: 4,
    revision: 9,
    cardId: ticket.id,
    action: "menu",
    item: "show:7",
    menuRevision: 1,
    menuAction: "openTickets",
    gesture: 3,
  };
  assert.deepEqual(homeMenuCommand(plans, 0, row), { action: "openTickets", gesture: 3 });
  assert.equal(homeMenuCommand(plans, 3, row), null);
  assert.equal(homeMenuCommand(plans, 0, { ...row, menuRevision: 2 }), null);
  assert.equal(homeMenuCommand(plans, 0, { ...row, menuAction: "deletePlaylist" }), null);
  assert.equal(homeMenuCommand(plans, 0, { ...row, cardId: "show:8" }), null);
  assert.equal(homeMenuCommand(plans, 0, { ...row, action: "press" }), null);
});

test("every ticket up to the bound is published, so a fling never outruns the window", () => {
  assert.deepEqual(showWindow(0, 25), { start: 0, end: 0 });
  assert.deepEqual(showWindow(240, 200), { start: 0, end: 240 });
  for (const first of [0, 1, 513, 9999, 760]) {
    const { start, end } = showWindow(10000, first);
    assert.equal(end - start, 240);
    assert.ok(start <= first && end > first);
    assert.ok(first - start >= Math.min(first, 80));
  }
});

test("the carousel's height grows with the text and never shrinks below the standard size", () => {
  assert.equal(showTicketRowHeight(1), 200);
  assert.equal(showTicketRowHeight(0.85), 200);
  assert.equal(showTicketRowHeight(1.3), 236);
});

function revisedShelf(revision: string) {
  return homeViewportBody(
    body({
      id: "upcoming-shows",
      presentation: "show",
      cards: [{ ...ticket, artworkRevision: revision }],
    }),
  );
}

test("a cover's revision is its content hash, so an edited cover reloads at once", () => {
  const hash = "0123456789abcdef0123456789abcdef01234567";
  assert.equal(artworkRevision(`file:///data/files/artwork/${hash}_thumb.jpg`), hash);
  assert.equal(artworkRevision(`content://dev.leoperez.wave.artwork/medium/${hash}`), hash);
  assert.equal(artworkRevision("https://lh3.example.com/cover=w226"), undefined);
  assert.equal(artworkRevision(null), undefined);
  assert.notEqual(revisedShelf("1765843200000"), null);
  assert.equal(revisedShelf("x".repeat(129)), null);
});
