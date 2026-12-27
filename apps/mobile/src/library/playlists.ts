import {
  CENTRE_FRAMING,
  framingSquare,
  framingText,
  readFraming,
  sortKey,
  type ImageFraming,
  type ImageSize,
  type PlaylistPlace,
  type PlaylistPresence,
  type PlaylistSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { Image } from "react-native";

import { artworkUri } from "@wave/client/artworkUri";
import { makeExternalStore } from "@wave/client/externalStore";
import { currentLocalisation } from "@/localisation/localisation";
import { WaveNative, type PlaylistPhoto } from "@/native/waveNative";

import { showError } from "@/overlay/alert";
import { offerUndo } from "@/overlay/undoToast";
import { markQueuedPlaylistItems } from "@/playback/actions";

import { countNotified } from "@wave/client/db/playlistWork";
import { LibraryStore, type LibraryStoreError } from "./LibraryStore";
import { type PlaylistAddResult, type PlaylistRow } from "@wave/client";
import type { PlaylistReplacement } from "@wave/client/db/playlists";
import type { PlaylistsDeletion } from "@wave/client/db/playlistDeletion";
import { publishLibraryChange } from "./libraryChanges";
import { dropGonePins } from "./playlistOrder";
import { appRuntime } from "./runtime";

/** Bumped after every playlist edit, for what follows it (`onPlaylistsEdited`). */
const playlistsVersion = makeExternalStore(0);

/** Calls [listener] after every playlist edit; returns how to stop. */
export const onPlaylistsEdited = (listener: () => void): (() => void) =>
  playlistsVersion.subscribe(listener);

/**
 * The playlists changed (an edit here, or the Wave account sent some):
 * playlist queries re-run, and the remembered list is read again now, so the
 * next card that lists them doesn't wait for it. [playlistIds]: the playlists
 * changed, when known; queries over other playlists stay as they are.
 * [burst]: one of a stream of additions (an import filling a playlist), which
 * screens take at their own pace (Core's `LibraryChange.burst`); the list
 * isn't read ahead for each, and no playlist was deleted.
 */
export const playlistsChanged = (playlistIds?: readonly number[], burst = false): void => {
  countNotified(playlistIds);
  playlistsVersion.update((version) => version + 1);
  publishLibraryChange({
    kind: "playlists",
    ...(playlistIds === undefined ? {} : { ids: playlistIds }),
    ...(burst ? { burst } : {}),
  });
  if (burst) return;
  appRuntime.runPromise(listPlaylistsRemembered).catch(() => {});
  // A deleted playlist's image goes with it.
  tidyPlaylistImages();
};

/**
 * Runs a playlist edit, then announces it (for [playlistId] alone, when it
 * edits one playlist or a known few; as a burst with [burst]).
 */
const edit = <A>(
  run: (store: LibraryStore["Service"]) => Effect.Effect<A, LibraryStoreError>,
  playlistId?: number | readonly number[],
  burst = false,
): Promise<A> => {
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const edited = LibraryStore.use(run);
  return appRuntime
    .runPromise(edited)
    .finally(() =>
      playlistsChanged(typeof playlistId === "number" ? [playlistId] : playlistId, burst),
    );
};

/** The playlists deleted whose toast still offers Undo: their images, pins and held deletes wait. */
const undoable = new Set<number>();

/** The playlists as last read, and the `playlistsVersion` they were read at. */
let remembered: { readonly version: number; readonly rows: readonly PlaylistRow[] } | undefined;

/**
 * Lists the playlists and remembers them, so cards that list them (Add to
 * Playlist) or check names against them (the name prompt) open at once.
 */
export const listPlaylistsRemembered: Effect.Effect<
  readonly PlaylistRow[],
  LibraryStoreError,
  LibraryStore
> = Effect.gen(function* () {
  // Read before the query: an edit landing meanwhile leaves these rows out of date.
  const version = playlistsVersion.get();
  const store = yield* LibraryStore;
  const rows = yield* store.listPlaylists;
  remembered = { version, rows };
  // A deleted playlist's pin goes with it; a read an edit made stale leaves that to the next.
  if (version === playlistsVersion.get()) dropGonePins(rows, undoable);
  return rows;
});

/**
 * Reads the playlists once at app start, so the first New Playlist prompt or
 * Add to Playlist card of the session opens at once too, and finishes the
 * deletes Wave closed on (`finishDeletes`). Safe to call repeatedly.
 */
export const primePlaylists = (): void => {
  void finishDeletes();
  if (knownPlaylists() === undefined) {
    appRuntime.runPromise(listPlaylistsRemembered).catch(() => {});
  }
};

/** The playlists, as remembered when no edit has happened since; undefined otherwise. */
export const knownPlaylists = (): readonly PlaylistRow[] | undefined =>
  remembered?.version === playlistsVersion.get() ? remembered.rows : undefined;

/** The playlists: remembered ones at once, else read now. */
export const currentPlaylists = (): Promise<readonly PlaylistRow[]> => {
  const known = knownPlaylists();
  return known === undefined
    ? appRuntime.runPromise(listPlaylistsRemembered)
    : Promise.resolve(known);
};

/** Every playlist's name, for checking a new name with Core's `checkPlaylistName`. */
export const playlistNames = (): Promise<readonly string[]> =>
  currentPlaylists().then((playlists) => playlists.map((playlist) => playlist.name));

/** Library tracks [trackIds] as songs a playlist holds (Core's `PlaylistSong`). */
export const libraryPlaylistSongs = (trackIds: readonly number[]): PlaylistSong[] =>
  trackIds.map((trackId) => ({ source: "library", trackId }));

/**
 * Creates a playlist holding [songs] in that order: Library tracks and YT
 * Music songs the Library doesn't have (streamed until it does), a song given
 * twice going in once.
 */
export const createPlaylist = (
  name: string,
  songs: readonly PlaylistSong[] = [],
): Promise<PlaylistAddResult> => edit((store) => store.createPlaylist(name, songs));

export const hidePlaylistTimelineAction = (
  playlistId: number,
  actionId: string,
  accountId: string,
): Promise<void> =>
  edit((store) => store.hidePlaylistTimelineAction(playlistId, actionId, accountId), playlistId);
export const unhidePlaylistTimelineAction = (
  playlistId: number,
  actionId: string,
  accountId: string,
): Promise<void> =>
  edit((store) => store.unhidePlaylistTimelineAction(playlistId, actionId, accountId), playlistId);
export const recoverPlaylistTimeline = (
  playlistId: number,
  actionId: string,
  side: "before" | "after",
  selectedIds: readonly string[],
  expectedIds: readonly string[],
): Promise<boolean> =>
  edit(
    (store) =>
      store.recoverPlaylistTimelineSongs(playlistId, actionId, side, selectedIds, expectedIds),
    playlistId,
  );
export const savePlaylistTimelineCopy = (
  playlistId: number,
  actionId: string,
  side: "before" | "after",
  name: string,
): Promise<PlaylistAddResult> =>
  edit((store) => store.createPlaylistFromTimelineVersion(playlistId, actionId, side, name));

/** A playlist just created empty, as Library › Playlists will list it: for its screen's first frame. */
export const emptyPlaylistRow = (id: number, name: string): PlaylistRow => ({
  id,
  name,
  sort: sortKey(name),
  createdAt: Date.now(),
  lastEntryAddedAt: null,
  trackCount: 0,
  durationMs: 0,
  unavailableCount: 0,
  unknownLengthCount: 0,
  thumbPaths: [],
  artworkPaths: [],
  hasImage: false,
});

export const renamePlaylist = (id: number, name: string): Promise<void> =>
  edit((store) => store.renamePlaylist(id, name), id);

/** The deleted playlists Undo can still bring back. */
export const undoablePlaylists = (): ReadonlySet<number> => undoable;

/**
 * Finishes the deletes no toast offers to undo any more: a collaborative playlist's held one
 * becomes a delete the next sync sends, and the deleted playlists' images go. At app start those
 * are the ones Wave closed on. One that fails is tried again at the next.
 */
const finishDeletes = async (): Promise<void> => {
  const confirmed = await appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.confirmHeldDeletes(undoable)))
    .catch(() => []);
  // Announced, a delete goes up with the next sync, and its images are tidied.
  if (confirmed.length > 0) {
    playlistsChanged(confirmed);
    return;
  }
  tidyPlaylistImages();
  // Undo is over and the list as read still stands: their pins go now.
  const known = knownPlaylists();
  if (known !== undefined) dropGonePins(known, undoable);
};

