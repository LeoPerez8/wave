/**
 * The synthetic Library Search's benches build (`searchCatalog.ts`, `searchWriteTax.ts`): [songs]
 * songs, one album per ten songs, one artist per 25, 300 genres, 200 playlists, every name drawn
 * from 12 syllables. The same [songs] gives the same Library.
 */
import type { SearchEntry } from "../src/index.ts";

export interface Row {
  readonly id: number;
  readonly name: string;
  readonly also?: readonly string[];
}

const syllables = ["la", "lo", "ve", "ri", "ka", "mo", "ne", "sa", "ti", "be", "yo", "cé"];

/** Songs in title order, then id: the order the app reads them in. */
export const compareRows = (a: Row, b: Row): number => a.name.localeCompare(b.name) || a.id - b.id;

/** The Library of [songs] songs, and `name`, which draws more names from the same sequence. */
export const searchLibrary = (songs: number) => {
  let seed = 7;
  const pick = (): string => {
    seed = (seed * 16_807) % 2_147_483_647;
    return syllables[seed % syllables.length]!;
  };
  const name = (words: number): string =>
    Array.from({ length: words }, () => pick() + pick()).join(" ");
  const rows = (count: number, words: number, also = 0): Row[] =>
    Array.from({ length: count }, (_, id) => ({
      id,
      name: name(words),
      ...(also === 0 ? {} : { also: Array.from({ length: also }, () => name(2)) }),
    }));
  const library = {
    artists: rows(Math.ceil(songs / 25), 2),
    albums: rows(Math.ceil(songs / 10), 3, 1),
    songs: rows(songs, 3, 2),
    playlists: rows(200, 2),
    genres: rows(300, 1),
  };
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array
  library.songs.sort(compareRows);
  return { library, name };
};

export type Source = keyof ReturnType<typeof searchLibrary>["library"];
export const SOURCES: readonly Source[] = ["artists", "albums", "songs", "playlists", "genres"];
const KIND: Record<Source, SearchEntry["kind"]> = {
  artists: "artist",
  albums: "album",
  songs: "song",
  playlists: "playlist",
  genres: "genre",
};
export const entryOf =
  (source: Source) =>
  (row: Row): SearchEntry => ({ kind: KIND[source], name: row.name, also: row.also });

/** Cold keystrokes (no earlier query narrows them): every first letter, then three words typed. */
export const KEYSTROKES = [
  ..."abcdefghijklmnopqrstuvwxyz",
  ...["love", "night", "beyonce"].flatMap((word) =>
    Array.from({ length: word.length - 1 }, (_, end) => word.slice(0, end + 2)),
  ),
];
