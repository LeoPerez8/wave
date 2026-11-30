/** Per-pass interning of values computed from raw strings (#1578). */

/**
 * [compute] remembered per raw string for one pass over many songs: build one
 * when the pass starts and drop it with the pass, so there is nothing to
 * invalidate. The values it hands out are shared: never change them.
 */
export const interned = <A>(compute: (raw: string) => A): ((raw: string) => A) => {
  const known = new Map<string, A>();
  return (raw) => {
    const hit = known.get(raw);
    if (hit !== undefined || known.has(raw)) return hit as A;
    const value = compute(raw);
    known.set(raw, value);
    return value;
  };
};