/**
 * Deletes the playlists [ids], with one toast whose Undo brings all of them back. A collaborative
 * one leaves the screen now, and the others lose it only once the toast is gone, however it went
 * (`@wave/client`'s `playlistDeletion.ts`). [onFinished] runs when the toast is gone without Undo.
 */
export const deletePlaylists = async (
  ids: readonly number[],
  onFinished?: () => void,
): Promise<void> => {
  for (const id of ids) undoable.add(id);
  const settle = (): Promise<void> => {
    for (const id of ids) undoable.delete(id);
    return finishDeletes();
  };
  let deletion: PlaylistsDeletion;
  try {
    deletion = await edit((store) => store.deletePlaylists(ids), ids);
  } catch (error) {
    await settle();
    throw error;
  }
  const text = currentLocalisation().strings.playlists;
  void offerUndo(
    text.playlistsDeleted(ids.length),
    () => edit((store) => store.undoPlaylistsDeletion(deletion), ids),
    text.couldntRestorePlaylists(ids.length),
    settle,
  ).then((finished) => {
    if (finished) onFinished?.();
  });
};

/** Deletes playlist image files nothing shows any more; one that won't go is left behind. */
const deleteImageFiles = (paths: readonly string[]): Promise<void> =>
  paths.length === 0 ? Promise.resolve() : WaveNative.deletePlaylistImages(paths).catch(() => {});

