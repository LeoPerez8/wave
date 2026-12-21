import { catalogSeedKey, type MagicSession, type YtAlbumSong } from "@wave/core";

import type { SongRadioRead } from "./songRadioReaders.ts";

// The last completed smart playlist, without importing its screens or starting a lookup.
let current: () => readonly YtAlbumSong[] = () => [];

export const shareReleaseCandidates = (
  songs: readonly YtAlbumSong[],
  stillCurrent: () => boolean,
): void => {
  current = () => (stillCurrent() ? songs : []);
};

export const releaseCandidates = (session: Pick<MagicSession, "tasteMembers">) =>
  session.tasteMembers === undefined ? current() : [];

/** A radio's songs its session's family allows, and those of them that aren't videos. */
interface AllowedRadio {
  readonly id: string;
  readonly artists: readonly string[];
  readonly songs: readonly YtAlbumSong[];
  readonly audio: readonly YtAlbumSong[];
}

export const isAudio = (song: YtAlbumSong): boolean => !("video" in song && song.video === true);

/** The songs of the radios [read] has that [allowed] keeps, a song per step (#1448). */
export function* allowedRadioSongs(
  read: readonly SongRadioRead[],
  releases: readonly YtAlbumSong[],
  allowed: (id: string, songArtists: readonly string[]) => boolean,
): Generator<void, AllowedRadio[]> {
  const radios: AllowedRadio[] = [];
  for (const { seed, page } of read) {
    if (page === null) continue;
    const songs: YtAlbumSong[] = [];
    const audio: YtAlbumSong[] = [];
    const names = new Set(seed.artists.map(catalogSeedKey));
    const seen = new Set<string>();
    for (const song of page.songs) {
      yield;
      if (!allowed(seed.id, song.artists)) continue;
      songs.push(song);
      if (!isAudio(song)) continue;
      audio.push(song);
      if (releases.length > 0) {
        seen.add(song.videoId);
        for (const name of song.artists) names.add(catalogSeedKey(name));
      }
    }
    // Keep the actual radio order. Only its artists can add songs to the tail.
    names.delete(null);
    for (const song of releases) {
      yield;
      if (seen.has(song.videoId) || !song.artists.some((name) => names.has(catalogSeedKey(name))))
        continue;
      if (!allowed(seed.id, song.artists)) continue;
      songs.push(song);
      audio.push(song);
    }
    radios.push({ id: seed.id, artists: seed.artists, songs, audio });
  }
  return radios;
}
