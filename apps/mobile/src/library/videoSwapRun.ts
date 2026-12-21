import {
  videoSwapNext,
  videoSwapStarted,
  videoSwapStep,
  videosSwapped,
  type AppLanguage,
  type TrashAnswer,
  type VideoSwapRun,
  type VideosSwapped,
  type YtAlbumSong,
} from "@wave/core";

/** A Library music video Swap for the Original was given: its file and the original found. */
export interface SwapVideo {
  readonly id: number;
  readonly path: string;
  readonly original: YtAlbumSong;
}

/** The original once in the Library: its Track, and whether this swap downloaded it. */
export interface LandedOriginal {
  readonly id: number;
  readonly path: string;
  /** Downloaded by this swap (not in the Library before): a refused trash deletes it again. */
  readonly fresh: boolean;
}

/** What Swap for the Original reads, downloads, moves and asks through; [M] is what a move moved. */
export interface VideoSwapDeps<M> {
  /** The run as the list and the page show it; Cancel shortens it (Core's `videoSwapCancelled`). */
  readonly progress: {
    readonly get: () => VideoSwapRun | null;
    readonly set: (run: VideoSwapRun | null) => void;
  };
  /** Downloads [video]'s original straight from YouTube Music's audio track; null when it didn't land. */
  readonly download: (video: SwapVideo) => Promise<LandedOriginal | null>;
  /**
   * Hands [video]'s plays, star and playlist entries to [original] (Core's `DuplicateMerge`):
   * what moved, for the undo; null when the video changed since the page read it.
   */
  readonly merge: (video: SwapVideo, original: LandedOriginal) => Promise<readonly M[] | null>;
  /** Asks Android to trash [paths] (#2432's request, with the system's confirmation). */
  readonly trash: (paths: readonly string[]) => Promise<TrashAnswer>;
  /** Moves back what the merges moved, the last first; rejects when it couldn't. */
  readonly undo: (moved: readonly M[]) => Promise<void>;
  /** Deletes originals this swap downloaded, and takes them out of the Library. */
  readonly discard: (originals: readonly LandedOriginal[]) => Promise<void>;
  /** Takes the trashed videos out of the Library. */
  readonly leave: (ids: readonly number[]) => Promise<void>;
  readonly language: () => AppLanguage;
}

/**
 * Swap for the Original over [videos], in order (docs/spec.md, Library Health › Music Videos):
 * each original downloads, then the video's plays, star and playlist entries move to it; a
 * video whose original didn't land, or that changed meanwhile, stays as it is. Cancel lets the
 * one in progress finish. Then Android is asked once to trash every swapped video. Allowed, they
 * leave the Library; refused (or it couldn't ask), everything is undone: the entries, plays and
 * star move back and the originals just downloaded are deleted. Says how it went (Core's
 * `videosSwapped`).
 */
export const runVideoSwap = async <M>(
  videos: readonly SwapVideo[],
  deps: VideoSwapDeps<M>,
): Promise<VideosSwapped> => {
  const byId = new Map(videos.map((video) => [video.id, video]));
  deps.progress.set(videoSwapStarted(videos.map((video) => video.id)));
  const moved: M[] = [];
  const landed: LandedOriginal[] = [];
  const swapped: SwapVideo[] = [];
  try {
    for (;;) {
      const run = deps.progress.get();
      const id = run === null ? null : videoSwapNext(run);
      const video = id === null ? undefined : byId.get(id);
      if (run === null || id === null) break;
      const done = video === undefined ? false : await swapOne(video, deps, moved, landed);
      if (done && video !== undefined) swapped.push(video);
      // Cancel may have shortened the run meanwhile: step the run as it is now.
      deps.progress.set(videoSwapStep(deps.progress.get() ?? run, done));
    }
    const answer = swapped.length === 0 ? null : await deps.trash(swapped.map((v) => v.path));
    const outcome = videosSwapped(
      swapped.map((video) => video.id),
      answer,
      deps.language(),
    );
    if (outcome.undo) {
      // An undo that failed leaves the history on the originals: they stay with it.
      const undone = await deps.undo(moved).then(
        () => true,
        () => false,
      );
      if (undone) await deps.discard(landed.filter((original) => original.fresh));
    }
    if (outcome.leave.length > 0) await deps.leave(outcome.leave);
    return outcome;
  } finally {
    deps.progress.set(null);
  }
};

/** Swaps [video]: its original downloads, then its history moves to it. Whether it did. */
const swapOne = async <M>(
  video: SwapVideo,
  deps: VideoSwapDeps<M>,
  moved: M[],
  landed: LandedOriginal[],
): Promise<boolean> => {
  const original = await deps.download(video).catch(() => null);
  if (original === null) return false;
  const merged = await deps.merge(video, original).catch(() => null);
  if (merged === null) {
    // The video stays as it is: an original this swap downloaded goes again.
    if (original.fresh) await deps.discard([original]).catch(() => undefined);
    return false;
  }
  moved.push(...merged);
  landed.push(original);
  return true;
};
