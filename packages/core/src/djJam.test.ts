import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_DJ_JAM,
  JAM_OWNER,
  jamOpened,
  jamPeople,
  jamReduce,
  jamTapped,
  jamTasteMembers,
  jamView,
  OWNER_TASTE_MEMBER,
  readDjJamRemembered,
  storedDjJamRemembered,
  type JamGrid,
  type OrbitSong,
  type ServedOrbit,
} from "./index.ts";

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

const song = (n: number): OrbitSong => ({
  recordingKey: `key-${n}`,
  videoId: `vid${n}`,
  title: `Song ${n}`,
  credit: `Artist ${n}`,
  album: null,
  albumArtist: `Artist ${n}`,
  durationMs: 200_000,
});

const served = (
  accountId: string,
  name: string,
  { ageDays = 1, songs = 9 }: { ageDays?: number; songs?: number } = {},
): ServedOrbit => ({
  accountId,
  name,
  photo: null,
  summary: {
    at: NOW - ageDays * DAY,
    orbit: Array.from({ length: songs }, (_, n) => song(n)),
    taste: { songs: [], artists: [], genres: [] },
    disliked: [],
  },
});

const MARINA = served("acc-marina", "Marina");
const CAIO = served("acc-caio", "Caio");
const TEO = served("acc-teo", "Teo");
const ANA = served("acc-ana", "Ana");
const BIA = served("acc-bia", "Bia", { ageDays: 20 });
const LU = served("acc-lu", "Lu", { songs: 8 });
const RAFA = served("acc-rafa", "Rafa");
const ZE = served("acc-ze", "Zé");

const people = (chosen: readonly string[], orbits: readonly ServedOrbit[]) =>
  jamPeople({ chosen, served: orbits, self: "", now: NOW });

const ids = (grid: JamGrid): string[] => grid.people.map((person) => person.id);

const ALL = [MARINA, CAIO, TEO, ANA, BIA, LU, RAFA, ZE];

