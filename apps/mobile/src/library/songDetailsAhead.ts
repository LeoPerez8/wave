/**
 * What the Song Details card shows, read as the song's menu opens (#2876), so a tap on the entry
 * finds it here. The genre of a song with none stored is worked out after that, on free turns, from
 * what ships with Wave and what the phone has: the card never waits for it, and one that isn't ready
 * shows the next time the card opens. Nothing is asked online or stored.
 */
import { joinArtists, releaseAnswerKey, type SongDetailGenre } from "@wave/core";
import { lastFmOf, type DetailedSong, type SongDetailsRead } from "@wave/client/songDetails";

import { lookedUpProfileOf } from "@/home/artistGenres";
import { freeTurn } from "@/lib/backgroundWork";

import { LibraryStore } from "./LibraryStore";
import { releaseAnswers } from "./releaseAnswers";
import { appRuntime } from "./runtime";

/** What a card draws of its song: the read, null when it failed, and its genres. */
export interface KnownSongDetails {
  readonly read: SongDetailsRead | null;
  readonly genres: readonly SongDetailGenre[];
}

interface Ahead {
  readonly key: string;
  readonly read: Promise<SongDetailsRead | null>;
  /** The [read]'s answer; undefined until it has one. */
  answer: SongDetailsRead | null | undefined;
  /** The genres worked out for a song without one. */
  likely: readonly SongDetailGenre[];
  /** A card has opened with it: the next one reads again. */
  taken: boolean;
}

/** The song whose menu opened last. */
let latest: Ahead | null = null;

/** The song [listed] without a file, or the Library's [track] it is by now. */
export const listedDetails = (
  listed: Extract<DetailedSong, { song: unknown }>["song"],
  track: { readonly id: number } | null | undefined,
): DetailedSong => (track == null ? { song: listed } : { trackId: track.id });

const keyOf = (song: DetailedSong): string => {
  if ("trackId" in song) return `track:${song.trackId}`;
  const { videoId, title, artists } = song.song;
  return videoId === undefined
    ? `listed:${releaseAnswerKey({ title, artist: joinArtists(artists) })}`
    : `video:${videoId}`;
};

const readDetails = (song: DetailedSong): Promise<SongDetailsRead | null> =>
  appRuntime
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    .runPromise(LibraryStore.use((store) => store.songDetails(song)))
    .catch(() => null);

/** Reads the kept answer of [song]'s release date, for the card to have its date at hand. */
const warmReleaseDate = async (song: DetailedSong, read: SongDetailsRead | null): Promise<void> => {
  const listed =
    "song" in song
      ? { title: song.song.title, artist: joinArtists(song.song.artists) }
      : read?.copy && { title: read.copy.recording.title, artist: read.copy.recording.credit };
  if (listed) await releaseAnswers.warm([releaseAnswerKey(listed)], () => true);
};

/** Works out the genre of [ahead]'s song when [read] has none, for the card to have at hand. */
const workOutGenres = async (ahead: Ahead, read: SongDetailsRead | null): Promise<void> => {
  if (read === null || read.copy === null || read.genres.length > 0) return;
  const { recording, year } = read.copy;
  await freeTurn("Song Details");
  if (latest?.key !== ahead.key) return;
  const lastFm = await lastFmOf(recording, year);
  await freeTurn("Song Details");
  if (latest?.key !== ahead.key) return;
  const likely = await appRuntime.runPromise(
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    LibraryStore.use((store) => store.likelyGenres(recording, lastFm, lookedUpProfileOf)),
  );
  if (latest?.key === ahead.key) latest.likely = likely;
};

/** Starts the reads of [song]'s card: called as a menu with Song Details opens. */
export const prepareSongDetails = (song: DetailedSong): void => {
  const key = keyOf(song);
  const ahead: Ahead = {
    key,
    read: readDetails(song),
    answer: undefined,
    likely: latest?.key === key ? latest.likely : [],
    taken: false,
  };
  latest = ahead;
  void ahead.read
    .then((read) => {
      ahead.answer = read;
      return Promise.all([warmReleaseDate(song, read), workOutGenres(ahead, read)]);
    })
    // Without a genre the card has one line less.
    .catch(() => undefined);
};

/**
 * What [song]'s card draws, at once when its menu's reads have answered; else once they have, which
 * is milliseconds away. The genre being worked out is never waited for.
 */
export const takeSongDetails = (
  song: DetailedSong,
): KnownSongDetails | Promise<KnownSongDetails> => {
  if (latest === null || latest.key !== keyOf(song) || latest.taken) prepareSongDetails(song);
  const ahead = latest!;
  ahead.taken = true;
  const known = (read: SongDetailsRead | null): KnownSongDetails => ({
    read,
    genres: read !== null && read.genres.length > 0 ? read.genres : ahead.likely,
  });
  return ahead.answer === undefined ? ahead.read.then(known) : known(ahead.answer);
};
