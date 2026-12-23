/**
 * Remove Downloads on a downloaded playlist or album (#2657): what its menu says it frees, its
 * question, then a song's own Delete on the files that go. What stays is Core's
 * (`downloadsRemoval`), decided at the tap and again once confirmed, so a song starred or added to
 * another playlist while the question was open stays. When either read fails nothing is deleted.
 * With YT Music on, the queue goes on as it was, the songs whose files went as their streams.
 */
import {
  confirmedRemoval,
  downloadsRemoval,
  removeDownloadsAlert,
  streamedAfterDelete,
  type AlertSpec,
  type AppLanguage,
  type DownloadsList,
  type DownloadsRemoval,
  type LeavingSong,
} from "@wave/core";
import type { DownloadedFile, DownloadsOf } from "@wave/client/db/removeDownloads";

import type { StreamedInstead } from "../playback/actions";
import type { FilesGone } from "./deleteSongs";

/** The stars as shown now, their writes still in flight included. */
export interface StarsNow {
  readonly ids: ReadonlySet<number>;
  /** The videos of the favorites without a file. */
  readonly videos: ReadonlySet<string>;
}

export interface RemoveDownloadsPorts {
  /** The list's files with their reasons to stay, read from the store now. */
  readonly read: (list: DownloadsOf) => Promise<readonly DownloadedFile[]>;
  readonly stars: () => Promise<StarsNow>;
  readonly online: () => boolean;
  readonly ytMusicOn: () => boolean;
  readonly language: () => AppLanguage;
  /** Shows the question, or the message without an action; whether it was confirmed. */
  readonly ask: (alert: AlertSpec) => Promise<boolean>;
  /** Says the songs couldn't be read. */
  readonly failed: (error: unknown) => Promise<void>;
  /** The track ids in the queue now, History's too. */
  readonly queued: () => ReadonlySet<string>;
  /** Each of the songs [ids] as it leaves the Library, by id. */
  readonly leaving: (ids: readonly number[]) => Promise<ReadonlyMap<number, LeavingSong>>;
  /** The queue's entries of [songs] go on as their streams in place (`streamQueuedInstead`). */
  readonly streamQueued: (songs: readonly StreamedInstead[]) => Promise<void>;
  /** A song's Delete, once confirmed (`deleteConfirmedSongs`): it says which files stayed. */
  readonly deleteSongs: (
    songs: readonly DownloadedFile[],
    options: { readonly filesGone: FilesGone<DownloadedFile> },
  ) => Promise<unknown>;
}

/** What removing [list]'s downloads would do now. A star that can't be read keeps its song. */
export const readRemoval = async (
  list: DownloadsOf,
  { read, stars }: Pick<RemoveDownloadsPorts, "read" | "stars">,
): Promise<DownloadsRemoval<DownloadedFile>> => {
  const [songs, starred] = await Promise.all([read(list), stars().catch(() => null)]);
  const starOf = ({ id, videoId, starred: saved }: DownloadedFile): boolean | null => {
    if (saved === true) return true;
    if (starred === null) return null;
    return starred.ids.has(id) || (videoId !== null && starred.videos.has(videoId)) ? true : saved;
  };
  return downloadsRemoval(songs.map((song) => ({ ...song, starred: starOf(song) })));
};

/**
 * The queued songs of [gone], whose files went, go on streamed, read only now so a song change
 * meanwhile doesn't matter. With YT Music off none does, and the delete takes them all out.
 */
const streamQueuedOf = async (
  gone: readonly DownloadedFile[],
  ports: RemoveDownloadsPorts,
): Promise<void> => {
  const ytMusicOn = ports.ytMusicOn();
  const queued = ports.queued();
  const files = gone.filter(({ id }) => queued.has(String(id)));
  if (!ytMusicOn || files.length === 0) return;
  const leaving = await ports.leaving(files.map(({ id }) => id));
  const streams = files.flatMap(({ id, videoId }) => {
    const trackId = String(id);
    const song = leaving.get(id);
    if (song === undefined) return [];
    // The video that let its file go, which may be known only through its song's other names.
    const streamed = streamedAfterDelete(trackId, { ...song, id, videoId }, { ytMusicOn });
    return streamed === null ? [] : [{ trackId, song: streamed }];
  });
  if (streams.length > 0) await ports.streamQueued(streams);
};

/** Remove Downloads, for the files of [list], shown as a [kind]. */
export const createRemoveDownloads =
  (ports: RemoveDownloadsPorts) =>
  async (list: DownloadsOf, kind: DownloadsList): Promise<void> => {
    const removalNow = () =>
      readRemoval(list, ports).catch(async (error: unknown) => {
        await ports.failed(error);
        return null;
      });
    const say = (removal: DownloadsRemoval) =>
      ports.ask(
        removeDownloadsAlert(
          removal,
          { list: kind, online: ports.online(), ytMusic: ports.ytMusicOn() },
          ports.language(),
        ),
      );
    const asked = await removalNow();
    if (asked === null || !(await say(asked)) || asked.goes.length === 0) return;

    const now = await removalNow();
    if (now === null) return;
    const songs = confirmedRemoval(asked, now);
    if (songs.length === 0) {
      await say({ ...now, goes: [], bytes: 0 });
      return;
    }
    await ports.deleteSongs(songs, { filesGone: (gone) => streamQueuedOf(gone, ports) });
  };
