/**
 * Search's catalog against Core's reference search (#2248): on a generated 10,000-song Library,
 * every query the catalog's index answers is answered exactly as one `createSearchIndex` over
 * every source's entries, in source order, answers it (the linear scan that defines the rules),
 * before and after edits, downloads, scan batches and deletions. And a keystroke's work follows
 * what the query matches, not the Library's size.
 */
import assert from "node:assert/strict";
import { threadMs } from "./threadTime.ts";
import { describe, test } from "node:test";

import {
  compareSongReadOrder,
  createSearchCatalog,
  createSearchIndex,
  type SearchEntry,
  type SearchIndex,
  type SearchOptions,
} from "./index.ts";

type Source = "artists" | "albums" | "songs" | "playlists" | "genres";
const SOURCES: readonly Source[] = ["artists", "albums", "songs", "playlists", "genres"];

interface Song {
  readonly id: number;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly titleSort: string;
  readonly artistSort: string;
  readonly path: string | null;
}
interface Named {
  readonly id: number;
  readonly name: string;
  readonly by?: string;
}

type Hit = SearchEntry & { readonly id: number; readonly source: Source };

const songHit = (song: Song): Hit => ({
  kind: "song",
  name: song.title,
  also: [song.artist, song.album],
  id: song.id,
  source: "songs",
});
const namedHit =
  (source: Exclude<Source, "songs">, kind: SearchEntry["kind"]) =>
  (row: Named): Hit => ({
    kind,
    name: row.name,
    ...(row.by === undefined ? {} : { also: [row.by] }),
    id: row.id,
    source,
  });
const HITS = {
  artists: namedHit("artists", "artist"),
  albums: namedHit("albums", "album"),
  playlists: namedHit("playlists", "playlist"),
  genres: namedHit("genres", "genre"),
};

/** Words a Library's names are made of: accents, apostrophes, punctuation, articles, digits. */
const WORDS = [
  "love",
  "lover",
  "loving",
  "halo",
  "noite",
  "não",
  "coração",
  "você",
  "beyoncé",
  "björk",
  "sigur",
  "rós",
  "ac/dc",
  "a-ha",
  "don't",
  "rock'n'roll",
  "the",
  "a",
  "an",
  "blue",
  "blues",
  "jazz",
  "mpb",
  "samba",
  "são",
  "paulo",
  "garota",
  "ipanema",
  "água",
  "de",
  "beber",
  "faixa",
  "amarela",
  "zé",
  "ramalho",
  "caetano",
  "veloso",
  "gal",
  "costa",
  "elis",
  "regina",
  "x",
  "q",
  "intro",
  "outro",
  "remix",
  "live",
  "1999",
  "2",
  "4ever",
  "Ωmega",
  "straße",
  "æon",
  "øre",
  "mañana",
  "señor",
  "über",
  "café",
  "naïve",
  "zz",
  "top",
  "is",
  "blind",
  "crazy",
  "in",
  "on",
  "night",
  "nights",
  "day",
  "days",
  "sun",
  "sunny",
  "rain",
  "rainy",
  "moon",
  "star",
  "stars",
];

const createRandom = (seed: number) => () => {
  seed = (seed * 16_807) % 2_147_483_647;
  return seed / 2_147_483_647;
};

