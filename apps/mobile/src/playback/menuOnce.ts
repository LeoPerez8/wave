/**
 * A song's long-press menu, worked out once (#1643): its entries are planned
 * from what's in memory as it opens. Only the star and dislike can switch
 * in place, so no entry joins, leaves or moves under a sliding finger.
 * A tap plans the menu again from the state at that moment and runs its own
 * entry as planned now: a song starred elsewhere since the menu opened isn't
 * starred again, and a YT Music song the Library has by now acts as that song.
 */

/** How a menu reads its state: once as it opens, and again at each tap. */
export interface MenuOnceReads<E> {
  /** The entries, from what's in memory as the menu opens. */
  readonly open: () => readonly E[];
  /** At a tap: the entries as planned now, and how to run one of them. */
  readonly tap: () => Promise<{
    readonly entries: readonly E[];
    readonly run: (entry: E) => void;
  }>;
  /** Closes the menu before a one-way action. */
  readonly finish: () => void;
  /** Favorites' unresolved songs can be unstarred but cannot be starred again. */
  readonly unstarOnly?: boolean;
  /** The state couldn't be read at the tap. */
  readonly failed: (error: unknown) => void;
}

/** The other direction of a reversible action, including its own tap-time check. */
export interface MenuMark {
  readonly reverse?:
    | {
        readonly action: "favorite" | "unfavorite" | "dislike" | "removeDislike";
        readonly onPress: () => void;
      }
    | undefined;
}

export interface OnceEntry<E> extends MenuMark {
  readonly entry: E;
  readonly press: () => void;
}

const opposite = (action: string) => {
  switch (action) {
    case "favorite":
      return "unfavorite";
    case "unfavorite":
      return "favorite";
    case "dislike":
      return "removeDislike";
    case "removeDislike":
      return "dislike";
    default:
      return undefined;
  }
};

/** A tap runs only the exact action shown, if still available. Marks keep their slot open. */
export const entriesOnce = <E extends { readonly action: string }>(
  reads: MenuOnceReads<E>,
): readonly OnceEntry<E>[] => {
  const tap = (shown: string) => {
    reads
      .tap()
      .then(({ entries, run }) => {
        const now = entries.find(({ action }) => action === shown);
        if (now !== undefined) run(now);
      })
      .catch(reads.failed);
  };
  return reads.open().map((entry) => {
    const action = reads.unstarOnly ? undefined : opposite(entry.action);
    return {
      entry,
      press: () => {
        if (!action) reads.finish();
        tap(entry.action);
      },
      reverse: action && { action, onPress: () => tap(action) },
    };
  });
};
