import assert from "node:assert/strict";
import { test } from "node:test";
import {
  followFeed,
  homeFollowCards,
  parseShowStates,
  type BrazilState,
  type HomeFollowSnapshot,
} from "./index.ts";

const now = Date.parse("2026-11-01T00:00:00Z");

/** Home's saved feed with a show in each of [cities]. */
const known = (cities: readonly string[], country = "BR"): HomeFollowSnapshot => ({
  follows: [
    { key: "a", name: "A", level: "shows", followedAt: 0, deezerId: null, ytBrowseId: null },
  ],
  releases: [],
  shows: cities.map((city, index) => ({
    id: `${index}`,
    artistKey: "a",
    country,
    startsAt: "2026-12-01T20:00:00",
    city,
    venue: "Venue",
    ticketUrl: "https://example.com",
  })),
  country,
});

/** Which of [cities]' shows stay with [states] chosen. */
const kept = (cities: readonly string[], states: readonly BrazilState[], country?: string) =>
  homeFollowCards(known(cities, country), { now, states }).showCards.map((show) => show.city);

test("every state shows until one is chosen, then only those chosen", () => {
  const cities = ["São Paulo", "Niterói", "Curitiba"];
  assert.deepEqual(kept(cities, []), cities);
  assert.deepEqual(kept(cities, ["RJ"]), ["Niterói"]);
  assert.deepEqual(kept(cities, ["RJ", "SP"]), ["São Paulo", "Niterói"]);
});

test("an artist's own shows follow the same choice as Home's", () => {
  const { follows, shows } = known(["São Paulo", "Niterói"]);
  const feed = followFeed({
    follows,
    shows,
    releases: [],
    hidden: [],
    countedPlays: [],
    country: "BR",
    now,
    states: ["RJ"],
  });
  assert.deepEqual(
    feed.artistShows["a"]?.map((show) => show.city),
    ["Niterói"],
  );
});

test("case, accents, hyphens and apostrophes don't change a city's state", () => {
  const written = ["SAO PAULO", " são  paulo ", "Embu Guaçu", "Santa Barbara D’Oeste"];
  assert.deepEqual(kept(written, ["SP"]), written);
  assert.deepEqual(kept(written, ["RJ"]), []);
});

test("a state after the city wins over the name, however it is set off", () => {
  const written = [
    "Santa Luzia - MG",
    "Santa Luzia/MG",
    "Santa Luzia, mg",
    "Santa Luzia (MG)",
    "Santa Luzia-MG",
    "Belém - MG",
  ];
  assert.deepEqual(kept(written, ["MG"]), written);
  assert.deepEqual(kept(written, ["PA", "BA"]), []);
});

test("a name in several states stays whatever is chosen, except a state capital's", () => {
  assert.deepEqual(kept(["Santa Luzia"], ["SP"]), ["Santa Luzia"]);
  const capitals = ["Belém", "Boa Vista", "Campo Grande", "Palmas", "Rio Branco"];
  assert.deepEqual(kept(capitals, ["SP"]), []);
  assert.deepEqual(kept(capitals, ["PA", "RR", "MS", "TO", "AC"]), capitals);
});

test("Brasília is the Federal District's", () => {
  assert.deepEqual(kept(["Brasília", "Goiânia"], ["DF"]), ["Brasília"]);
});

test("a Federal District region named like a city elsewhere stays, unless its state is written", () => {
  const regions = ["Taguatinga", "Planaltina", "Guará", "Cruzeiro", "Itapoã"];
  assert.deepEqual(kept(regions, ["DF"]), regions);
  assert.deepEqual(kept(["Taguatinga - DF", "Taguatinga - TO"], ["DF"]), ["Taguatinga - DF"]);
});

test("a city Wave doesn't know stays", () => {
  const unknown = ["Springfield", "", "Jurerê - Florianópolis", "Somewhere - XX"];
  assert.deepEqual(kept(unknown, ["RJ"]), unknown);
});

test("states change nothing in another country", () => {
  const cities = ["São Paulo", "Lisboa"];
  assert.deepEqual(kept(cities, ["RJ"], "PT"), cities);
});

test("the choice kept on the phone reads back in name order, without unknown codes", () => {
  assert.deepEqual(parseShowStates(null), []);
  assert.deepEqual(parseShowStates("SP,XX,RJ"), ["RJ", "SP"]);
});
