import assert from "node:assert/strict";
import { test } from "node:test";

import {
  searchFilterSections,
  searchFilterShifts,
  searchSongParts,
  toggleSearchFilter,
  type NamedSong,
  type SearchFilterCounts,
} from "./index.ts";

interface Found extends NamedSong {
  readonly saved: boolean;
}

const online = (title: string, artist: string): Found => ({
  title,
  artists: [artist],
  saved: false,
});
const saved = (title: string, artist: string): Found => ({ title, artists: [artist], saved: true });
const titles = (songs: readonly Found[]): string[] =>
  songs.map((each) => `${each.title} / ${each.artists.join(", ")}`);
const parts = (query: string, songs: readonly Found[]) =>
  searchSongParts(query, songs, {
    describe: (each) => each,
    saved: (each) => each.saved,
  });

const counts = (some: Partial<SearchFilterCounts>): SearchFilterCounts => ({
  songs: 0,
  coversAndRemixes: 0,
  albums: 0,
  artists: 0,
  lyrics: 0,
  ...some,
});

test("a tapped pill comes to the front of those on; tapping an on pill turns it off", () => {
  const songsOn = toggleSearchFilter([], "albums");
  assert.deepEqual(songsOn, ["albums"]);
  const both = toggleSearchFilter(songsOn, "songs");
  assert.deepEqual(both, ["songs", "albums"]);
  assert.deepEqual(toggleSearchFilter(both, "artists"), ["artists", "songs", "albums"]);
  assert.deepEqual(toggleSearchFilter(both, "songs"), ["albums"]);
  assert.deepEqual(toggleSearchFilter(["songs"], "songs"), []);
});

test("pills on stand at the front, the rest keep their order, and each goes back to its place", () => {
  const widths = { songs: 60, coversAndRemixes: 120, albums: 50, artists: 60, lyrics: 50 };
  const widthOf = (filter: keyof typeof widths) => widths[filter];
  const none = { songs: 0, coversAndRemixes: 0, albums: 0, artists: 0, lyrics: 0 };
  assert.deepEqual(searchFilterShifts([], widthOf, 4), none);
  assert.deepEqual(searchFilterShifts(["songs"], widthOf, 4), none);
  assert.deepEqual(searchFilterShifts(["albums"], widthOf, 4), {
    ...none,
    songs: 54,
    coversAndRemixes: 54,
    albums: -188,
  });
  assert.deepEqual(searchFilterShifts(["lyrics", "albums"], widthOf, 4), {
    songs: 108,
    coversAndRemixes: 108,
    albums: -134,
    artists: 54,
    lyrics: -306,
  });
});

test("pills on give one section each, in the pills' order", () => {
  const found = counts({ songs: 8, coversAndRemixes: 13, albums: 3, artists: 2, lyrics: 4 });
  assert.deepEqual(searchFilterSections(["albums", "songs"], found), ["albums", "songs"]);
  assert.deepEqual(searchFilterSections(["coversAndRemixes"], found), ["coversAndRemixes"]);
  // None on: Search as without filters.
  assert.deepEqual(searchFilterSections([], found), []);
});

test("a pill on that the query finds nothing for gives no section, and stays on", () => {
  const found = counts({ songs: 8 });
  assert.deepEqual(searchFilterSections(["songs", "albums"], found), ["songs"]);
  // None of those on has results: Search as without filters.
  assert.deepEqual(searchFilterSections(["albums"], found), []);
});

test("YouTube Music's covers & remixes are hidden from Songs; the pill lists them", () => {
  const found = [
    online("Skyfall (Official Lyric Video)", "Adele"),
    online("Skyfall", "Adele"),
    online("Skyfall", "Boyce Avenue"),
    online("Rolling in the Deep", "Adele"),
    online("Skyfall (Remix)", "DJ X"),
  ];
  const { songs, coversAndRemixes } = parts("skyfall adele", found);
  assert.deepEqual(titles(songs), ["Skyfall / Adele", "Rolling in the Deep / Adele"]);
  assert.deepEqual(titles(coversAndRemixes), [
    "Skyfall (Official Lyric Video) / Adele",
    "Skyfall / Boyce Avenue",
    "Skyfall (Remix) / DJ X",
  ]);
});

test("the Library's covers & remixes always show in Songs, and in the pill too", () => {
  const found = [
    saved("Skyfall (Slowed + Reverb)", "Elivator"),
    online("Skyfall", "Adele"),
    online("Skyfall (Karaoke)", "Sing King"),
  ];
  const { songs, coversAndRemixes } = parts("skyfall", found);
  assert.deepEqual(titles(songs), ["Skyfall (Slowed + Reverb) / Elivator", "Skyfall / Adele"]);
  assert.deepEqual(titles(coversAndRemixes), [
    "Skyfall (Slowed + Reverb) / Elivator",
    "Skyfall (Karaoke) / Sing King",
  ]);
});

test("a query asking for a version shows covers & remixes in Songs", () => {
  const found = [
    online("Skyfall", "Adele"),
    online("Skyfall (Slowed)", "Elivator"),
    online("Skyfall (Karaoke)", "Sing King"),
  ];
  assert.deepEqual(titles(parts("skyfall slowed", found).songs), [
    "Skyfall / Adele",
    "Skyfall (Slowed) / Elivator",
    "Skyfall (Karaoke) / Sing King",
  ]);
  // A version word that is the title's own asks for nothing.
  const bond = [online("Live and Let Die", "Wings"), online("Live and Let Die (Live)", "Wings")];
  assert.deepEqual(titles(parts("live and let die", bond).songs), ["Live and Let Die / Wings"]);
});

test("with no original for the query, its covers & remixes show in Songs", () => {
  const onlyVersions = [
    online("Obscure Song (Karaoke)", "Sing King"),
    online("Obscure Song (Lyrics)", "Lyric Vault"),
  ];
  assert.deepEqual(titles(parts("obscure song", onlyVersions).songs), [
    "Obscure Song (Karaoke) / Sing King",
    "Obscure Song (Lyrics) / Lyric Vault",
  ]);
  // Originals of other songs don't count: none is the one the query names.
  const withOthers = [online("Another Tune", "Someone"), ...onlyVersions];
  assert.deepEqual(titles(parts("obscure song", withOthers).songs), [
    "Another Tune / Someone",
    "Obscure Song (Karaoke) / Sing King",
    "Obscure Song (Lyrics) / Lyric Vault",
  ]);
  // A query naming no song keeps them hidden while originals show.
  assert.deepEqual(titles(parts("someone", withOthers).songs), ["Another Tune / Someone"]);
});
