/** The part of Legend List's handle that places the Queue's scroll position. */
export type UpNextScroller = {
  getState(): { readonly scroll: number };
  scrollToOffset(params: { offset: number; animated?: boolean }): unknown;
};

/**
 * How close to the start of Up Next the scroll counts as sitting there, in dp. Android can leave it
 * a few pixels off, and the list then stayed behind as the song changed (#3358).
 */
const AT_START = 8;

/** Whether [scroll] sits at the [start] of Up Next. */
export const isAtStart = (scroll: number, start: number): boolean => {
  "worklet";
  return Math.abs(scroll - start) < AT_START;
};

/**
 * Places the Queue's list at the start of Up Next: the offset of its sticky
 * bar, with History above it out of sight. A list showing for the first time
 * lays itself out there (its initial offset). After that each showing, and a
 * new play or a reshuffle while it shows (a new [reshuffles] count: a shuffle
 * toggle or a kind picked on the shuffle card, even the one already chosen,
 * which reorders Up Next and leaves History as it is), scroll there through
 * the list, so the rows it draws match the offset on screen, even when it sat
 * out of sight while its queue changed. While it shows, a list sitting at the
 * start of Up Next stays there as History grows or empties (the song
 * changed); scrolled anywhere else, the rows on screen hold still.
 *
 * `place` is the call to make on every showing and whenever the play context,
 * the reshuffle count or the start of Up Next changes while it shows; `hide`,
 * when it goes out of sight.
 */
export function upNextScroll<Context>() {
  let last:
    { list: UpNextScroller; context: Context; start: number; reshuffles: unknown } | undefined;
  let hidden = false;
  return {
    place(
      list: UpNextScroller | null,
      context: Context,
      start: number,
      reshuffles?: unknown,
    ): void {
      if (list === null) return;
      const previous = last;
      const showing = hidden;
      hidden = false;
      last = { list, context, start, reshuffles };
      if (previous?.list !== list) return;
      const atStart = isAtStart(list.getState().scroll, previous.start);
      const reordered = context !== previous.context || reshuffles !== previous.reshuffles;
      if (!showing && !reordered && !atStart) return;
      void list.scrollToOffset({ offset: start, animated: false });
    },
    hide(): void {
      hidden = true;
    },
  };
}

/**
 * The room under Up Next that lets its start (the sticky bar) scroll to the
 * top of a [listHeight] list however short Up Next is, History out of sight
 * above it: what the list lacks below the bar, its [count] rows of [row] and
 * the [bottomInset] included. The footer stands at least this tall, so its
 * own content counts toward it.
 *
 * Legend List's `anchoredEndSpace` would work this out too, but it renders
 * every row from the anchor on to measure them, all of a long Up Next (#709).
 */
export const upNextEndSpace = (
  listHeight: number,
  layout: { bar: number; row: number; count: number; bottomInset: number },
): number => Math.max(0, listHeight - layout.bar - layout.count * layout.row - layout.bottomInset);

/**
 * Where the Queue's Back to Current Song pill points to bring back the start
 * of Up Next (its sticky bar, at [start] in the list), or null while it's in
 * sight: down when the list is scrolled up into History, up when it's more
 * than one screen (the [listHeight] list's height) down Up Next. A little way
 * down Up Next shows no pill, nor does a list not laid out yet.
 *
 * [shownFrom] is the scroll the list last reported before the Queue showed
 * again, until it reports another (null after that). While [scroll] is still
 * that one, the showing's placement (`upNextScroll`) hasn't landed and the
 * scroll says where the list was, not where it is: no pill, so it doesn't
 * blink in and out on each showing.
 */
export const backToCurrentSong = (
  scroll: number,
  start: number,
  listHeight: number,
  shownFrom: number | null = null,
): "up" | "down" | null => {
  "worklet";
  if (listHeight <= 0 || scroll === shownFrom) return null;
  if (scroll < start - AT_START) return "down";
  return scroll > start + listHeight ? "up" : null;
};

/** The Queue's sticky headings in its list, each [height] tall, tops in dp. */
export type QueueHeads = {
  readonly scroll: number;
  readonly height: number;
  /** The heading Up Next opens with. */
  readonly first: number;
  /** The one under "Added by you", when that section has songs after it. */
  readonly second: number | null;
  /** How far a dragged row moves the second one aside. */
  readonly shift: number;
};

/**
 * Where a heading of the Queue stands while a drag moves the second one aside: how far that is
 * from where the list puts it ([offset]), and its top on the list ([top]), negative while the
 * second one pushes the first out. The list sticks and pushes both from where they rest, so on
 * its own the second would slide off the top, or over the first, as it steps aside.
 */
export const queueHead = (
  which: "first" | "second",
  { scroll, height, first, second, shift }: QueueHeads,
): { readonly offset: number; readonly top: number } => {
  "worklet";
  const at = (aside: number): number => {
    if (which === "second") return Math.max((second ?? first) + aside, scroll);
    const stuck = Math.max(first, scroll);
    return second === null ? stuck : Math.min(stuck, second + aside - height);
  };
  const stands = at(shift);
  return { offset: stands - at(0), top: stands - scroll };
};
