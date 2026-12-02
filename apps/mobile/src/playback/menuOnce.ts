/**
 * A song's long-press menu, worked out once (#1643): its entries are planned
 * from what's in memory as it opens, and nothing it shows follows the stores
 * while it's open, so no entry joins, leaves or moves under a sliding finger.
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
  /** Closes the menu: a tap does it first. */
  readonly finish: () => void;
  /** The state couldn't be read at the tap. */
  readonly failed: (error: unknown) => void;
}

/** One entry as the menu shows it, and what a tap on it does. */
export interface OnceEntry<E> {
  readonly entry: E;
  readonly press: () => void;
}

/**
 * The menu's entries, planned once ([reads].open). A tap closes the menu, then
 * runs the entry with the same action as the menu is planned at the tap; none
 * when that entry has left the menu since (what it stood on changed), as a
 * row's swipe does (Core's `shownSwipeEntry`).
 */
export const entriesOnce = <E extends { readonly action: string }>(
  reads: MenuOnceReads<E>,
): readonly OnceEntry<E>[] =>
  reads.open().map((entry) => ({
    entry,
    press: () => {
      reads.finish();
      reads
        .tap()
        .then(({ entries, run }) => {
          const now = entries.find(({ action }) => action === entry.action);
          if (now !== undefined) run(now);
        })
        .catch(reads.failed);
    },
  }));
