/**
 * Remove Downloads on a downloaded playlist or album (#2657): what its menu says it frees, its
 * question, then a song's own Delete on the files that go. What stays is Core's
 * (`downloadsRemoval`), decided at the tap and again once confirmed, so a song starred or added to
 * another playlist while the question was open stays. When either read fails nothing is deleted.
 */
import {
  confirmedRemoval,
  downloadsRemoval,
  removeDownloadsAlert,
  type AlertSpec,
  type AppLanguage,
  type DownloadsList,
  type DownloadsRemoval,
} from "@wave/core";
import type { DownloadedFile, DownloadsOf } from "@wave/client/db/removeDownloads";

import {
  createDeletePlayingSong,
  type DeletePlayingSongPorts,
} from "../nowPlaying/deletePlayingSong.ts";

import type { FilesGone } from "./deleteSongs";

/** The stars as shown now, their writes still in flight included. */
export interface StarsNow {
  readonly ids: ReadonlySet<number>;
  /** The videos of the favorites without a file. */
  readonly videos: ReadonlySet<string>;
}

export interface RemoveDownloadsPorts extends Omit<
  DeletePlayingSongPorts<DownloadedFile>,
  "confirmDelete"
> {
  /** The list's files with their reasons to stay, read from the store now. */
  readonly read: (list: DownloadsOf) => Promise<readonly DownloadedFile[]>;
  readonly stars: () => Promise<StarsNow>;
  readonly online: () => boolean;
  readonly language: () => AppLanguage;
  /** Shows the question, or the message without an action; whether it was confirmed. */
  readonly ask: (alert: AlertSpec) => Promise<boolean>;
  /** Says the songs couldn't be read. */
  readonly failed: (error: unknown) => Promise<void>;
  /** The playing song's track id. */
  readonly playing: () => string | null;
  /** A song's Delete, once confirmed (`deleteConfirmedSongs`): it says which files stayed. */
  readonly deleteSongs: (
    songs: readonly DownloadedFile[],
    options: { readonly filesGone?: FilesGone<DownloadedFile> | undefined },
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
    const trackId = ports.playing();
    const playing = songs.find((song) => String(song.id) === trackId);
    if (trackId === null || playing === undefined) {
      await ports.deleteSongs(songs, {});
      return;
    }
    // The playing song goes on streamed, as when it alone is deleted from Now Playing.
    await createDeletePlayingSong<DownloadedFile>({
      ...ports,
      confirmDelete: (_, options) => ports.deleteSongs(songs, options),
    })({ trackId }, playing);
  };