/**
 * The crop screen: frames [photo], starting at [framing]. Resolves the
 * framing chosen (Done), or null (Cancel).
 */
export type FramePhoto = (
  photo: PlaylistPhoto,
  framing: ImageFraming,
) => Promise<ImageFraming | null>;

/**
 * Frames [photo] with [frame], then gives the playlist that square of it as
 * its image, keeping [photo] as the original. A [fresh] photo (just picked)
 * is deleted when it doesn't become the original. Resolves false on Cancel.
 */
const framePlaylistImage = async (
  id: number,
  photo: PlaylistPhoto,
  start: ImageFraming,
  frame: FramePhoto,
  fresh: boolean,
): Promise<boolean> => {
  // What a Cancel or a failure leaves behind: the fresh photo, then the new square's files too.
  let discard: readonly string[] = fresh ? [photo.path] : [];
  let unused: readonly string[];
  try {
    const framing = await frame(photo, start);
    if (framing === null) {
      await deleteImageFiles(discard);
      return false;
    }
    const files = await WaveNative.cropPlaylistImage(photo.path, framingSquare(photo, framing));
    discard = [files.path, files.thumbPath, ...discard];
    const image = { ...files, originalPath: photo.path, framing: framingText(photo, framing) };
    unused = await edit((store) => store.setPlaylistImage(id, image), id);
  } catch (error) {
    await deleteImageFiles(discard);
    throw error;
  }
  await deleteImageFiles(unused);
  return true;
};

/**
 * Change Image: opens Android's photo picker, frames the picked photo square
 * with [frame] (the crop screen, from its centre square), and gives the
 * playlist that framing as its image in place of its mosaic, keeping the
 * photo for Adjust Image. The image stays on this phone. Resolves false when
 * nothing was picked or the framing was cancelled.
 */
export const pickPlaylistImage = async (id: number, frame: FramePhoto): Promise<boolean> => {
  const photo = await WaveNative.pickPlaylistPhoto();
  if (photo === null) return false;
  return framePlaylistImage(id, photo, CENTRE_FRAMING, frame, true);
};

/** A saved image's size, in px. */
const imageSize = (path: string): Promise<ImageSize> =>
  Image.getSize(artworkUri({ artworkPath: path }, "original") ?? path);

/**
 * Adjust Image: frames the playlist's original photo again with [frame],
 * starting at the last framing (an image saved before originals were kept is
 * its own original, from its centre). Resolves false when the playlist has no
 * image or the framing was cancelled.
 */
