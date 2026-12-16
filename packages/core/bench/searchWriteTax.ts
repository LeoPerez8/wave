/**
 * Search's write tax (#2248): what keeping the lookup (`searchPostings.ts`) costs each Library
 * change, against the catalog before #2248 (`before2248/`, the same catalog without the lookup),
 * and what it saves each keystroke.
 *
 * Run from packages/core with plain Node (no dependencies):
 *
 *   node bench/searchWriteTax.ts [songs] [runs]
 *
 * Each run builds a fresh catalog of [songs] songs (10,000 by default; one album per ten songs,
 * one artist per 25, 300 genres, 200 playlists) in the app's 250-entry steps, then on it: a scan
 * batch of 200 changed songs, a tag edit of one song (its credit), a download landing (a new
 * song) and a deletion, each patched in as the app's search index does and prepared to the end.
 * The first run warms the JIT and isn't counted. Times are desktop JavaScript only (no SQLite
 * reads); Hermes on a phone is several times slower, and the ratios are what carries over.
 * `searchWriteTax.test.ts` holds the incremental costs to their bounds.
 */
import * as before from "./before2248/searchCatalog.ts";
import { createSearchCatalog, type SearchEntry } from "../src/index.ts";

/** What a Library change cost: ms, entries prepared, and entries filed in the lookup (#2248 only). */
export interface WriteCost {
  readonly ms: number;
  readonly prepared: number;
  readonly filed: number;
}

export interface WriteTaxRun {
  readonly build: WriteCost;
  readonly batch: WriteCost;
  readonly tagEdit: WriteCost;
  readonly download: WriteCost;
  readonly deletion: WriteCost;
  /** Cold keystrokes (every first letter, then three words typed), total ms. */
  readonly keystrokes: number;
}

export type Catalogs = "before" | "after";
export type WriteTaxWork = Exclude<keyof WriteTaxRun, "keystrokes">;
export const WRITE_TAX_WORK: readonly WriteTaxWork[] = [
  "build",
  "batch",
  "tagEdit",
  "download",
  "deletion",
];

const STEP_ENTRIES = 250;
const BATCH = 200;

interface Row {
  readonly id: number;
  readonly name: string;
  readonly also?: readonly string[];
}

const syllables = ["la", "lo", "ve", "ri", "ka", "mo", "ne", "sa", "ti", "be", "yo", "cé"];

/** A synthetic Library of [songs] songs, the same for the same [songs]. */
export const writeTaxLibrary = (songs: number) => {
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
  // A scan batch's titles, drawn once so both catalogs patch the same rows.
  const renamed = Array.from({ length: BATCH }, () => name(3));
  return { library, renamed };
};

type Source = keyof ReturnType<typeof writeTaxLibrary>["library"];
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
const keyOf = (row: Row): number => row.id;
const compareRows = (a: Row, b: Row): number => a.name.localeCompare(b.name) || a.id - b.id;

const KEYSTROKES = [
  ..."abcdefghijklmnopqrstuvwxyz",
  ...["love", "night", "beyonce"].flatMap((word) =>
    Array.from({ length: word.length - 1 }, (_, end) => word.slice(0, end + 2)),
  ),
];

