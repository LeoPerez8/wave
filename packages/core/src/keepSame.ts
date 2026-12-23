/**
 * Plain data read again: what reads the same keeps the objects it had, so the memoized rows and
 * sections drawing them have nothing to draw again (#2705). For short results of plain objects and
 * lists: it compares every field. Anything else (a Map, a Date) is the same only as itself.
 */

type Fields = Readonly<Record<string, unknown>>;

const isPlain = (value: unknown): value is Fields => {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/** Every field of [part] reads the same in [whole]; a missing field reads as undefined. */
const holds = (whole: Fields, part: Fields): boolean => {
  for (const key in part) if (!same(part[key], whole[key])) return false;
  return true;
};

const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((item, index) => same(item, b[index]));
  if (!isPlain(a) || !isPlain(b) || !holds(b, a)) return false;
  // [a]'s fields all match: only one that [b] alone has can still differ.
  for (const key in b) if (!(key in a) && b[key] !== undefined) return false;
  return true;
};

/**
 * [next], made of [last]'s objects wherever they read the same: [last] itself when all of it does.
 * A list's item is looked for in its place and one either side, as a song played again moves the
 * ones above it down by one. Neither value is written to.
 */
export const keepSame = <V>(last: V, next: V): V => {
  if (same(last, next)) return last;
  if (Array.isArray(last) && Array.isArray(next))
    return next.map((item: unknown, index) => {
      for (const place of [index, index - 1, index + 1])
        if (place >= 0 && place < last.length && same(last[place], item)) return last[place];
      return item;
    }) as V;
  if (!isPlain(last) || !isPlain(next)) return next;
  const before: Fields = last;
  return Object.fromEntries(
    Object.entries(next).map(([key, value]) => [key, keepSame(before[key], value)]),
  ) as V;
};
