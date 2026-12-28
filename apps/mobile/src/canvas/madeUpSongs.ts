/**
 * Made-up songs saved into the page's database as a scan would save them. Covers are data URIs, and
 * each song has the genre, lyrics and date the app would look up, so nothing asks the network
 * about them. Nothing reaches the snapshot file.
 */
import type { IndexedTrack } from "@wave/client";

import { readLibrary } from "./libraryRead";

export interface MadeUpSong {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  /** None for a song without a genre tag. */
  readonly genre?: string;
  /** When it came out; 2019 unless said. */
  readonly year?: number;
  readonly trackNumber: number;
  readonly durationMs: number;
  readonly explicit?: boolean;
}

const SLICE = 100;

export const madeUpSongPath = (folder: string, place: number) =>
  `/storage/emulated/0/Music/${folder}/${place}.m4a`;

/** Saves [songs] in the made-up [folder], each artist with a cover of their own. */
export const saveMadeUpSongs = async (
  folder: string,
  songs: readonly MadeUpSong[],
): Promise<void> => {
  const { normalizeTrack } = await import("@wave/core");
  const { madeUpPicture } = await import("./madeUpPicture");
  const artists = [...new Set(songs.map((song) => song.artist))];
  const covers = artists.map((_, index) => ({
    hash: `canvas-${folder}-${index}`,
    path: madeUpPicture(index),
    thumbPath: madeUpPicture(index),
    palette: {},
  }));
  const tracks = songs.map(
    ({ trackNumber, explicit = false, genre, year = 2019, ...song }, place): IndexedTrack => ({
      ...normalizeTrack({
        ...song,
        ...(genre === undefined ? {} : { genre }),
        path: madeUpSongPath(folder, place),
        year: String(year),
        releaseDate: `${year}-05-21`,
        trackNumber: String(trackNumber),
      }),
      sizeBytes: 4_000_000,
      modifiedAt: 1,
      sampleRate: 44_100,
      bitrateKbps: 256,
      artworkHash: covers[artists.indexOf(song.artist)]!.hash,
      hasLyrics: true,
      // Tagged, so a song played here is never measured: the canvas has no file to read.
      loudness: { trackGainDb: -6, trackPeak: 0.9, albumGainDb: -6, albumPeak: 0.9 },
      explicit: explicit ? "explicit" : "clean",
    }),
  );
  // In slices, as a scan saves them: a statement for a thousand songs has too many values.
  for (let at = 0; at < tracks.length; at += SLICE)
    await readLibrary((store) =>
      store.saveBatch(tracks.slice(at, at + SLICE), at === 0 ? covers : []),
    );
};

/** Opens the page of the genre named [name]. */
export const openMadeUpGenre = async (name: string): Promise<void> => {
  const genre = (await readLibrary((store) => store.listGenres)).find((row) => row.name === name);
  if (genre === undefined) throw new Error("Genre scenario: its songs were not saved");
  const { openGenre } = await import("@/library/routes");
  openGenre(genre.id, genre);
};

/** The Library's screens read their songs again. */
export const madeUpSongsChanged = async (): Promise<void> => {
  const { publishLibraryChange } = await import("@/library/libraryChanges");
  publishLibraryChange({ kind: "tracks" });
};
