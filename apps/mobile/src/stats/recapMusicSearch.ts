import type { UnsearchedSong, YtAlbumSong } from "@wave/core";

import type { SongRow } from "@wave/client";

export interface RecapMusicSearchResult {
  readonly slide: number;
  readonly trackId: number;
  readonly song: YtAlbumSong | null;
}

/** A completed lookup is playable only on the slide that requested it. */
export const recapSearchedSongForSlide = (
  result: RecapMusicSearchResult | null,
  slide: number,
  trackId: number,
): YtAlbumSong | null =>
  result?.slide === slide && result.trackId === trackId ? result.song : null;

/** A deleted Library song's search data, kept in the same shape as an unsearched entry. */
export const recapUnsearchedSong = (track: SongRow): UnsearchedSong => ({
  title: track.title,
  artists: [track.artist],
  album: track.album || null,
  durationMs: track.durationMs,
  artworkUrl: null,
});

/** A Recap keeps each deleted Library song's lookup, including silence, for its lifetime. */
export const createRecapMusicSearchCache = (
  search: (track: SongRow) => Promise<YtAlbumSong | null>,
) => {
  const answers = new Map<number, Promise<YtAlbumSong | null>>();

  return {
    search(track: SongRow): Promise<YtAlbumSong | null> {
      const cached = answers.get(track.id);
      if (cached !== undefined) return cached;

      const answer = search(track).catch(() => null);
      answers.set(track.id, answer);
      return answer;
    },
  };
};
