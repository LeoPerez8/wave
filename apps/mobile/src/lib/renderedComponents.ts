/**
 * Which components React rendered in a commit (#3390), for a long JS block whose render no timed
 * screen or section covers. It reads the tree React keeps, only after a long block, so a render
 * costs nothing more: React marks each fiber that ran its component (PerformedWork) and each
 * parent of one, so the walk goes only where something rendered.
 */
interface Fiber {
  readonly tag: number;
  readonly type: unknown;
  readonly flags: number;
  readonly subtreeFlags: number;
  readonly child: Fiber | null;
  readonly sibling: Fiber | null;
}

/** React's `PerformedWork`. */
const RENDERED = 1;
/** Fibers looked at, at most: a few dozen microseconds after a block of 100 ms. */
const LOOKED_AT = 500;
/** How many of the components it fans out into are named. */
const NAMED = 3;

const text = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

interface Component {
  readonly displayName?: unknown;
  readonly name?: unknown;
  /** What a `memo` or a `forwardRef` wraps. */
  readonly type?: unknown;
  readonly render?: unknown;
}
const isComponent = (type: unknown): type is Component =>
  typeof type === "function" || (typeof type === "object" && type !== null);

/** A component's name, through `memo` and `forwardRef`; null for a view, a context or no name. */
const nameOf = (type: unknown): string | null => {
  let at: unknown = type;
  for (let depth = 0; depth < 4 && isComponent(at); depth++) {
    const name = text(at.displayName) ?? text(at.name);
    if (name !== null) return name;
    at = at.type ?? at.render;
  }
  return null;
};

/**
 * "StatsPage > Chart, Section, Row" for [root]'s last commit: the outermost component that
 * rendered, then those it spread into, or the last of a line of one each. Null when nothing named did, or the tree isn't as expected.
 */
export const renderedComponents = (root: unknown): string | null => {
  let left = LOOKED_AT;
  /** The outermost named components rendered under [parent]. */
  const under = (parent: Fiber): { name: string; fiber: Fiber }[] => {
    const found: { name: string; fiber: Fiber }[] = [];
    const queue: Fiber[] = [parent];
    for (let at = 0; at < queue.length && left > 0; at++) {
      if ((queue[at]!.subtreeFlags & RENDERED) === 0) continue;
      for (let child = queue[at]!.child; child !== null && left > 0; child = child.sibling) {
        left--;
        const name = (child.flags & RENDERED) === 0 ? null : nameOf(child.type);
        if (name === null) queue.push(child);
        else found.push({ name, fiber: child });
      }
    }
    return found;
  };
  try {
    const current = (root as { current?: Fiber } | null)?.current;
    if (current === undefined) return null;
    let first: string | null = null;
    let last = "";
    let level = under(current);
    while (level.length === 1) {
      last = first === null ? "" : level[0]!.name;
      first ??= level[0]!.name;
      level = under(level[0]!.fiber);
    }
    const spread = [...new Set(level.map(({ name }) => name))].slice(0, NAMED).join(", ");
    const names = spread === "" ? last : spread;
    if (first === null) return names === "" ? null : names;
    return names === "" ? first : `${first} > ${names}`;
  } catch {
    return null;
  }
};
