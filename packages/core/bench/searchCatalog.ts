/**
 * What Search's index costs to build, once as the app built it before #306
 * (one `createSearchIndex` over every source, again after any Library or
 * playlist change) and once through Core's `createSearchCatalog` (sources
 * prepared on their own, in bounded steps, a changed source alone again).
 *
 * Run from packages/core with plain Node (no dependencies):
 *
 *   node bench/searchCatalog.ts [songs]
 *
 * A synthetic Library: [songs] songs (50,000 by default), one album per ten
 * songs, one artist per 25, 300 genres, 200 playlists. These are desktop
 * numbers for the JavaScript work only (no SQLite reads); a phone running
 * Hermes is several times slower.
 */
import { createSearchCatalog, createSearchIndex, type SearchEntry } from "../src/index.ts";

const SONGS = Number(process.argv[2] ?? 50_000);
const STEP_ENTRIES = 250;

const syllables = ["la", "lo", "ve", "ri", "ka", "mo", "ne", "sa", "ti", "be", "yo", "cé"];
let seed = 7;
const pick = (): string => {
  seed = (seed * 16_807) % 2_147_483_647;
  return syllables[seed % syllables.length]!;
};
const name = (words: number): string =>
  Array.from({ length: words }, () => pick() + pick()).join(" ");

interface Row {
  readonly id: number;
  readonly name: string;
  readonly also?: readonly string[];
}
const rows = (count: number, words: number, also = 0): Row[] =>
  Array.from({ length: count }, (_, id) => ({
    id,
    name: name(words),
    ...(also === 0 ? {} : { also: Array.from({ length: also }, () => name(2)) }),
  }));

const library = {
  artists: rows(Math.ceil(SONGS / 25), 2),
  albums: rows(Math.ceil(SONGS / 10), 3, 1),
  songs: rows(SONGS, 3, 2),
  playlists: rows(200, 2),
  genres: rows(300, 1),
};
library.songs.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
type Source = keyof typeof library;
const SOURCES: readonly Source[] = ["artists", "albums", "songs", "playlists", "genres"];
const KIND: Record<Source, SearchEntry["kind"]> = {
  artists: "artist",
  albums: "album",
  songs: "song",
  playlists: "playlist",
  genres: "genre",
};
const entryOf =
  (source: Source) =>
  (row: Row): SearchEntry => ({ kind: KIND[source], name: row.name, also: row.also });

const time = (run: () => void): number => {
  const started = performance.now();
  run();
  return performance.now() - started;
};
const ms = (value: number): string => `${value.toFixed(1)} ms`;

// Warm the JIT a little, as a running app would be.
createSearchIndex(library.genres.map(entryOf("genres")));

const everything = (): SearchEntry[] =>
  SOURCES.flatMap((source) => library[source].map(entryOf(source)));
const whole = time(() => createSearchIndex(everything()));

const catalog = createSearchCatalog<Source, SearchEntry>(SOURCES);
for (const source of SOURCES)
  catalog.update(source, library[source], entryOf(source), (row) => row.id);
/** Works the catalog until it is done; returns each step's time. */
const drain = (): number[] => {
  const times: number[] = [];
  let more = true;
  while (more) {
    const started = performance.now();
    more = catalog.work(STEP_ENTRIES);
    times.push(performance.now() - started);
  }
  return times;
};
const stepTimes = drain();
const first = stepTimes.reduce((sum, step) => sum + step, 0);

const rePrepare = (
  source: Source,
  next: Row[],
): { total: number; longest: number; steps: number } => {
  library[source] = next;
  catalog.update(source, next, entryOf(source), (row) => row.id);
  const times = drain();
  return {
    total: times.reduce((a, b) => a + b, 0),
    longest: Math.max(...times),
    steps: times.length,
  };
};
const playlistEdit = rePrepare("playlists", [
  ...library.playlists,
  { id: library.playlists.length, name: "Imported mix" },
]);
const unchanged = time(() => {
  for (const source of SOURCES)
    catalog.update(source, library[source], entryOf(source), (row) => row.id);
  catalog.work(STEP_ENTRIES);
});
const songStarted = performance.now();
const songPrepared = catalog.stats().prepared;
const changedSong = { ...library.songs[0]!, name: "Zzz changed song" };
catalog.patch("songs", [changedSong], (a, b) => a.name.localeCompare(b.name) || a.id - b.id);
const songTimes = drain();
const songChange = {
  elapsed: performance.now() - songStarted,
  longest: Math.max(...songTimes),
  steps: songTimes.length,
  prepared: catalog.stats().prepared - songPrepared,
};
library.songs = catalog.rows("songs") as Row[];

