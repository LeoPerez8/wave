// Builds the genre replay's private input from the saved answers of the #2805 research. See README.md.
//   node scripts/genre-pilot/import-genre-replay.ts <directory of the saved answers>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  appleSearchQueries,
  appleSearchUrl,
  deezerAlbumUrl,
  deezerTrackSearchUrl,
  songLookup,
  splitCredit,
} from "../../packages/core/src/index.ts";
import type { ReferenceArtist } from "./genre-accuracy.ts";
import { requestKey, type RecordedAnswer, type SampleSong } from "./genre-replay.ts";
import {
  IMPORTED,
  REFERENCE,
  ReplayInputError,
  SAMPLE,
  replayDir,
  runPrivately,
} from "./genre-replay-files.ts";

interface SavedSong {
  readonly lib: number;
  readonly vid: string | null;
  readonly title: string;
  readonly credit: string;
  readonly album: string | null;
  readonly duration_ms: number;
  readonly year: number | null;
  readonly genre: string | null;
}

/** The Deezer artists proven per song (credited name, id, name) and per first credited artist. */
interface SavedArtists {
  readonly song: Readonly<Record<string, readonly [string | null, number, string, number] | null>>;
  readonly artist: Readonly<Record<string, readonly [number, string]>>;
}

/** Wikidata by Deezer artist id: the artists' genres, and their songs' titles and genres. */
interface SavedWikidata {
  readonly A: Readonly<Record<string, readonly string[]>>;
  readonly W: Readonly<
    Record<string, readonly (readonly [readonly string[], readonly string[]])[]>
  >;
}

/** The key the saved answers hold a song under. */
const savedKey = (song: SavedSong): string =>
  song.vid ?? JSON.stringify([song.title, song.credit, Math.round(song.duration_ms / 2000)]);

await runPrivately(async () => {
  const from = process.argv[2];
  if (from === undefined) throw new ReplayInputError("Name the directory of the saved answers.");
  const dir = replayDir();
  if (existsSync(join(dir, SAMPLE)))
    throw new ReplayInputError(`${SAMPLE} is already frozen: delete it to import again.`);
  const read = <T>(name: string): T => JSON.parse(readFileSync(join(from, name), "utf8")) as T;
  const saved = read<SavedSong[]>("all.json");
  const artists = read<SavedArtists>("dzall.json");
  const wikidata = read<SavedWikidata>("wdall.json");
  /** Per song, what Core's Deezer lookup found: an outcome, then the album's genres. */
  const deezer = read<Record<string, readonly string[]>>("today.json");
  /** Per song, the results of one Apple search. */
  const apple = read<Record<string, readonly unknown[]>>("apgaps.json");

  const reference: Record<string, ReferenceArtist> = {};
  const answers: RecordedAnswer[] = [];
  const answer = (url: string, body: unknown) =>
    answers.push({ request: requestKey(url), status: 200, body });
  const answered = new Set<string>();
  const sample = saved.map((song): SampleSong => {
    const key = savedKey(song);
    const [lead = ""] = splitCredit(song.credit);
    const matched = artists.song[key];
    const [id, name] = matched ? [matched[1], matched[2]] : (artists.artist[lead] ?? [null, lead]);
    if (id !== null)
      reference[id] ??= {
        name,
        genres: wikidata.A[id] ?? [],
        songs: (wikidata.W[id] ?? []).map(([titles, genres]) => ({ titles, genres })),
      };
    const row: SampleSong = {
      library: song.lib,
      videoId: song.vid,
      title: song.title,
      credit: song.credit,
      album: song.album === "" ? null : song.album,
      durationMs: song.duration_ms,
      year: song.year,
      genre: song.genre === "" ? null : song.genre,
      artistId: id === null ? null : String(id),
    };
    if (answered.has(key)) return row;
    answered.add(key);

    // One search was saved per song, close to the app's fallback one. Both of the app's take it.
    const results = apple[key];
    if (results !== undefined)
      for (const query of appleSearchQueries(row)) answer(appleSearchUrl(query), { results });

    const lookup = songLookup({ ...row, artist: row.credit, album: row.album ?? "" });
    const [outcome, ...genres] = deezer[key] ?? [];
    if (lookup === null || outcome === undefined || outcome === "error") return row;
    const search = deezerTrackSearchUrl(lookup);
    if (outcome === "no match") answer(search, { data: [] });
    else if (matched) {
      // The match was kept without its ids: it takes numbers of its own, which no real one has.
      const made = -answered.size;
      const track = {
        id: made,
        title: song.title,
        duration: Math.round(song.duration_ms / 1000),
        artist: { id: matched[1], name: song.credit },
        album: { id: made, title: song.album ?? "" },
      };
      answer(search, { data: [track] });
      answer(deezerAlbumUrl(made), {
        id: made,
        genres: { data: genres.map((genre) => ({ name: genre })) },
      });
    }
    return row;
  });

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, IMPORTED), answers.map((it) => `${JSON.stringify(it)}\n`).join(""));
  writeFileSync(join(dir, REFERENCE), JSON.stringify(reference));
  writeFileSync(join(dir, SAMPLE), JSON.stringify(sample));
  process.stdout.write(
    `${sample.length} songs, ${Object.keys(reference).length} reference artists, ${answers.length} answers\n`,
  );
});
