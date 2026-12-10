import type { ArtistRow, SongRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import { identityKey, ytFavoriteWithoutFile, type YtArtistSaved } from "@wave/core";

import { setFavoritesWithoutFile } from "@/library/favorites";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { setYtMusicEnabled } from "@/settings/ytMusic";
import { keepYtArtist } from "@/ytmusic/knownYtArtists";

import { readLibrary as read } from "./libraryRead";

/** How many of the artist's songs YouTube Music adds: songs of the snapshot by other artists. */
const STREAMS = 7;

/** [song] as YouTube Music would list it under [artist]'s name, with a made-up video id. */
const ytSong = (song: SongRow, artist: string, videoId: string): NativeYtSong => ({
  videoId,
  title: song.title,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: song.durationMs,
  artworkUrl: artworkUri(song, "medium") ?? null,
  explicit: false,
});

/**
 * Turns YT Music on and keeps a YouTube Music page for [artist], as if just
 * read, whose songs mix theirs in the Library with ones it lacks: songs of the
 * snapshot by other artists, credited to them and streamed. Popular
 * interleaves the two so In Library leaves gaps in the ranks, and one stream
 * is a favorite without a file, which In Library keeps. No song is invented:
 * the titles are the snapshot's.
 */
export const artistInLibraryFixture = async (artist: ArtistRow): Promise<void> => {
  const own = (await read((store) => store.getArtist(artist.id)))?.songs ?? [];
  const titles = new Set(own.map((song) => song.title.toLowerCase()));
  const others = (await read((store) => store.listSongs)).filter(
    (song) => song.artist !== artist.name && !titles.has(song.title.toLowerCase()),
  );
  // A spread over the Library, not its first songs alphabetically.
  const step = Math.max(1, Math.floor(others.length / STREAMS));
  const streams = others
    .filter((_, index) => index % step === 0)
    .slice(0, STREAMS)
    .map((song) => ytSong(song, artist.name, `canvas-stream-${song.id}`));
  const files = own.map((song) => ytSong(song, artist.name, `canvas-file-${song.id}`));
  // Three of theirs, a stream, one of theirs, a stream, one of theirs, then the rest.
  const popular = [
    ...files.slice(0, 3),
    ...streams.slice(0, 1),
    ...files.slice(3, 4),
    ...streams.slice(1, 2),
    ...files.slice(4, 5),
    ...streams.slice(2),
    ...files.slice(5),
  ];
  const saved: YtArtistSaved<NativeYtSong> = {
    outcome: "found",
    checkedAt: Date.now(),
    browseId: `canvas-${artist.id}`,
    page: {
      name: artist.name,
      artworkUrl: null,
      songs: popular.slice(0, 5),
      songsPlaylistId: null,
      allSongs: popular,
      albums: [],
      singles: [],
    },
  };
  setYtMusicEnabled(true);
  keepYtArtist(identityKey(artist.name), saved);
  const favorite = streams.at(-1);
  if (favorite !== undefined)
    await setFavoritesWithoutFile([ytFavoriteWithoutFile(favorite)], true);
};