describe("Jam's people grid", () => {
  test("You first, then Other orbits' choice in its order, then everyone else by name", () => {
    const grid = jamOpened(people(["acc-teo", "acc-marina"], ALL), [JAM_OWNER]);
    assert.deepEqual(ids(grid), [
      JAM_OWNER,
      "acc-teo",
      "acc-marina",
      "acc-ana",
      "acc-caio",
      "acc-rafa",
      "acc-ze",
    ]);
  });

  test("leaves out whom Other orbits wouldn't show: an orbit too old, too short or not served", () => {
    const grid = jamOpened(people(["acc-bia", "acc-lu", "acc-gone"], ALL), []);
    for (const id of ["acc-bia", "acc-lu", "acc-gone"]) assert.equal(ids(grid).includes(id), false);
  });

  test("with no public profile but the owner's, You alone, and a line says so", () => {
    const view = jamView(jamOpened(people([], []), [JAM_OWNER]));
    assert.deepEqual(
      view.tiles.map((tile) => tile.person.id),
      [JAM_OWNER],
    );
    assert.equal(view.nobody, true);
    assert.equal(view.canPlay, false);
    assert.equal(jamView(jamOpened(people([], [MARINA]), [])).nobody, false);
  });

  test("Play needs 2 people, the owner counted; fewer asks for more", () => {
    let grid = jamOpened(people([], ALL), []);
    assert.deepEqual([jamView(grid).canPlay, jamView(grid).pickMore], [false, true]);
    grid = jamReduce(grid, { type: "toggle", id: JAM_OWNER });
    assert.deepEqual([jamView(grid).canPlay, jamView(grid).pickMore], [false, true]);
    grid = jamReduce(grid, { type: "toggle", id: "acc-caio" });
    assert.deepEqual([jamView(grid).canPlay, jamView(grid).pickMore], [true, false]);
    assert.deepEqual(
      jamView(grid).selection.map((person) => person.id),
      [JAM_OWNER, "acc-caio"],
    );
  });

  test("a Jam of others alone: the owner can be unpicked", () => {
    let grid = jamOpened(people([], ALL), [JAM_OWNER, "acc-caio", "acc-ana"]);
    grid = jamReduce(grid, { type: "toggle", id: JAM_OWNER });
    assert.deepEqual(grid.picked, ["acc-caio", "acc-ana"]);
    assert.equal(jamView(grid).canPlay, true);
  });

  test("at 6 people the others dim and can't be picked; unpicking frees a place", () => {
    let grid = jamOpened(people([], ALL), [JAM_OWNER]);
    for (const id of ["acc-ana", "acc-caio", "acc-marina", "acc-rafa", "acc-teo"])
      grid = jamReduce(grid, { type: "toggle", id });
    assert.equal(grid.picked.length, 6);
    const full = jamView(grid);
    assert.equal(full.canPlay, true);
    assert.deepEqual(
      full.tiles.filter((tile) => tile.dimmed).map((tile) => tile.person.id),
      ["acc-ze"],
    );
    assert.equal(jamReduce(grid, { type: "toggle", id: "acc-ze" }), grid);
    grid = jamReduce(grid, { type: "toggle", id: "acc-ana" });
    grid = jamReduce(grid, { type: "toggle", id: "acc-ze" });
    assert.equal(grid.picked.at(-1), "acc-ze");
    assert.equal(
      jamView(grid).tiles.some((tile) => tile.dimmed),
      true,
    );
  });

  test("a tap on someone not in the grid picks nobody", () => {
    const grid = jamOpened(people([], ALL), [JAM_OWNER]);
    assert.equal(jamReduce(grid, { type: "toggle", id: "acc-bia" }), grid);
  });

  test("a remembered selection drops people no longer served, as do the people served again", () => {
    const grid = jamOpened(people([], [MARINA, CAIO]), [
      JAM_OWNER,
      "acc-marina",
      "acc-gone",
      "acc-caio",
    ]);
    assert.deepEqual(grid.picked, [JAM_OWNER, "acc-marina", "acc-caio"]);
    const again = jamReduce(grid, { type: "served", people: people([], [CAIO]) });
    assert.deepEqual(again.picked, [JAM_OWNER, "acc-caio"]);
    assert.deepEqual(ids(again), [JAM_OWNER, "acc-caio"]);
  });

  test("a tap before the served people are known keeps the rest of the remembered selection", () => {
    // A first run, or the kept summaries cleared: the grid is You alone until they're read.
    const remembered = [JAM_OWNER, "acc-marina", "acc-caio"];
    const cold = jamOpened(people([], []), remembered);
    assert.deepEqual(jamTapped({ remembered, grid: cold, id: JAM_OWNER, loaded: false }), [
      "acc-marina",
      "acc-caio",
    ]);
    const unpicked = ["acc-marina", "acc-caio"];
    assert.deepEqual(
      jamTapped({
        remembered: unpicked,
        grid: jamOpened(people([], []), unpicked),
        id: JAM_OWNER,
        loaded: false,
      }),
      ["acc-marina", "acc-caio", JAM_OWNER],
    );
    // Once they're read, a tap saves the selection kept to who is served.
    const warm = jamOpened(people([], [CAIO]), remembered);
    assert.deepEqual(jamTapped({ remembered, grid: warm, id: JAM_OWNER, loaded: true }), [
      "acc-caio",
    ]);
  });

  test("a tap saves no more than 6 people, the ones not yet known counted", () => {
    const remembered = ["acc-ana", "acc-caio", "acc-marina", "acc-rafa", "acc-teo"];
    const grid = jamOpened(people([], []), remembered);
    assert.deepEqual(
      jamTapped({ remembered: [...remembered, "acc-ze"], grid, id: JAM_OWNER, loaded: false }),
      [...remembered, "acc-ze"],
    );
    assert.deepEqual(jamTapped({ remembered, grid, id: JAM_OWNER, loaded: false }), [
      ...remembered,
      JAM_OWNER,
    ]);
  });

  test("the session's taste members follow the selection's order, with the summaries served", () => {
    const grid = jamOpened(people([], ALL), ["acc-caio", JAM_OWNER, "acc-marina"]);
    assert.deepEqual(jamTasteMembers(grid), [
      { accountId: "acc-caio", name: "Caio", photo: null, summary: CAIO.summary },
      OWNER_TASTE_MEMBER,
      { accountId: "acc-marina", name: "Marina", photo: null, summary: MARINA.summary },
    ]);
    assert.equal(jamTasteMembers(jamOpened(people([], ALL), [JAM_OWNER])), null);
  });
});

describe("DJ's mode and Jam's selection on the phone", () => {
  test("DJ first opens in DJ, with You picked for a Jam", () => {
    assert.deepEqual(readDjJamRemembered(null), DEFAULT_DJ_JAM);
    assert.deepEqual(DEFAULT_DJ_JAM, { mode: "dj", picked: [JAM_OWNER] });
    assert.equal(storedDjJamRemembered(DEFAULT_DJ_JAM), null);
  });

  test("the mode and the selection read back as kept", () => {
    const kept = { mode: "jam" as const, picked: ["acc-caio", JAM_OWNER] };
    assert.deepEqual(readDjJamRemembered(storedDjJamRemembered(kept)), kept);
    const none = { mode: "jam" as const, picked: [] };
    assert.deepEqual(readDjJamRemembered(storedDjJamRemembered(none)), none);
  });

  test("what can't be read is DJ's first state; ids that aren't text are left out", () => {
    assert.deepEqual(readDjJamRemembered("{"), DEFAULT_DJ_JAM);
    assert.deepEqual(readDjJamRemembered(JSON.stringify({ mode: "jam" })), DEFAULT_DJ_JAM);
    assert.deepEqual(
      readDjJamRemembered(JSON.stringify({ mode: "x", picked: ["a", 3, "a", "", "b"] })),
      { mode: "dj", picked: ["a", "b"] },
    );
  });
});
