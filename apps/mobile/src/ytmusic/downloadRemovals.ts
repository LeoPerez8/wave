import { downloadsAskedAgain, downloadsThatStay, type Catalogue } from "@wave/core";

import type { NativeDownloadJob, NativeDownloadRemoval } from "@/native/waveDownloads";

/** The journal's side of clearing and cancelling downloads; an older APK lacks the optional ones. */
export interface DownloadRemovalNative {
  cancelJob(id: string): Promise<void>;
  cancelAllDownloads(ids: readonly string[]): Promise<NativeDownloadRemoval | null | undefined>;
  cancelDownloadRequests?(videoIds: readonly string[]): Promise<NativeDownloadRemoval | null>;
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
 * Cancelling downloads and clearing failures, each with its toast and Undo (#2831). The
 * journal does both: the toast counts what it really took, and Undo puts the songs back in their
 * places, which asking for them again couldn't. An APK from before it could shows no toast.
 * Everything runs in [queue], the request chain, so a song asked for before Undo is seen by it.
 */
export const createDownloadRemovals = ({
  native,
  queue,
  landed,
  showUndoToast,
  couldntRestore,
}: {
  native: DownloadRemovalNative;
  queue: (work: () => Promise<void>) => void;
  /** Reads the journal again. */
  landed: () => Promise<void>;
  showUndoToast: (text: (strings: Catalogue) => string, undo: () => void) => void;
  /** Says Undo didn't work; without an [error] the journal no longer knows the removal. */
  couldntRestore: (error?: unknown) => void;
}) => {
  const undoable = (): boolean =>
    typeof native.cancelDownloadRequests === "function" &&
    typeof native.clearFailedDownloads === "function" &&
    typeof native.restoreDownloads === "function";

  const undo = ({ token }: NativeDownloadRemoval, stayed: ReadonlySet<string>): void =>
    queue(async () => {
      try {
        const leave = downloadsAskedAgain(await native.jobsSnapshot(), stayed);
        const restored = await native.restoreDownloads?.(token, leave);
        if (typeof restored !== "number") couldntRestore();
      } catch (error) {
        couldntRestore(error);
      }
      await landed();
    });

  /** Runs [take], then says what it took on a toast whose Undo brings that back. */
  const remove = (
    take: () => Promise<NativeDownloadRemoval | null | undefined>,
    text: (strings: Catalogue, count: number) => string,
  ): void =>
    queue(async () => {
      const removal = await take();
      if (undoable() && removal != null && removal.count > 0) {
        const stayed = downloadsThatStay(await native.jobsSnapshot());
        showUndoToast(
          (strings) => text(strings, removal.count),
          () => undo(removal, stayed),
        );
      }
      await landed();
    });

  const cancelled = ({ downloads }: Catalogue, count: number): string =>
    downloads.run.cancelled(count);

  return {
    /** Cancels the jobs [ids] that aren't downloaded yet, for every requester. */
    cancelAll: (ids: readonly string[]): void => {
      if (ids.length > 0) remove(() => native.cancelAllDownloads(ids), cancelled);
    },
    /** A song's or a list's Cancel: the requests [find] names, once its turn comes, let go of their downloads. */
    cancel: (find: () => readonly string[] | Promise<readonly string[]>): void =>
      remove(async () => {
        const videoIds = await find();
        if (undoable()) return native.cancelDownloadRequests?.(videoIds);
        for (const videoId of videoIds) await native.cancelJob(videoId);
        return null;
      }, cancelled),
    /** Clears [failed] from the journal, for every requester. */
    clearFailed: (failed: readonly ClearedFailure[]): void => {
      if (failed.length === 0) return;
      remove(
        async () => {
          if (undoable()) return native.clearFailedDownloads?.(failed.map(({ id }) => id));
          for (const { clear } of failed)
            for (const videoId of clear) await native.cancelJob(videoId);
          return null;
        },
        ({ downloads }, count) => downloads.run.failedCleared(count),
      );
    },
  };
};