// A committed scan/tag edit that changes the searchable credit while leaving
// the song's read-order key (title) alone. Unchanged row identities and index
// entries should be reused instead of allocating across the 50k source.
const credited = { ...library.songs[0]!, also: ["Updated artist", "Updated album"] };
const creditStarted = performance.now();
const creditPrepared = catalog.stats().prepared;
catalog.patch("songs", [credited], (a, b) => a.name.localeCompare(b.name) || a.id - b.id);
const creditSteps = drain();
const creditChange = {
  elapsed: performance.now() - creditStarted,
  longest: Math.max(...creditSteps),
  prepared: catalog.stats().prepared - creditPrepared,
};
library.songs = catalog.rows("songs") as Row[];

const index = catalog.index()!;
const typing = time(() => {
  for (const query of ["l", "lo", "lov", "love", "love s", "love sa"])
    index.search(query, { limit: 200 });
});

// A keystroke cold (no earlier query narrows it): every first letter and each step of typing a
// word, against Core's reference search over every entry (#2248).
const reference = createSearchIndex(everything());
const KEYSTROKES = [
  ..."abcdefghijklmnopqrstuvwxyz",
  ...["love", "night", "beyonce"].flatMap((word) =>
    Array.from({ length: word.length - 1 }, (_, end) => word.slice(0, end + 2)),
  ),
];
const keystrokes = (search: (query: string) => void): string => {
  const times = KEYSTROKES.map((query) => time(() => search(query)));
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array
  times.sort((a, b) => a - b);
  const at = (share: number) =>
    times[Math.min(times.length - 1, Math.floor(times.length * share))]!;
  return `p50 ${ms(at(0.5))}, p90 ${ms(at(0.9))}, longest ${ms(times.at(-1)!)}`;
};
const linearKeystrokes = keystrokes((query) => {
  createSearchIndex([]);
  reference.search(query, { limit: 50 });
});
const indexedKeystrokes = keystrokes((query) => catalog.index()!.search(query, { limit: 50 }));

console.log(
  `Search index, ${SONGS} songs, ${catalog.stats().entries} entries (desktop, Node ${process.version})`,
);
console.log("");
console.log("| Work | Before #306 | #306 |");
console.log("| --- | --- | --- |");
console.log(
  `| First build | ${ms(whole)} in one task | ${ms(first)} in ${stepTimes.length} steps, longest ${ms(Math.max(...stepTimes))} |`,
);
console.log(
  `| A playlist edit or import batch | ${ms(whole)} (whole rebuild) | ${ms(playlistEdit.total)}, the playlists alone |`,
);
console.log(`| Sources read again unchanged | ${ms(whole)} (whole rebuild) | ${ms(unchanged)} |`);
console.log(
  `| One title edit that reorders the source | ${ms(whole)} (whole rebuild) | ${ms(songChange.elapsed)} total, ${songChange.prepared} rows prepared in ${songChange.steps} steps; longest ${ms(songChange.longest)} |`,
);
console.log(
  `| One song credit edit, read order unchanged | n/a | ${ms(creditChange.elapsed)}, ${creditChange.prepared} rows prepared, longest ${ms(creditChange.longest)} |`,
);
console.log(`| Typing "love sa" (6 searches, 200 a kind) | same | ${ms(typing)} |`);
console.log(
  `| A cold keystroke, 50 a kind (${KEYSTROKES.length} queries) | ${linearKeystrokes} (whole scan) | ${indexedKeystrokes} (#2248 lookup) |`,
);
