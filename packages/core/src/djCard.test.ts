import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  djAlbumTile,
  djArtistTile,
  djCardArtists,
  djCardJam,
  djCardJamLine,
  djCardSelection,
  djGenreTile,
  JAM_OWNER,
  jamOpened,
  jamTasteMembers,
  type DjTile,
  type JamGrid,
  type JamPerson,
  type ServedOrbit,
} from "./index.ts";

const artist = (name: string): DjTile => {
  const made = djArtistTile(name);
  assert.ok(made);
  return made;
};

const names = (faces: readonly { readonly name: string }[]) => faces.map((face) => face.name);

describe("djCardArtists", () => {
  test("shows the remembered selection's artists in the order they were selected, then the most played", () => {
    const faces = djCardArtists({
      remembered: [artist("SZA"), artist("Eminem")],
      played: [
        { id: 1, name: "Ne-Yo", countedPlays: 40 },
        { id: 2, name: "Frank Ocean", countedPlays: 30 },
        { id: 3, name: "Joji", countedPlays: 20 },
      ],
    });
    assert.deepEqual(names(faces), ["SZA", "Eminem", "Ne-Yo", "Frank Ocean"]);
  });

  test("shows an artist once, even when they were selected and are among the most played", () => {
    const faces = djCardArtists({
      remembered: [artist("Eminem")],
      played: [
        { id: 1, name: "eminem", countedPlays: 40 },
        { id: 2, name: "SZA", countedPlays: 30 },
      ],
    });
    assert.deepEqual(names(faces), ["Eminem", "SZA"]);
  });

  test("leaves out the selection's albums and genre families, which have no face", () => {
    const album = djAlbumTile({ title: "Blonde", artist: "Frank Ocean" });
    const genre = djGenreTile("Rock");
    assert.ok(album && genre);
    const faces = djCardArtists({ remembered: [album, genre, artist("Joji")], played: [] });
    assert.deepEqual(names(faces), ["Joji"]);
  });

  test("shows no one with no remembered selection and no plays", () => {
    assert.deepEqual(djCardArtists({ remembered: [], played: [] }), []);
  });

  test("leaves out a played name that isn't an artist's", () => {
    const faces = djCardArtists({
      remembered: [],
      played: [
        { id: 1, name: "Various Artists", countedPlays: 50 },
        { id: 2, name: "SZA", countedPlays: 30 },
      ],
    });
    assert.deepEqual(names(faces), ["SZA"]);
  });

  test("shows the Library's artist, whose image it has, for a remembered or played one", () => {
    const faces = djCardArtists({
      remembered: [artist("SZA")],
      played: [
        { id: 7, name: "Ne-Yo", countedPlays: 40 },
        { id: "streamed:joji", name: "Joji", countedPlays: 20 },
      ],
      artists: [{ id: 3, name: "SZA" }],
    });
    assert.deepEqual(
      faces.map((face) => [face.name, face.libraryId]),
      [
        ["SZA", 3],
        ["Ne-Yo", 7],
        ["Joji", null],
      ],
    );
  });
});

describe("djCardSelection", () => {
  test("keeps the selected names in order and counts the rest, including albums and families", () => {
    const album = djAlbumTile({ title: "Blonde", artist: "Frank Ocean" });
    const genre = djGenreTile("Rock");
    assert.ok(album && genre);

    assert.deepEqual(djCardSelection([artist("Deftones"), album, genre, artist("SZA")], 3), {
      names: ["Deftones", "Blonde", "Rock"],
      more: 1,
    });
  });

  test("shows every selected name when the line can hold them", () => {
    assert.deepEqual(djCardSelection([artist("Deftones"), artist("SZA")]), {
      names: ["Deftones", "SZA"],
      more: 0,
    });
  });

  test("can leave every selected name to the count when none fit the line", () => {
    assert.deepEqual(djCardSelection([artist("A very long artist name")], 0), {
      names: [],
      more: 1,
    });
  });
});

const served = (accountId: string, name: string): ServedOrbit => ({
  accountId,
  name,
  photo: `https://photos.example/${accountId}`,
  summary: {
    at: 1_800_000_000_000,
    orbit: [],
    taste: { songs: [], artists: [], genres: [] },
    disliked: [],
  },
});

const you: JamPerson = { id: JAM_OWNER, owner: true };
const person = (name: string): JamPerson => {
  const orbit = served(`acc-${name.toLowerCase()}`, name);
  return { id: orbit.accountId, owner: false, orbit };
};
const MARINA = person("Marina");
const CAIO = person("Caio");
const TEO = person("Teo");
const ANA = person("Ana");
const RAFA = person("Rafa");
const ptBr = catalogueOf("pt-BR");

const jamGrid = (picked: readonly JamPerson[]): JamGrid =>
  jamOpened(
    [you, MARINA, CAIO, TEO, ANA, RAFA],
    picked.map((picked) => picked.id),
  );

describe("djCardJam", () => {
  test("in Jam, shows the people picked in selection order, the first 4 as faces, and plays them", () => {
    const grid = jamGrid([MARINA, you, CAIO, TEO, ANA]);
    const card = djCardJam("jam", grid);
    assert.ok(card);
    assert.deepEqual(
      card.people.map((picked) => picked.id),
      [MARINA.id, JAM_OWNER, CAIO.id, TEO.id, ANA.id],
    );
    assert.deepEqual(
      card.faces.map((picked) => picked.id),
      [MARINA.id, JAM_OWNER, CAIO.id, TEO.id],
    );
    assert.deepEqual(card.members, jamTasteMembers(grid));
  });

  test("in DJ mode the card is DJ's, whatever Jam's selection", () => {
    assert.equal(djCardJam("dj", jamGrid([you, MARINA])), null);
  });

  test("a Jam selection that can't play leaves the card DJ's", () => {
    assert.equal(djCardJam("jam", jamGrid([you])), null);
    assert.equal(djCardJam("jam", jamGrid([])), null);
  });
});

describe("djCardJamLine", () => {
  test("names the owner as you, then the others, and counts the rest", () => {
    assert.equal(djCardJamLine([you, MARINA, CAIO]), "Jam with you, Marina and 1 more");
    assert.equal(djCardJamLine([you, MARINA, CAIO], 2, ptBr), "Jam com você, Marina e mais 1");
  });

  test("without the owner, names the people picked", () => {
    assert.equal(djCardJamLine([MARINA, CAIO]), "Jam with Marina, Caio");
    assert.equal(djCardJamLine([MARINA, CAIO], 2, ptBr), "Jam com Marina, Caio");
    assert.equal(djCardJamLine([CAIO, MARINA, TEO, ANA]), "Jam with Caio, Marina and 2 more");
    assert.equal(djCardJamLine([CAIO, MARINA, TEO, ANA], 2, ptBr), "Jam com Caio, Marina e mais 2");
  });

  test("with fewer names room, names fewer and counts the people when none fits", () => {
    assert.equal(djCardJamLine([you, MARINA, CAIO], 1), "Jam with you and 2 more");
    assert.equal(djCardJamLine([you, MARINA, CAIO], 0), "Jam with 3 people");
    assert.equal(djCardJamLine([you, MARINA, CAIO], 0, ptBr), "Jam com 3 pessoas");
  });
});
