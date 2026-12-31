/** What a file, stream or play offers to link by (Core's `SongCandidate`) and shows as. */
import {
  albumKey,
  identityKey,
  splitCredit,
  ytSongArtist,
  type SongCandidate,
  type SongCreditSource,
  type YtAlbumSong,
} from "@wave/core";

/** What a song shows: its credit, from its best source (Core's `takesSongCredit`). */
export interface SongCredit {
  readonly source: SongCreditSource;
  readonly title: string;
  /** The artist credit as shown. */
  readonly artist: string;
  readonly album: string | null;
  readonly albumArtist: string | null;
  /** Core's `albumKey` of the album it's on, when known. */
  readonly albumKey: string | null;
  readonly durationMs: number | null;
  readonly artworkHash: string | null;
  readonly artworkUrl: string | null;
  /**
   * The artists the credit names, in credit order; null for a file's, which its
   * `track_artists` name while it's in the Library (`keepLeavingCredits` keeps them as it goes).
   */
  readonly artists: readonly { readonly key: string; readonly name: string }[] | null;
}

/** The artists [names] are, each once, in order. */
const creditArtists = (
  names: readonly string[],
): { readonly key: string; readonly name: string }[] => {
  const seen = new Set<string>();
  return names.flatMap((name) => {
    const key = identityKey(name);
    if (key === "" || seen.has(key)) return [];
    seen.add(key);
    return [{ key, name }];
  });
};

/** A song to link, with what a new song would be credited as. */
export interface SongLink {
  readonly candidate: SongCandidate;
  readonly credit: SongCredit;
}

/** A play's song as a streamed song: its video, recording key and the song as queued. */
export const streamCandidate = (song: YtAlbumSong, recordingKey: string | null): SongLink => ({
  candidate: {
    videoIds: [song.videoId],
    recordingKey,
    title: song.title,
    artist: ytSongArtist(song),
    album: song.album,
    albumArtist: song.artists[0] ?? null,
    durationMs: song.durationMs,
  },
  credit: {
    source: "stream",
    title: song.title,
    artist: ytSongArtist(song),
    album: song.album,
    albumArtist: song.artists[0] ?? null,
    albumKey: song.album === null ? null : albumKey(song.album, song.artists[0] ?? ""),
    durationMs: song.durationMs,
    artworkHash: null,
    artworkUrl: song.artworkUrl,
    artists: creditArtists(song.artists),
  },
});

/** A play's song as its snapshot shows it: what a pulled or deleted song's play kept. */
export const snapshotCandidate = (play: {
  readonly recordingKey: string | null;
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly artworkUrl?: string | null;
  readonly albumKey?: string | null;
  readonly artists?: SongCredit["artists"];
}): SongLink => ({
  candidate: {
    recordingKey: play.recordingKey,
    title: play.title,
    artist: play.artist,
    album: play.album,
    durationMs: play.durationMs,
  },
  credit: {
    source: "play",
    title: play.title,
    artist: play.artist,
    album: play.album,
    albumArtist: null,
    albumKey: play.albumKey ?? null,
    durationMs: play.durationMs,
    artworkHash: null,
    artworkUrl: play.artworkUrl ?? null,
    artists: play.artists ?? creditArtists(splitCredit(play.artist)),
  },
});
