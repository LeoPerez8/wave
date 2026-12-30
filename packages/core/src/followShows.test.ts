import { test } from "node:test";
import assert from "node:assert/strict";
import {
  followFeed,
  followLevelEntries,
  ticketmasterAttraction,
  ticketmasterShows,
} from "./index.ts";
import { readFileSync } from "node:fs";
const sample = JSON.parse(
  readFileSync(new URL("./fixtures/followShows.ticketmaster.json", import.meta.url), "utf8"),
);
test("Ticketmaster resolves only exact music attractions and parses usable shows", () => {
  assert.equal(ticketmasterAttraction(sample.attractions, "The Aurora"), "music");
  assert.equal(ticketmasterAttraction({}, "Aurora"), null);
  const shows = ticketmasterShows(sample.events, "aurora");
  assert.equal(shows?.length, 1);
  assert.equal(shows?.[0]?.city, "São Paulo");
  assert.equal(ticketmasterShows({ fault: {} }, "aurora"), null);
  assert.deepEqual(ticketmasterShows({ page: { totalElements: 0 } }, "aurora"), []);
});
const now = Date.parse("2026-11-01T00:00:00Z");
const follow = {
  key: "aurora",
  name: "Aurora",
  level: "shows" as const,
  followedAt: now,
  deezerId: null,
  ytBrowseId: null,
};
test("shows are future, country-specific and only for shows follows", () => {
  const show = ticketmasterShows(sample.events, "aurora")![0]!;
  const earlier = { ...show, id: "earlier", startsAt: "2026-11-02T12:00:00Z" };
  const input = {
    follows: [follow],
    releases: [],
    hidden: [],
    countedPlays: [],
    now,
    country: "BR",
    shows: [
      show,
      earlier,
      show,
      { ...show, id: "foreign", country: "US" },
      { ...show, id: "past", startsAt: "2026-01-01" },
    ],
  };
  const feed = followFeed(input);
  assert.deepEqual(
    feed.showCards.map((s) => s.id),
    ["earlier", "show-1"],
  );
  assert.equal("toNotify" in feed, false);
  assert.deepEqual(feed.artistShows["aurora"], feed.showCards);
  assert.deepEqual(
    followFeed({ ...input, follows: [{ ...follow, level: "releases" }] }).showCards,
    [],
  );
  assert.deepEqual(followFeed({ ...input, enabled: false }).showCards, []);
  assert.deepEqual(
    followFeed({ ...input, country: "US" }).showCards.map((s) => s.id),
    ["foreign"],
  );
});
test("shows level requires a session and a country, and leaves the country to the country row", () => {
  assert.deepEqual(
    followLevelEntries(null).map((e) => e.action),
    ["releases"],
  );
  const entries = followLevelEntries("shows", {
    showsAvailable: true,
    country: "Brazil",
  });
  assert.equal(entries[1]?.label, "New music and shows");
  assert.equal(entries[1]?.checked, true);
});
test("a shared show appears on each followed artist page and once on Home", () => {
  const show = ticketmasterShows(sample.events, "aurora")![0]!;
  const feed = followFeed({
    follows: [follow, { ...follow, key: "guest", name: "Guest" }],
    releases: [],
    hidden: [],
    countedPlays: [],
    now,
    country: "BR",
    shows: [show, { ...show, artistKey: "guest" }],
  });
  assert.equal(feed.showCards.length, 1);
  assert.equal(feed.artistShows["guest"]?.[0]?.id, "show-1");
});
test("shows choices use the Portuguese catalogue", async () => {
  const { catalogueOf } = await import("./index.ts");
  const entries = followLevelEntries("shows", {
    showsAvailable: true,
    country: "Brasil",
    strings: catalogueOf("pt-BR"),
  });
  assert.equal(entries[1]?.label, "Novas músicas e shows");
});

test("each Brazilian festival day names only followed performers, including on a saved Home", () => {
  const show = { ...ticketmasterShows(sample.events, "aurora")![0]!, id: "weekly:friday" };
  const guest = { ...show, artistKey: "guest", festivalName: "Festival de Verão" };
  const input = {
    follows: [follow, { ...follow, key: "guest", name: "Guest" }],
    releases: [],
    hidden: [],
    countedPlays: [],
    now,
    country: "BR",
    shows: [
      show,
      guest,
      guest,
      { ...show, artistKey: "unknown" },
      { ...guest, id: "weekly:saturday", startsAt: "2026-12-29T21:00:00" },
      { ...guest, suppressed: true, id: "weekly:cancelled" },
    ],
  };
  const feed = followFeed(input);
  assert.deepEqual(
    feed.showCards.map((s) => s.festivalName),
    ["Festival de Verão", "Festival de Verão"],
  );
  assert.deepEqual(
    feed.showCards.map((s) => s.artistNames),
    ["Aurora, Guest", undefined],
  );
  assert.deepEqual(
    feed.artistShows["guest"]?.map((s) => s.id),
    ["weekly:friday", "weekly:saturday"],
  );
  assert.deepEqual(followFeed({ ...input, shows: feed.showCards }).showCards, feed.showCards);
});
