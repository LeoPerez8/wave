import { formatDate } from "./formatting.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { importedPlaylistName, importNameClash, keepBothName } from "./m3u.ts";
import { isMagicQueue, magicSeedTitle, type MagicSession } from "./magicQueue.ts";
import { readUnsearchedTrackId, type PlaylistSong } from "./playlistEntries.ts";
import { currentEntry, upNext, type QueueState } from "./queue.ts";
import { parseTrackId, type YtSong } from "./ytMusic.ts";

/**
 * Queue track ids as the songs a playlist holds, in order. A Library song is
 * kept by id, a streamed one as a YT Music entry with the details [streamed]
 * knows (left out when it knows none), an unsearched one as is.
 */
export const queuedPlaylistSongs = <S extends YtSong>(
  trackIds: readonly string[],
  streamed: (trackId: string) => S | null,
): readonly PlaylistSong<S>[] =>
  trackIds.flatMap((trackId): PlaylistSong<S>[] => {
    const ref = parseTrackId(trackId);
    if (ref?.kind === "library") return [{ source: "library", trackId: ref.id }];
    if (ref?.kind === "yt") {
      const song = streamed(trackId);
      return song === null ? [] : [{ source: "stream", song }];
    }
    const unsearched = readUnsearchedTrackId(trackId);
    return unsearched === null ? [] : [{ source: "unsearched", song: unsearched }];
  });

export interface QueuePlaylistOptions<S extends YtSong> {
  readonly queue: QueueState;
  /** The last Magic Queue session, whether or not [queue] is still its queue. */
  readonly session: Pick<MagicSession, "id" | "seed" | "plainPlay"> | null;
  /** A streamed song's details by queue track id, null when unknown. */
  readonly streamed: (trackId: string) => S | null;
  /** The names of the playlists there are. */
  readonly names: readonly string[];
  readonly date: Date;
  readonly language: AppLanguage;
}

/**
 * The playlist a queue is saved as (Save as Playlist on the playing song's
 * card, spec #2629): the playing song and Up Next in order, each song once.
 * It's named "Magic Queue · <seed>" over a Magic Queue and "Queue · <day
 * month>" over any other, a Related one (`MagicSession.plainPlay`) included,
 * numbered when a playlist has the name. A Jam is saved by `jamPlaylist`.
 */
export const queuePlaylist = <S extends YtSong>({
  queue,
  session,
  streamed,
  names,
  date,
  language,
}: QueuePlaylistOptions<S>): {
  readonly name: string;
  readonly songs: readonly PlaylistSong<S>[];
} => {
  const text = catalogueOf(language).playbackText;
  const seed =
    session !== null && session.plainPlay !== true && isMagicQueue(session, queue)
      ? magicSeedTitle(session.seed, catalogueOf(language))
      : null;
  const name = importedPlaylistName(
    seed === null
      ? text.queuePlaylistName(date.getDate(), formatDate(language, date, { month: "long" }))
      : text.magicQueuePlaylistName(seed),
  );
  const current = currentEntry(queue);
  const entries = current === null ? [] : [current, ...upNext(queue)];
  return {
    name:
      importNameClash(
        name,
        names.map((taken) => ({ name: taken })),
      ) === undefined
        ? name
        : keepBothName(name, names),
    songs: queuedPlaylistSongs([...new Set(entries.map((entry) => entry.trackId))], streamed),
  };
};
