import { sameGenres } from "@wave/client/db/genreClassifications";
import type { startGenreUndo, UnsettledGenreChange } from "@wave/client/db/genreChanges";

/** How writing a song's genres went. `kept`: the file has others than expected, or these already. */
export type GenreWrite = "written" | "kept" | "noRoom" | "failed";

/** How replacing a song's genre went. `noRoom`: the phone is too full to write a song safely. */
export type GenreReplaced = "replaced" | "failed" | "noRoom";

/** The Library's record of the genres Wave replaced (`genreChanges.ts` in `@wave/client`). */
export interface GenreChanges {
  readonly start: (change: {
    readonly trackId: number;
    readonly before: readonly string[];
    readonly after: string;
    readonly at: number;
  }) => Promise<boolean>;
  readonly end: (trackId: number, state: "replaced" | "undone") => Promise<void>;
  readonly fail: (trackId: number, at: number) => Promise<void>;
  readonly forget: (trackId: number) => Promise<void>;
  readonly startUndo: (trackId: number) => Promise<ReturnType<typeof startGenreUndo>>;
  readonly unsettled: () => Promise<readonly UnsettledGenreChange[]>;
}

export interface GenreUpdatesDeps {
  readonly changes: GenreChanges;
  /** The genres the file at [path] has now; null when Wave can't read or write its tags. */
  readonly read: (path: string) => Promise<readonly string[] | null>;
  /** Replaces the file's genres, only while it has [expected] when given. It never rejects. */
  readonly write: (
    path: string,
    genres: readonly string[],
    expected: readonly string[] | null,
  ) => Promise<GenreWrite>;
  readonly now: () => number;
}

/**
 * The genres Wave replaces on its own and their Undo (docs/spec/updated-genres.md), one at a time.
 * What the file had is kept before the file is written, so `settle` can tell what a kill left.
 * Kept free of Expo so it runs under plain Node tests.
 */
export const createGenreUpdates = ({ changes, read, write, now }: GenreUpdatesDeps) => {
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <A>(task: () => Promise<A>): Promise<A> => {
    const run = last.then(task);
    last = run.catch(() => {});
    return run;
  };

  /** Writes back what the file had; false when it couldn't, and the change stands. */
  const putBack = async (
    trackId: number,
    path: string,
    before: readonly string[],
  ): Promise<boolean> => {
    const wrote = await write(path, before, null);
    const undone = wrote === "written" || wrote === "kept";
    await changes.end(trackId, undone ? "undone" : "replaced");
    return undone;
  };

  const settleOne = async (change: UnsettledGenreChange): Promise<void> => {
    const { trackId, path, state, before, after } = change;
    if (state === "undoing") {
      await putBack(trackId, path, before);
      return;
    }
    const has = await read(path);
    if (has !== null && sameGenres(has, [after])) await changes.end(trackId, "replaced");
    // It rests: a file that ends Wave each time it is written isn't tried in every batch.
    else await changes.fail(trackId, now());
  };

  return {
    /** Replaces [song]'s genre with the one offered, while its file has the one it was offered against. */
    replace: (song: {
      readonly id: number;
      readonly path: string;
      readonly genreReplacement: string;
    }): Promise<GenreReplaced> =>
      inTurn(async () => {
        const { id: trackId, path, genreReplacement: after } = song;
        const before = await read(path);
        const at = now();
        if (before === null || !(await changes.start({ trackId, before, after, at }))) {
          await changes.fail(trackId, at);
          return "failed";
        }
        const wrote = await write(path, [after], before);
        if (wrote === "written") {
          await changes.end(trackId, "replaced");
          return "replaced";
        }
        if (wrote === "noRoom") {
          await changes.forget(trackId);
          return "noRoom";
        }
        await changes.fail(trackId, at);
        return "failed";
      }),
    /** Undo: the song has its old genres again, for good. False when its file couldn't be written. */
    undo: (trackId: number): Promise<boolean> =>
      inTurn(async () => {
        const undo = await changes.startUndo(trackId);
        return undo === null || putBack(trackId, undo.path, undo.before);
      }),
    /** Ends what a killed process left halfway: once, as Wave starts. */
    settle: (): Promise<void> =>
      inTurn(async () => {
        for (const change of await changes.unsettled()) await settleOne(change);
      }),
  };
};