const generate = (songCount: number, seed = 11) => {
  const random = createRandom(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const phrase = (min: number, max: number): string => {
    const length = min + Math.floor(random() * (max - min + 1));
    const words = Array.from({ length }, () => pick(WORDS));
    const text = words.join(random() < 0.1 ? " - " : " ");
    return random() < 0.5 ? text.replace(/^./, (letter) => letter.toUpperCase()) : text;
  };
  const artists: Named[] = Array.from({ length: Math.ceil(songCount / 25) }, (_, id) => ({
    id,
    name: phrase(1, 3),
  }));
  const albums: Named[] = Array.from({ length: Math.ceil(songCount / 10) }, (_, id) => ({
    id,
    name: phrase(1, 4),
    by: pick(artists).name,
  }));
  const songs: Song[] = Array.from({ length: songCount }, (_, id) => {
    const album = pick(albums);
    const title = phrase(1, 4);
    const artist = random() < 0.8 ? album.by! : pick(artists).name;
    return {
      id,
      title,
      artist,
      album: album.name,
      titleSort: title.toLowerCase(),
      artistSort: artist.toLowerCase(),
      path: random() < 0.05 ? null : `/music/${id}.flac`,
    };
  });
  songs.sort(compareSongReadOrder);
  const playlists: Named[] = Array.from({ length: 60 }, (_, id) => ({ id, name: phrase(1, 3) }));
  const genres: Named[] = Array.from({ length: 40 }, (_, id) => ({ id, name: phrase(1, 2) }));
  return { artists, albums, songs, playlists, genres, random, pick };
};

type Library = ReturnType<typeof generate>;

const filledCatalog = (library: Library) => {
  const catalog = createSearchCatalog<Source, Hit>(SOURCES);
  for (const source of ["artists", "albums", "playlists", "genres"] as const)
    catalog.update(source, library[source], HITS[source], (row) => row.id);
  catalog.update("songs", library.songs, songHit, (row) => row.id);
  while (catalog.work(250));
  return catalog;
};

/** The reference: one linear index over every source's entries, in source order. */
const reference = (library: Library): SearchIndex<Hit> =>
  createSearchIndex([
    ...library.artists.map(HITS.artists),
    ...library.albums.map(HITS.albums),
    ...library.songs.map(songHit),
    ...library.playlists.map(HITS.playlists),
    ...library.genres.map(HITS.genres),
  ]);

/** What a search answers, by row identity: the groups, their totals and items, and the top. */
const answer = (index: SearchIndex<Hit>, query: string, options?: SearchOptions<Hit>) => {
  const results = index.search(query, options);
  const id = (hit: Hit | null) => (hit === null ? null : `${hit.source}:${hit.id}`);
  return {
    top: id(results.top),
    groups: results.groups.map((group) => ({
      kind: group.kind,
      total: group.total,
      items: group.items.map(id),
    })),
  };
};

/** Queries typed as a listener types them: every prefix, words, spellings, punctuation. */
const queriesFor = (library: Library): string[] => {
  const queries = new Set<string>();
  for (const letter of "abcdefghijklmnopqrstuvwxyz0123456789") queries.add(letter);
  for (const word of WORDS)
    for (let end = 1; end <= word.length; end++) queries.add(word.slice(0, end));
  for (let n = 0; n < 45; n++) {
    const song = library.pick(library.songs);
    const typed =
      n % 3 === 0 ? song.title : n % 3 === 1 ? `${song.title} ${song.artist}` : song.album;
    for (let end = 1; end <= Math.min(typed.length, 16); end++) queries.add(typed.slice(0, end));
  }
  for (const extra of [
    "acdc",
    "ac dc",
    "AC/DC",
    "aha",
    "a ha",
    "dont",
    "don t",
    "nao",
    "NÃO",
    "coracao",
    "beyonce",
    "bjork",
    "sigur ros",
    "the love",
    "the",
    "a",
    "an",
    "love is blind",
    "faixa amarela",
    "agua de beber",
    "strasse",
    "aeon",
    "ore",
    "manana",
    "uber",
    "naive",
    "zz top",
    "4ever",
    "1999",
    "omega",
    "Ωmega",
    "rock n roll",
    "rocknroll",
    "x q",
    "night day",
    "day night",
    "  love   ",
    "!!!",
    "",
    "lo ve",
    "lov",
    "blue blues",
  ])
    queries.add(extra);
  return [...queries];
};

const assertParity = (
  catalogIndex: SearchIndex<Hit>,
  whole: SearchIndex<Hit>,
  queries: readonly string[],
  downloads: ReadonlySet<number>,
) => {
  const skip = (hit: Hit) => hit.kind === "song" && downloads.has(hit.id);
  for (const query of queries)
    for (const options of [undefined, { limit: 1 }, { limit: 12 }, { limit: 12, skip }])
      assert.deepEqual(
        answer(catalogIndex, query, options),
        answer(whole, query, options),
        `${JSON.stringify(query)} ${JSON.stringify(options ?? {})}`,
      );
};

const retitle = (song: Song, title: string): Song => ({
  ...song,
  title,
  titleSort: title.toLowerCase(),
});

/** How many times a search hands the thread back before it finishes (one per 512 entries it checks). */
const pauses = (index: SearchIndex<Hit>, query: string): number => {
  const steps = index.searchSteps(query);
  let count = 0;
  while (!steps.next().done) count++;
  return count;
};

const matched = (index: SearchIndex<Hit>, query: string): number =>
  index.search(query).groups.reduce((sum, group) => sum + group.total, 0);

describe("search catalog parity on a 10,000-song Library", () => {
  const library = generate(10_000);
  const catalog = filledCatalog(library);
  const queries = queriesFor(library);
  const downloads = new Set(library.songs.slice(0, 400).map((song) => song.id));
  const rows = () => catalog.rows("songs") as readonly Song[];
  const settle = () => {
    while (catalog.work(250));
  };

  test("answers every query as Core's reference search over every source does", () => {
    assertParity(catalog.index()!, reference(library), queries, downloads);
  });

  test("after single edits, downloads, scan batches and deletions it still answers as a fresh reference", () => {
    const { songs, random, pick } = library;
    const sample = queries.filter((_, n) => n % 7 === 0);
    let nextId = 100_000;
    for (let round = 0; round < 12; round++) {
      const current = rows();
      switch (round % 4) {
        case 0: {
          // A tag edit moves one song.
          const song = pick(current);
          catalog.patch(
            "songs",
            [retitle(song, `${pick(WORDS)} ${pick(WORDS)}`)],
            compareSongReadOrder,
            [song.id],
          );
          break;
        }
        case 1: {
          // A download lands one new song.
          const song = retitle(
            { ...pick(songs), id: nextId++, path: "/music/new.flac" },
            `${pick(WORDS)} beyoncé`,
          );
          catalog.patch("songs", [song], compareSongReadOrder, [song.id]);
          break;
        }
        case 2: {
          // A scan batch: some retitled, some new.
          const batch = Array.from({ length: 30 }, (_, n) =>
            n % 2 === 0
              ? retitle(pick(current), `${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)}`)
              : retitle({ ...pick(songs), id: nextId++ }, `${pick(WORDS)} ${round}`),
          );
          const unique = [...new Map(batch.map((song) => [song.id, song])).values()];
          catalog.patch(
            "songs",
            unique,
            compareSongReadOrder,
            unique.map((song) => song.id),
          );
          break;
        }
        default: {
          // A deletion.
          const song = current[Math.floor(random() * current.length)]!;
          catalog.patch("songs", [], compareSongReadOrder, [song.id]);
        }
      }
      settle();
      assertParity(
        catalog.index()!,
        reference({ ...library, songs: [...rows()] }),
        sample,
        downloads,
      );
    }
  });
});

describe("a keystroke's work on a 10,000-song Library", () => {
  const library = generate(10_000, 23);
  const catalog = filledCatalog(library);

  test("checks only entries the query can match, not the whole Library", () => {
    const entries = catalog.stats().entries;
    for (const query of [
      "q",
      "x",
      "z",
      "1",
      "ç",
      "be",
      "lo",
      "sigur",
      "ramalho",
      "4ever",
      "zz top",
    ]) {
      // A fresh index, so no earlier query narrows the work.
      const fresh = filledCatalog(library).index()!;
      const paused = pauses(fresh, query);
      const found = matched(fresh, query);
      assert.ok(found < entries / 2, `${query} matches ${found} of ${entries}`);
      assert.ok(
        paused <= Math.ceil((2 * found) / 512),
        `${query}: ${paused} pauses for ${found} matches`,
      );
    }
  });

  test("first letters and refinements finish well within a frame (desktop bound)", () => {
    // Each index sees the same typing history, without reusing another run's query.
    const indexes = Array.from({ length: 8 }, () => filledCatalog(library).index()!);
    const timings: number[] = [];
    const time = (query: string) => {
      const started = threadMs();
      for (const index of indexes) index.search(query, { limit: 50 });
      timings.push((threadMs() - started) / indexes.length);
    };
    for (let round = 0; round < 3; round++) {
      for (const letter of "abcdefghijklmnopqrstuvwxyz") time(letter);
      for (const word of ["beyonce", "coracao", "garota de ipanema", "love is blind", "sunny day"])
        for (let end = 1; end <= word.length; end++) time(word.slice(0, end));
    }
    timings.sort((a, b) => a - b);
    const p90 = timings[Math.floor(timings.length * 0.9)]!;
    // Generous for a busy CI runner: the phone's 50 ms p90 is measured on the weak emulator (#2254).
    assert.ok(p90 < 8, `p90 ${p90.toFixed(2)} ms, longest ${timings.at(-1)!.toFixed(2)} ms`);
  });
});