export const adjustPlaylistImage = async (id: number, frame: FramePhoto): Promise<boolean> => {
  const original = await appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.playlistImageOriginal(id)),
  );
  if (original === null) return false;
  const kept = readFraming(original.framing);
  const size = kept?.size ?? (await imageSize(original.originalPath));
  const photo = { path: original.originalPath, width: size.width, height: size.height };
  return framePlaylistImage(id, photo, kept?.framing ?? CENTRE_FRAMING, frame, false);
};

/** The image removals whose toast still offers Undo: their files wait. */
const undoableImages = new Set<number>();

/**
 * Takes the playlist's image away, so its mosaic shows again, with Undo. Its files go once the
 * toast is gone, or at the next start when Wave closed on it.
 */
export const removePlaylistImage = async (id: number): Promise<void> => {
  const removal = await edit(
    (store) =>
      store.removePlaylistImage(id).pipe(
        // Before the edit is announced, which tidies the files no toast waits on.
        Effect.tap((removed) =>
          Effect.sync(() => void (removed !== null && undoableImages.add(removed))),
        ),
      ),
    id,
  );
  if (removal === null) return;
  const settle = (): void => {
    undoableImages.delete(removal);
    tidyPlaylistImages();
  };
  const text = currentLocalisation().strings.playlists;
  void offerUndo(
    text.imageRemoved,
    () => edit((store) => store.restorePlaylistImage(removal), id),
    text.couldntChangeImage,
    settle,
  );
};

/**
 * Deletes the image files of playlists deleted here or, through the Wave account, on another
 * phone, and of images removed, but those Undo can still bring back. Runs after every playlist
 * change and at app start.
 */
const tidyPlaylistImages = (): void => {
  const deleteTaken = (
    take: (store: LibraryStore["Service"]) => Effect.Effect<readonly string[], LibraryStoreError>,
  ): void => {
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    const taking = LibraryStore.use(take);
    appRuntime
      .runPromise(taking)
      .then(deleteImageFiles)
      .catch(() => {});
  };
  deleteTaken((store) => store.takeDeletedPlaylistImages(undoable));
  deleteTaken((store) => store.takeRemovedPlaylistImages(undoableImages));
};

/** How many of [songs] each playlist already holds (Core's `playlistPresence`): Add to Playlist's marks. */
export const playlistPresence = (
  songs: readonly PlaylistSong[],
): Promise<ReadonlyMap<number, PlaylistPresence>> =>
  appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.playlistPresence(songs)),
  );

/** Appends [songs] the playlist doesn't hold yet (Core's `planPlaylistSongs`). */
export const addToPlaylist = (
  id: number,
  songs: readonly PlaylistSong[],
  /** One of a stream of additions (an import filling the playlist): see `playlistsChanged`. */
  { burst = false }: { readonly burst?: boolean } = {},
): Promise<PlaylistAddResult> => edit((store) => store.addToPlaylist(id, songs), id, burst);

/**
 * Undo of an add: the entries [itemIds] it made (`PlaylistAddResult`) leave the playlist, not to
 * its Graveyard.
 */
export const undoAddToPlaylist = async (id: number, itemIds: readonly number[]): Promise<void> => {
  await edit((store) => store.undoPlaylistAdd(id, itemIds), id);
  markQueuedPlaylistItems(id, itemIds, true);
};

export const movePlaylistItem = (
  playlistId: number,
  itemId: number,
  toIndex: number,
): Promise<void> =>
  edit((store) => store.movePlaylistItem(playlistId, itemId, toIndex), playlistId);

/** The songs imports have added since each replace still offering Undo, by playlist. */
const addedSinceReplace = new Map<number, number[]>();

/**
 * Makes the playlist hold exactly these songs, in this order (an import's Replace). Returns what
 * `showReplaceUndo` offers to undo, which it must be given; null when no song was taken out.
 */
export const replacePlaylistSongs = async (
  playlistId: number,
  songs: readonly PlaylistSong[],
): Promise<PlaylistReplacement | null> => {
  const { entries, added } = await edit(
    (store) => store.replacePlaylistSongs(playlistId, songs),
    playlistId,
  );
  if (entries.length === 0) return null;
  const all = [...added];
  addedSinceReplace.set(playlistId, all);
  return { playlistId, entries, added: all };
};

