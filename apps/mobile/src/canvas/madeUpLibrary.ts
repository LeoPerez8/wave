/**
 * A made-up Library for the smart playlist canvas scenarios, saved into the page's database as a scan would save them:
 * each with a made-up cover (a data URI) and loudness tags, so nothing asks the network or reads
 * a file for them.
 */
import type { IndexedTrack } from "@wave/client";
import { normalizeTrack, type RawTrack } from "@wave/core";

import { madeUpPicture } from "./madeUpPicture";

/** [count] made-up covers, `[prefix]-0` on, their pictures from the [from]th. */
const madeUpCovers = (prefix: string, count: number, from = 0) =>
  Array.from({ length: count }, (_, index) => ({
    hash: `${prefix}-${index}`,
    path: madeUpPicture(from + index),
    thumbPath: madeUpPicture(from + index),
    palette: {},
  }));

/** A made-up song from its [tags], with the cover [artworkHash]. */
const madeUpTrack = (
  tags: RawTrack,
  artworkHash: string,
  { hasLyrics, explicit }: Pick<IndexedTrack, "hasLyrics" | "explicit">,
): IndexedTrack => ({
  ...normalizeTrack(tags),
  sizeBytes: 4_000_000,
  modifiedAt: 1,
  sampleRate: 44_100,
  bitrateKbps: 256,
  artworkHash,
  hasLyrics,
  // Tagged, so a song played here is never measured: the canvas has no file to read.
  loudness: { trackGainDb: -6, trackPeak: 0.9, albumGainDb: -6, albumPeak: 0.9 },
  explicit,
});

/** A made-up Library: one song for each pair of title words, its artists taking turns. */
export interface MadeUpLibrary {
  /** Its covers' key, one cover per artist. */
  readonly key: string;
  /** The folder its files are in. */
  readonly folder: string;
  readonly artists: readonly string[];
  /** Each title's first word, then its second. */
  readonly first: readonly string[];
  readonly second: readonly string[];
  /** How many albums each artist has. */
  readonly albums: number;
  readonly genre: string;
  readonly releaseDate: string;
  /** The first made-up picture its covers use. */
  readonly pictures?: number;
  /** The song at [place]'s length, in seconds. */
  readonly seconds: (place: number) => number;
  readonly song: (place: number) => Pick<IndexedTrack, "hasLyrics" | "explicit">;
}

/** [library]'s songs and covers, ready for `saveBatch`. */
export const madeUpLibrary = (library: MadeUpLibrary) => {
  const { artists, first, second } = library;
  const covers = madeUpCovers(library.key, artists.length, library.pictures);
  const tracks = first.flatMap((word, row) =>
    second.map((next, column): IndexedTrack => {
      const place = row * second.length + column;
      const by = (place * 5 + row) % artists.length;
      return madeUpTrack(
        {
          path: `/storage/emulated/0/Music/${library.folder}/${place}.m4a`,
          title: `${word} ${next}`,
          artist: artists[by]!,
          album: `${artists[by]!} ${1 + (row % library.albums)}`,
          genre: library.genre,
          year: library.releaseDate.slice(0, 4),
          releaseDate: library.releaseDate,
          trackNumber: String(1 + column),
          durationMs: library.seconds(place) * 1000,
        },
        covers[by]!.hash,
        library.song(place),
      );
    }),
  );
  return { covers, tracks };
};

/**
 * Keeps the made-up songs' lookups off the network, as other scenarios do: lyrics and genre
 * lookups off (a broad tag such as Indie would send each song to the genre pass), and every
 * artist's photo counted as looked up and not found, since the lookup that runs once the launch
 * scan ends would ask for each made-up artist.
 */
export const madeUpSongsLookedUp = async (): Promise<void> => {
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  const { canvasDatabase } = await import("./canvasDatabase");
  canvasDatabase().exec(
    `INSERT OR IGNORE INTO artist_photos (artist_key, outcome, checked_at)
       SELECT key, 'unmatched', ${Date.now()} FROM artists`,
  );
};
