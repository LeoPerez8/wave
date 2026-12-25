import { downloadsAskedAgain, downloadsThatStay, type Catalogue } from "@wave/core";

import type { NativeDownloadJob, NativeDownloadRemoval } from "@/native/waveDownloads";

/** The journal's side of clearing and cancelling downloads; an older APK lacks the optional ones. */
export interface DownloadRemovalNative {
  cancelJob(id: string): Promise<void>;
  cancelAllDownloads(ids: readonly string[]): Promise<NativeDownloadRemoval | null | undefined>;
  clearFailedDownloads?(ids: readonly string[]): Promise<NativeDownloadRemoval | null>;
  restoreDownloads?(token: string, leave: readonly string[]): Promise<number | null>;
  jobsSnapshot(): Promise<readonly NativeDownloadJob[]>;
}

/** A failed job and the videos asked for on it (Core's `FailedDownload`). */
interface ClearedFailure {
  readonly id: string;
  readonly clear: readonly string[];
}

/**
 * Cancel All, a group's Cancel, and clearing failures, each with its toast and Undo (#2831). The
 * journal does both: the toast counts what it really took, and Undo puts the songs back in their
 * places, which asking for them again couldn't. An APK from before it could shows no toast.
 * Everything runs in [queue], the request chain, so a song asked for before Undo is seen by it.
 */
export const createDownloadRemovals = ({
  native,
  queue,
  jobs,
  landed,
  showUndoToast,
  couldntRestore,
}: {
  native: DownloadRemovalNative;
  queue: (work: () => Promise<void>) => void;
  /** The journal as the rows show it. */
  jobs: () => readonly NativeDownloadJob[];
  /** Reads the journal again. */
  landed: () => Promise<void>;
  showUndoToast: (text: (strings: Catalogue) => string, undo: () => void) => void;
  /** Says Undo didn't work; without an [error] the journal no longer knows the removal. */
  couldntRestore: (error?: unknown) => void;
}) => {
  const undoable = (): boolean =>
    typeof native.clearFailedDownloads === "function" &&
    typeof native.restoreDownloads === "function";

  const undo = ({ token }: NativeDownloadRemoval, ids: readonly string[], stayed: Stayed): void =>
    queue(async () => {
      try {
        const leave = downloadsAskedAgain(await native.jobsSnapshot(), ids, stayed);
        const restored = await native.restoreDownloads?.(token, leave);
        if (typeof restored !== "number") couldntRestore();
      } catch (error) {
        couldntRestore(error);
      }
      await landed();
    });

  /** Runs [take] on the jobs [ids], then says what it took on a toast whose Undo brings that back. */
  const remove = (
    ids: readonly string[],
    take: () => Promise<NativeDownloadRemoval | null | undefined>,
    text: (strings: Catalogue, count: number) => string,
  ): void => {
    if (ids.length === 0) return;
    queue(async () => {
      const stayed = downloadsThatStay(jobs(), ids);
      const removal = await take();
      if (undoable() && removal != null && removal.count > 0)
        showUndoToast(
          (strings) => text(strings, removal.count),
          () => undo(removal, ids, stayed),
        );
      await landed();
    });
  };

  return {
    /** Cancels the jobs [ids] that aren't downloaded yet, for every requester. */
    cancelAll: (ids: readonly string[]): void =>
      remove(
        ids,
        () => native.cancelAllDownloads(ids),
        ({ downloads }, count) => downloads.run.cancelled(count),
      ),
    /** Clears [failed] from the journal, for every requester. */
    clearFailed: (failed: readonly ClearedFailure[]): void => {
      const ids = failed.map(({ id }) => id);
      remove(
        ids,
        async () => {
          if (undoable()) return native.clearFailedDownloads?.(ids);
          for (const { clear } of failed)
            for (const videoId of clear) await native.cancelJob(videoId);
          return null;
        },
        ({ downloads }, count) => downloads.run.failedCleared(count),
      );
    },
  };
};

type Stayed = ReturnType<typeof downloadsThatStay>;
