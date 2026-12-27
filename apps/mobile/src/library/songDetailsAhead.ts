/**
 * What the Song Details card shows, read as the song's menu opens (#2876), so a tap on the entry
 * finds it here. The genre of a song with none stored is worked out after that, on free turns, from
 * what ships with Wave and what the phone has: the card never waits for it, and one that isn't ready
 * shows the next time the card opens. Nothing is asked online or stored.
 */
import { joinArtists, releaseAnswerKey, type SongDetailGenre } from "@wave/core";
import { lastFmOf } from "@wave/client/genreClassifier";
import type { DetailedSong, ListedSong, SongDetailsRead } from "@wave/client/songDetails";

import { lookedUpProfileOf } from "@/home/artistGenres";
import { freeTurn } from "@/lib/backgroundWork";
import { appLog } from "@/log/appLog";

import { LibraryStore } from "./LibraryStore";
import { releaseAnswers } from "./releaseAnswers";
import { appRuntime } from "./runtime";

/** What a card draws of its song: the read, null when it failed or is late, and its genres. */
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

/**
 * The longest a tap waits for the read, in ms: about as long as a tap's answer still feels at once.
 * The menu's opening started the read, so only a tap within the menu's first frames, or a busy
 * phone, gets here; the card then opens without what the read says.
 */
const LONGEST_WAIT_MS = 100;

/** The song whose menu opened last. */
let latest: Ahead | null = null;

/** Share the menu's pending read without taking it away from Song Details. */
export const preparedFileSize = async (trackId: number): Promise<number | undefined> => {
  if (latest?.key !== keyOf({ trackId })) return undefined;
  return (await latest.read)?.file?.sizeBytes;
};

/** The song [listed] without a file, with the Library's [track] it is by now. */
export const listedDetails = (
  listed: ListedSong,
  track: { readonly id: number } | null | undefined,
): DetailedSong => ({ song: listed, ...(track != null && { trackId: track.id }) });

const keyOf = ({ trackId, song }: DetailedSong): string => {
  const track = `track:${trackId}`;
  if (song === undefined) return track;
  const { videoId, title, artists } = song;
  return videoId === undefined
    ? `${track} listed:${releaseAnswerKey({ title, artist: joinArtists(artists) })}`
    : `${track} video:${videoId}`;
};

/** The kinds of error in [cause], outermost first: their messages can hold the song's names. */
const errorKinds = (cause: unknown): string =>
  cause instanceof Error
    ? [cause.name, ...(cause.cause === undefined ? [] : [errorKinds(cause.cause)])].join(", ")
    : typeof cause;

const readDetails = (song: DetailedSong): Promise<SongDetailsRead | null> =>
  appRuntime
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    .runPromise(LibraryStore.use((store) => store.songDetails(song)))
    .catch((cause: unknown) => {
      appLog("warn", "WaveLibrary", `Couldn't read a song's details: ${errorKinds(cause)}`);
      return null;
    });

/**
 * Reads the kept answer of [song]'s release date, for the card to have its date at hand: under the
 * credit a listed song has there, its file's or not, as the card looks it up.
 */
const warmReleaseDate = async (song: DetailedSong, read: SongDetailsRead | null): Promise<void> => {
  const listed =
    song.song !== undefined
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

/**
 * Starts the reads of [song]'s card: called as a menu with Song Details opens. Resolves once all it
 * works out is at hand, or given up; it never fails.
 */
export const prepareSongDetails = (song: DetailedSong): Promise<void> => {
  const key = keyOf(song);
  const ahead: Ahead = {
    key,
    read: readDetails(song),
    answer: undefined,
    likely: latest?.key === key ? latest.likely : [],
    taken: false,
  };
  latest = ahead;
  return (
    ahead.read
      .then(async (read) => {
        ahead.answer = read;
        await Promise.all([warmReleaseDate(song, read), workOutGenres(ahead, read)]);
      })
      // Without a genre the card has one line less.
      .catch(() => undefined)
  );
};

/**
 * What [song]'s card draws, at once when its menu's read has answered; else once it has, or with
 * what is ready after `LONGEST_WAIT_MS`. The genre being worked out is never waited for.
 */
export const takeSongDetails = (
  song: DetailedSong,
): KnownSongDetails | Promise<KnownSongDetails> => {
  if (latest === null || latest.key !== keyOf(song) || latest.taken) void prepareSongDetails(song);
  const ahead = latest!;
  ahead.taken = true;
  const known = (read: SongDetailsRead | null): KnownSongDetails => ({
    read,
    genres: read !== null && read.genres.length > 0 ? read.genres : ahead.likely,
  });
  if (ahead.answer !== undefined) return known(ahead.answer);
  return new Promise((resolve) => {
    const late = setTimeout(() => resolve(known(null)), LONGEST_WAIT_MS);
    void ahead.read.then((read) => {
      clearTimeout(late);
      resolve(known(read));
    });
  });
};