/** An import added [itemIds] to the playlist: Undo of the replace it began with takes them out. */
export const noteImported = (playlistId: number, itemIds: readonly number[]): void => {
  const added = addedSinceReplace.get(playlistId);
  for (const itemId of itemIds) added?.push(itemId);
};

/**
 * "Songs replaced", once for all of one import's [replacements], with Undo: [stop] ends what
 * still fills those playlists, then the songs they had come back.
 */
export const showReplaceUndo = (
  replacements: readonly PlaylistReplacement[],
  stop: (playlistIds: readonly number[]) => void,
): void => {
  if (replacements.length === 0) return;
  const ids = [...new Set(replacements.map(({ playlistId }) => playlistId))];
  const text = currentLocalisation().strings.playlists;
  const undo = async (): Promise<void> => {
    stop(ids);
    await edit((store) => store.undoPlaylistReplacements(replacements), ids);
    for (const { playlistId, added } of replacements)
      markQueuedPlaylistItems(playlistId, added, true);
  };
  void offerUndo(text.playlistReplaced, undo, text.couldntRestore, () => {
    // Another replace of the playlist may have its own by now.
    for (const { playlistId, added } of replacements)
      if (addedSinceReplace.get(playlistId) === added) addedSinceReplace.delete(playlistId);
  });
};

/** Removes the one entry at [place] from its playlist, saying so when it can't. */
export const removePlaylistEntry = (place: PlaylistPlace): void => {
  removePlaylistItems(place.playlistId, [place.itemId]).catch((error: unknown) =>
    showError(currentLocalisation().strings.library.couldntRemoveSong, error),
  );
};

/**
 * Takes each of [removals]' entries out of its playlist, to its Graveyard as Remove from Playlist
 * does, with no toast of its own (Library Health's Keep One says its own); how many went.
 */
export const removeEntriesQuietly = async (
  removals: readonly { readonly playlistId: number; readonly ids: readonly number[] }[],
): Promise<number> => {
  let removed = 0;
  for (const { playlistId, ids } of removals) {
    const removal = await edit((store) => store.removePlaylistItems(playlistId, ids), playlistId);
    removed += removal.entries.length;
    markQueuedPlaylistItems(
      playlistId,
      removal.entries.map((entry) => entry.itemId),
      true,
    );
  }
  return removed;
};

/** Removes these entries (not every copy of their songs) from the playlist. */
export const removePlaylistItems = (
  playlistId: number,
  itemIds: readonly number[],
): Promise<void> => {
  return edit((store) => store.removePlaylistItems(playlistId, itemIds), playlistId).then(
    (removal) => {
      const count = removal.entries.length;
      if (count === 0) return;
      const removedIds = removal.entries.map((entry) => entry.itemId);
      markQueuedPlaylistItems(playlistId, removedIds, true);
      const text = currentLocalisation().strings.playlists;
      void offerUndo(
        text.removed(count),
        () =>
          edit((store) => store.restorePlaylistItems(removal), playlistId).then(() =>
            markQueuedPlaylistItems(playlistId, removedIds, false),
          ),
        text.couldntRestore,
      );
    },
  );
};

/** Restore a Graveyard song, notifying playlist readers and account sync. */
export const restoreGraveyardItem = (playlistId: number, itemId: number): Promise<void> =>
  edit((store) => store.restoreGraveyardItem(playlistId, itemId), playlistId);

/** Forget one Graveyard song, or every removal in the playlist, with Undo. */
export const forgetGraveyardItems = async (playlistId: number, itemId?: number): Promise<void> => {
  const forgotten = await edit(
    (store) => store.forgetGraveyardItems(playlistId, itemId),
    playlistId,
  );
  if (forgotten.entries.length === 0) return;
  const text = currentLocalisation().strings.playlists;
  void offerUndo(
    itemId === undefined ? text.graveyardEmptied : text.removedFromGraveyard,
    () => edit((store) => store.undoForgetGraveyardItems(forgotten), playlistId),
    text.couldntRestore,
  );
};
