/**
 * The tiles a screen made of independently drawn parts shows now (Home's
 * sections, rows and tiles), for a selection over all of them (#1590).
 *
 * Parts report their tiles each time they draw, and on a return to a frozen
 * screen every part reports again, so showing and hiding cost a map write and
 * no key: keys are computed only when the selection asks for the list or for
 * a tile that left.
 */
export interface ShownTiles<T, K> {
  /** [part] draws [items], in its order, replacing what it showed before. */
  readonly show: (part: object, items: readonly T[]) => void;
  /** [part] no longer shows its tiles. */
  readonly hide: (part: object) => void;
  /**
   * The tiles shown now, the parts in the order they first showed, each tile
   * once at its first place, as the part that drew it last has it.
   */
  readonly items: () => T[];
  /** A tile that left the parts while gone tiles were kept, as last seen. */
  readonly lookup: (key: K) => T | undefined;
}

interface Drawn<T> {
  readonly items: readonly T[];
  /** When the part drew them, in show calls: the latest drawing of a tile wins. */
  readonly at: number;
}

/**
 * A registry of shown tiles keyed by [keyOf]. While [keepGone] says so (a
 * selection is on, so a tile that leaves may be checked), tiles that leave
 * are kept for `lookup`; with nothing kept, they're forgotten at the next change.
 */
export const shownTiles = <T, K>(
  keyOf: (item: T) => K,
  keepGone: () => boolean,
): ShownTiles<T, K> => {
  const shown = new Map<object, Drawn<T>>();
  // A part keeps the place it first showed at when it draws again.
  const places = new WeakMap<object, number>();
  let placed = 0;
  let drawings = 0;
  // Tile lists that left while kept, oldest first.
  let gone: (readonly T[])[] = [];

  const leave = (part: object): void => {
    const drawn = shown.get(part);
    if (drawn === undefined) return;
    shown.delete(part);
    if (keepGone()) gone.push(drawn.items);
  };

  return {
    show: (part, items) => {
      if (!keepGone()) gone = [];
      leave(part);
      if (!places.has(part)) places.set(part, placed++);
      shown.set(part, { items, at: drawings++ });
    },
    hide: (part) => {
      if (!keepGone()) gone = [];
      leave(part);
    },
    items: () => {
      const parts = [...shown.entries()].sort(
        ([a], [b]) => (places.get(a) ?? 0) - (places.get(b) ?? 0),
      );
      const byKey = new Map<K, { item: T; at: number }>();
      for (const [, { items, at }] of parts)
        for (const item of items) {
          const key = keyOf(item);
          const was = byKey.get(key);
          // The map keeps the first place; a later drawing replaces the tile in it.
          if (was === undefined || at > was.at) byKey.set(key, { item, at });
        }
      return [...byKey.values()].map(({ item }) => item);
    },
    lookup: (key) => {
      for (let list = gone.length - 1; list >= 0; list--)
        for (const item of gone[list]!) if (keyOf(item) === key) return item;
      return undefined;
    },
  };
};