/** One run on [catalogs]: a fresh build, then each incremental change on it. */
export const writeTaxRun = (catalogs: Catalogs, songs: number): WriteTaxRun => {
  const { library, renamed } = writeTaxLibrary(songs);
  const catalog =
    catalogs === "after"
      ? createSearchCatalog<Source, SearchEntry>(SOURCES)
      : before.createSearchCatalog<Source, SearchEntry>(SOURCES);
  const timed = (change: () => void): WriteCost => {
    // The catalog before #2248 has no lookup to file in.
    const filedOf = (): number => (catalog.stats() as { readonly filed?: number }).filed ?? 0;
    const prepared = catalog.stats().prepared;
    const filed = filedOf();
    const started = performance.now();
    change();
    while (catalog.work(STEP_ENTRIES));
    return {
      ms: performance.now() - started,
      prepared: catalog.stats().prepared - prepared,
      filed: filedOf() - filed,
    };
  };
  const build = timed(() => {
    for (const source of SOURCES) catalog.update(source, library[source], entryOf(source), keyOf);
  });
  const songsNow = () => catalog.rows("songs") as readonly Row[];
  // A scan batch: 200 songs spread over the Library come back retitled.
  const batch = timed(() => {
    const rows = songsNow();
    const changed = renamed.map((name, n) => ({
      ...rows[Math.floor((n * rows.length) / BATCH)]!,
      name,
    }));
    catalog.patch("songs", changed, compareRows);
  });
  // A tag edit: one song's artist and album change, its title (read order) stays.
  const tagEdit = timed(() => {
    const song = songsNow()[Math.floor(songs / 3)]!;
    catalog.patch("songs", [{ ...song, also: ["Edited artist", "Edited album"] }], compareRows);
  });
  // A download landing: a song new to the Library.
  const download = timed(() => {
    catalog.patch(
      "songs",
      [{ id: songs + 1, name: "Downloaded song", also: ["A", "B"] }],
      compareRows,
    );
  });
  // A deletion: a song asked for comes back gone.
  const deletion = timed(() => {
    const song = songsNow()[Math.floor(songs / 2)]!;
    catalog.patch("songs", [], compareRows, [song.id]);
  });
  const index = catalog.index()!;
  const started = performance.now();
  for (const query of KEYSTROKES) index.search(query, { limit: 50 });
  const keystrokes = performance.now() - started;
  return { build, batch, tagEdit, download, deletion, keystrokes };
};

/** The nearest-rank [share] percentile of [values]. */
export const nearestRank = (values: readonly number[], share: number): number => {
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)]!;
};

/** [runs] counted runs of each catalog, alternating, after one uncounted warm-up of each. */
export const measureWriteTax = (
  songs: number,
  runs: number,
): Record<Catalogs, readonly WriteTaxRun[]> => {
  writeTaxRun("before", songs);
  writeTaxRun("after", songs);
  const result: Record<Catalogs, WriteTaxRun[]> = { before: [], after: [] };
  for (let run = 0; run < runs; run++) {
    result.before.push(writeTaxRun("before", songs));
    result.after.push(writeTaxRun("after", songs));
  }
  return result;
};

const report = (songs: number, runs: number): void => {
  const measured = measureWriteTax(songs, runs);
  const ms = (value: number): string => `${value.toFixed(1)} ms`;
  const cell = (values: readonly number[]): string =>
    `${ms(nearestRank(values, 0.5))} (${ms(Math.min(...values))}–${ms(Math.max(...values))})`;
  console.log(
    `Search write tax, ${songs} songs, ${runs} runs, median (range), nearest rank (desktop, Node ${process.version})`,
  );
  console.log("");
  console.log(
    "| Work | Before #2248 | #2248 | Entries prepared (before / #2248) | Entries filed (#2248) |",
  );
  console.log("| --- | ---: | ---: | ---: | ---: |");
  const label: Record<WriteTaxWork | "keystrokes", string> = {
    build: "Full build (full scan)",
    batch: `Scan batch, ${BATCH} songs`,
    tagEdit: "Tag edit, one song",
    download: "Download landing",
    deletion: "Deletion",
    keystrokes: `${KEYSTROKES.length} cold keystrokes`,
  };
  for (const work of WRITE_TAX_WORK) {
    const of = (catalogs: Catalogs) => measured[catalogs].map((run) => run[work].ms);
    const prepared = (catalogs: Catalogs) => measured[catalogs][0]![work].prepared;
    console.log(
      `| ${label[work]} | ${cell(of("before"))} | ${cell(of("after"))} | ${prepared("before")} / ${prepared("after")} | ${measured.after[0]![work].filed} |`,
    );
  }
  const keys = (catalogs: Catalogs) => measured[catalogs].map((run) => run.keystrokes);
  console.log(`| ${label.keystrokes} | ${cell(keys("before"))} | ${cell(keys("after"))} | | |`);
};

if (import.meta.main) report(Number(process.argv[2] ?? 10_000), Number(process.argv[3] ?? 7));
