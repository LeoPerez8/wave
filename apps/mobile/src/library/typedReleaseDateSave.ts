import {
  releaseAnswerKey,
  typedReleaseEntry,
  typedReleaseKey,
  typedReleaseRetyped,
} from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { currentToast, showToast } from "@/overlay/toast";
import { afterOtherUndo, showUndoToast } from "@/overlay/undoToast";

import { publishLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";
import { releaseAnswers } from "./releaseAnswers";
import { writeReleaseDateTag } from "./releaseDateTag";
import type { ReleaseDateSong } from "./releaseSong";
import { appRuntime } from "./runtime";
import { keepTypedReleaseDate, typedReleaseDates } from "./typedReleaseDates";

/** The playlists text in the language Wave reads in now. */
const text = () => currentLocalisation().strings.playlists;

/** Keeps [date] in the index for the Library song [trackId]: its file and the date it had before. */
const saveInIndex = async (trackId: number, date: string | null) => {
  const saved = await appRuntime.runPromise(
    // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
    LibraryStore.use((store) => store.saveTypedReleaseDate(trackId, date)),
  );
  publishLibraryChange({ kind: "tracks", ids: [trackId] });
  return saved;
};

/** The owner's own correction replaces the file's date, and clearing it takes it out. */
const saveInFile = async (path: string | null, date: string | null): Promise<boolean> =>
  path === null || (await writeReleaseDateTag(path, date, true));

/** Says the file couldn't take the date, which can come long after the save. */
const sayNotInFile = (): void => afterOtherUndo(() => void showToast(text().releaseDateNotInFile));

/**
 * Keeps [date] as [song]'s typed release date, or clears it (null): in the synced typed dates,
 * so it wins here and on the owner's other phones; for a Library song in the index too, and in
 * its file, replacing the original date there. Clearing forgets the lookup's answer, so the
 * song is looked up again, and offers Undo. A file that can't take the date says so; the index
 * keeps it.
 */
export const saveTypedDate = async (song: ReleaseDateSong, date: string | null): Promise<void> => {
  const typed = typedReleaseDates.get();
  // A clear takes the date out from the key that holds it, which may be a looser one.
  const key = date === null ? (typedReleaseEntry(typed, song)?.key ?? null) : typedReleaseKey(song);
  const before = key === null ? null : (typed[key] ?? null);
  if (key !== null && !keepTypedReleaseDate(key, date)) {
    void showToast(text().releaseDateFull);
    return;
  }
  const answerKey = releaseAnswerKey(song);
  const answer = date === null ? releaseAnswers.readOne(answerKey) : undefined;
  if (date === null) releaseAnswers.remove(answerKey);
  /** The lookup's answer back, unless it found a date since. */
  const restoreAnswer = (): void => {
    if (answer !== undefined && !releaseAnswers.read(answerKey)?.date)
      releaseAnswers.put(answerKey, answer);
  };

  const { trackId } = song;
  let saved: Awaited<ReturnType<typeof saveInIndex>> = null;
  if (trackId !== null)
    try {
      saved = await saveInIndex(trackId, date);
    } catch {
      if (key !== null) keepTypedReleaseDate(key, before);
      restoreAnswer();
      void showToast(text().releaseDateCouldntSave);
      return;
    }
  const path = saved?.path ?? null;
  if (date !== null) {
    if (!(await saveInFile(path, date))) sayNotInFile();
    return;
  }

  const indexed = saved?.before ?? null;
  if (before === null && indexed === null) {
    // Another phone cleared it meanwhile: there is nothing to bring back.
    if (!(await saveInFile(path, null))) sayNotInFile();
    return;
  }
  let undone = false;
  const undo = async (): Promise<void> => {
    undone = true;
    if (typedReleaseRetyped(typedReleaseDates.get(), song, key)) return;
    if (key !== null && !keepTypedReleaseDate(key, before)) {
      void showToast(text().releaseDateFull);
      return;
    }
    restoreAnswer();
    if (trackId === null || indexed === null) return;
    try {
      const restored = await saveInIndex(trackId, indexed);
      if (!(await saveInFile(restored?.path ?? null, indexed))) sayNotInFile();
    } catch {
      if (key !== null) keepTypedReleaseDate(key, null);
      void showToast(text().releaseDateCouldntSave);
    }
  };
  void showUndoToast(text().releaseDateCleared, () => void undo());
  const own = currentToast.get()?.id;
  // Undo stays within reach while the file is written, and after one that couldn't be.
  if (!(await saveInFile(path, null)) && !undone)
    afterOtherUndo(() => void showUndoToast(text().releaseDateNotInFile, () => void undo()), own);
};
