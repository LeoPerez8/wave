/** The part of a list on screen, in dp from the top of its frame. */
export interface RowsInSight {
  /** Where the first row starts: under the list's head, above the frame once scrolled. */
  readonly top: number;
  /** The frame's height. */
  readonly height: number;
  readonly rowHeight: number;
}

/** How a row gets to its place in the new order. */
export interface RowMove {
  /** How far from its place it starts, in dp. */
  readonly from: number;
  /** The parts of the walk's time between which it fades in; it shows throughout without them. */
  readonly shows?: readonly [number, number];
}

/** A row whose new place is out of sight: a copy goes [by] dp from [top], where it was. */
export interface LeavingRow {
  readonly key: string;
  readonly top: number;
  readonly by: number;
}

export interface RowWalk {
  readonly moves: ReadonlyMap<string, RowMove>;
  readonly leaving: readonly LeavingRow[];
}

/** With fewer than one row in this many still in sight, there is no walk to follow. */
const FOLLOWED_IN = 3;

/** How far along its way a row is at [time], both 0 to 1: CSS's `ease-in-out`, near enough. */
const eased = (time: number): number => time * time * (3 - 2 * time);
/** The time at which `eased` gets to [way]. */
const timeAt = (way: number): number =>
  0.5 - Math.sin(Math.asin(1 - 2 * Math.min(1, Math.max(0, way))) / 3);

/** How far from its place a row of [walk] still is at [time] (0 to 1). */
export const leftToWalk = (walk: RowWalk | null, key: string, time: number): number =>
  (walk?.moves.get(key)?.from ?? 0) * (1 - eased(Math.min(1, Math.max(0, time))));

/**
 * How the rows in sight go from the order [before] to the order [after], songs of one height each
 * ([isSong]; anything else may only follow them). Only the places in sight are read, so a list of
 * thousands costs what a screenful does.
 *
 * Rows in sight both times walk to their new places. When enough do, the others leave and come over
 * the bottom edge. When too few do, as in a long list, the old rows go down together and the new
 * ones come in from above. They pass under the list's head, so each shows once clear of it.
 *
 * [away] is how far from its old place a row was drawn, as an earlier walk left it. With other rows
 * among the songs the places aren't regular, and what is in sight fades in instead.
 */
export const planRowWalk = <T>({
  before,
  after,
  keyOf,
  isSong,
  sight: { top, height, rowHeight },
  away = () => 0,
}: {
  before: readonly T[];
  after: readonly T[];
  keyOf: (item: T, index: number) => string;
  isSong: (item: T) => boolean;
  sight: RowsInSight;
  away?: (key: string) => number;
}): RowWalk => {
  const first = Math.max(0, Math.floor(-top / rowHeight));
  const end = Math.ceil((height - top) / rowHeight);
  const inSight = (rows: readonly T[]) => {
    let last = Math.min(end, rows.length);
    while (last > first && !isSong(rows[last - 1]!)) last--;
    const songs = rows.slice(first, last);
    return {
      keys: songs.map((item, at) => keyOf(item, first + at)),
      regular: songs.every(isSong) && (rows[0] === undefined || isSong(rows[0])),
    };
  };
  const old = inSight(before);
  const now = inSight(after);
  if (!old.regular || !now.regular)
    return {
      moves: new Map(now.keys.map((key) => [key, { from: 0, shows: [0, 1] }])),
      leaving: [],
    };

  const oldPlace = new Map(old.keys.map((key, place) => [key, place]));
  const staying = new Set(now.keys.filter((key) => oldPlace.has(key)));
  const walks = staying.size * FOLLOWED_IN >= old.keys.length;
  const topOf = (place: number) => top + (first + place) * rowHeight;
  const edge = Math.max(0, top);
  const page = height - edge;
  const below = Math.max(old.keys.length, now.keys.length);

  const moves = new Map<string, RowMove>();
  let coming = 0;
  now.keys.forEach((key, place) => {
    const was = oldPlace.get(key);
    if (was !== undefined) {
      const from = (was - place) * rowHeight + away(key);
      if (from !== 0) moves.set(key, { from });
    } else if (walks) moves.set(key, { from: (below + coming++ - place) * rowHeight });
    else {
      const clear = (part: number) => timeAt(1 - (topOf(place) + part * rowHeight - edge) / page);
      moves.set(key, {
        from: -page,
        ...(edge > 0 ? { shows: [clear(0.5), clear(0)] as const } : {}),
      });
    }
  });
  let going = 0;
  const leaving = old.keys.flatMap((key, place): readonly LeavingRow[] =>
    staying.has(key)
      ? []
      : [
          {
            key,
            top: topOf(place) + away(key),
            by: walks ? (below + going++ - place) * rowHeight : page,
          },
        ],
  );
  return { moves, leaving };
};
