import {
  confirmSongDeletion,
  confirmSongRemoval,
  songDeletionFailure,
  type SongDeleteFailureReason,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { currentLocalisation } from "@/localisation/localisation";
import { WaveAccount } from "@/native/waveAccount";
import { confirmAction, showMessage } from "@/overlay/alert";
import { Queue } from "@/playback/Queue";

import { currentFavoriteIds, starsLeftLibrary } from "./favorites";
import { deleteFilesOrFailed } from "./fileDeletions";
import { libraryEdited } from "./LibraryScan";
import { LibraryStore } from "./LibraryStore";

import { appRuntime } from "./runtime";

/** What deleting a song needs to know about it (any `SongRow` will do). */
export interface DeletableSong {
  readonly id: number;
  readonly path: string;
  readonly title: string;
}

/** What `deleteSongs` did: the songs whose files are gone, and those it couldn't delete. */
interface SongsDeleted<S extends DeletableSong> {
  readonly deleted: readonly S[];
  readonly failed: readonly { readonly song: S; readonly reason: SongDeleteFailureReason }[];
}

/**
 * Runs with the songs whose files are gone, and is awaited, before they leave
 * the Library and the queue (Now Playing's Download streams the playing one
 * on there). Its failure doesn't stop them leaving.
 */
export type FilesGone<S> = (deleted: readonly S[]) => Promise<void>;

/**
 * Deletes the songs' audio files (and sidecar `.lrc` files) from the phone,
 * without asking. The songs whose files are gone leave the library and,
 * signed in, the Wave account (`leaveLibrary`), once [filesGone] is done.
 * Songs whose files couldn't be deleted stay as they were.
 */
const deleteSongs = <S extends DeletableSong>(
  songs: readonly S[],
  { filesGone }: { readonly filesGone?: FilesGone<S> | undefined } = {},
): Promise<SongsDeleted<S>> =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      const outcomes = yield* deleteFilesOrFailed(
        songs.map((song) => song.path),
        null,
      );
      const deleted: S[] = [];
      const failed: { song: S; reason: SongDeleteFailureReason }[] = [];
      songs.forEach((song, i) => {
        const outcome = outcomes[i] ?? "failed";
        if (outcome === "deleted") deleted.push(song);
        else failed.push({ song, reason: outcome });
      });
      if (deleted.length === 0) return { deleted, failed };

      if (filesGone !== undefined) {
        yield* Effect.ignore(Effect.tryPromise(() => filesGone(deleted)));
      }
      yield* leaveLibrary(deleted.map((song) => song.id));
      return { deleted, failed };
    }),
  );

/**
 * Takes the songs [ids] out of the Library and, signed in, out of the Wave
 * account: the queue loses them (the playing one moves on to the next); they
 * stay in their playlists and in Favorites as songs without a file; their
 * play history stays.
 */
export const leaveLibrary = (ids: readonly number[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const queue = yield* Queue;
    // Stars and playlist entries stay, as songs without a file; history stays.
    // Pruning can also change the artists of surviving collaborations.
    yield* store.removeSongs(ids).pipe(Effect.ensuring(Effect.sync(() => libraryEdited())));
    void starsLeftLibrary(ids);
    yield* queue.dispatch({ type: "removeTracks", trackIds: ids.map(String) });
  });

/** Whether the phone is signed in to a Wave account, which deleted songs leave too. */
const signedIn = (): Promise<boolean> =>
  WaveAccount.session().then(
    (session) => session.status === "signedIn",
    () => false,
  );

/** Whether any of the songs [ids] is in a playlist, where deleting it leaves an entry; false when that can't be read. */
const inPlaylists = (ids: readonly number[]): Promise<boolean> =>
  appRuntime
    .runPromise(Effect.flatMap(LibraryStore, (store) => store.inPlaylists(ids)))
    .catch(() => false);

/** Whether any of the songs [ids] is starred, where it stays when it leaves the Library; false when that can't be read. */
const inFavorites = (ids: readonly number[]): Promise<boolean> =>
  currentFavoriteIds().then(
    (starred) => ids.some((id) => starred.has(id)),
    () => false,
  );

/**
 * Asks first ("Remove "Song" from your Library?", saying they stay in
 * Favorites when one is starred), then takes missing songs
 * (no file on this phone) out of the Library and the Wave account. [onConfirm]
 * runs once the user confirms (the selection bar ends selection mode there).
 */
export const confirmRemoveSongs = async (
  songs: readonly { readonly id: number; readonly title: string }[],
  { onConfirm }: { readonly onConfirm?: (() => void) | undefined } = {},
): Promise<void> => {
  if (songs.length === 0) return;
  const starred = await inFavorites(songs.map((song) => song.id));
  const { strings } = currentLocalisation();
  if (!(await confirmAction(confirmSongRemoval(songs, { inFavorites: starred }, strings)))) return;
  onConfirm?.();
  try {
    await appRuntime.runPromise(leaveLibrary(songs.map((song) => song.id)));
  } catch (cause) {
    await showMessage(
      strings.songDeletion.couldntRemoveSongs,
      cause instanceof Error ? cause.message : String(cause),
    );
  }
};

/**
 * Asks first ("Delete "Song"?", "Delete 12 songs?", saying they stay in their
 * playlists and Favorites when one is in a playlist or starred), then deletes the songs
 * (`deleteSongs`) and says how many couldn't be deleted, in one error.
 * [onConfirm] runs once the user confirms, before the files go (the selection
 * bar ends selection mode there, so Cancel keeps it); [filesGone] once the
 * files are gone, before the songs leave the Library (`deleteSongs`).
 * Resolves with the songs deleted: none when cancelled.
 */
export const confirmDeleteSongs = async <S extends DeletableSong>(
  songs: readonly S[],
  {
    onConfirm,
    filesGone,
  }: {
    readonly onConfirm?: (() => void) | undefined;
    readonly filesGone?: FilesGone<S> | undefined;
  } = {},
): Promise<readonly S[]> => {
  if (songs.length === 0) return [];
  const ids = songs.map((song) => song.id);
  const [signedInNow, inPlaylistsNow, inFavoritesNow] = await Promise.all([
    signedIn(),
    inPlaylists(ids),
    inFavorites(ids),
  ]);
  const { strings } = currentLocalisation();
  const confirmation = confirmSongDeletion(
    songs,
    { signedIn: signedInNow, inPlaylists: inPlaylistsNow, inFavorites: inFavoritesNow },
    strings,
  );
  if (!(await confirmAction(confirmation))) return [];
  onConfirm?.();
  return deleteConfirmedSongs(songs, { filesGone });
};

/**
 * Deletes songs whose deletion was confirmed (`confirmDeleteSongs`, and Remove Downloads after
 * its own question), then says how many couldn't be deleted, in one error. Resolves with the
 * songs deleted.
 */
export const deleteConfirmedSongs = async <S extends DeletableSong>(
  songs: readonly S[],
  { filesGone }: { readonly filesGone?: FilesGone<S> | undefined } = {},
): Promise<readonly S[]> => {
  const { strings } = currentLocalisation();
  try {
    const { deleted, failed } = await deleteSongs(songs, { filesGone });
    const error = songDeletionFailure(
      failed.map(({ song, reason }) => ({ title: song.title, reason })),
      songs.length,
      strings,
    );
    if (error !== null) await showMessage(error.title, error.message);
    return deleted;
  } catch (cause) {
    // The files went, but the library or the queue couldn't catch up; a rescan will.
    await showMessage(
      strings.songDeletion.couldntUpdateLibrary,
      cause instanceof Error ? cause.message : String(cause),
    );
    return [];
  }
};
