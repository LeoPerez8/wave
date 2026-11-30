/**
 * A tile or row that navigates starts building its screen while the finger rests on it
 * (#1603, spec #1599 proposal 4): the push at the lift then adopts a screen already partly or
 * fully built. A finger that slides away (a scroll) builds nothing, so the build waits for the
 * finger to stay still for [PREFETCH_ON_REST.restMs] first.
 *
 * - `restMs`: the Xiaomi's taps hold 60–130 ms (#1599's frame budget), so a 40 ms rest still
 *   leaves 20–90 ms of head start; how soon a scroll's finger leaves the slop is still to be
 *   measured on the phone (docs/performance/1603-prefetch-on-rest.md).
 * - `slopDp`: Android's touch slop, 8 dp; a finger within it is still.
 * - `keepMs`: how long a screen nobody opened stays built, holding its memory.
 */
export const PREFETCH_ON_REST = { restMs: 40, slopDp: 8, keepMs: 4_000 } as const;

export interface TouchPoint {
  readonly x: number;
  readonly y: number;
}

/** Whether a finger at [now] is still where it went down ([down]), within the touch slop. */
export const restingStill = (down: TouchPoint, now: TouchPoint): boolean =>
  Math.abs(now.x - down.x) <= PREFETCH_ON_REST.slopDp &&
  Math.abs(now.y - down.y) <= PREFETCH_ON_REST.slopDp;

/** What a rest asks: the screen to build, and the one built before to drop. */
export interface PrefetchRest {
  readonly prefetch: string | null;
  readonly drop: string | null;
}

/** What a navigation finds: whether it adopts the kept screen, or the one to drop before it. */
export interface PrefetchNavigation {
  readonly adopted: boolean;
  readonly drop: string | null;
}

/**
 * The one screen built ahead of a tap, by its href. Times are the caller's clock, in ms.
 * At most one is kept: a rest on another tile, a scroll taking the touch, a push to anything
 * else and [PREFETCH_ON_REST.keepMs] without a tap each drop it. A push drops it before it
 * runs, since the stack would otherwise adopt a screen built for another item of that route.
 */
export const createPrefetchKeeper = () => {
  let kept: { readonly href: string; readonly at: number } | null = null;

  const take = (): string | null => {
    const href = kept?.href ?? null;
    kept = null;
    return href;
  };

  return {
    /** The finger rested on the tile that opens [href]. */
    rest: (href: string, at: number): PrefetchRest => {
      if (kept?.href === href) {
        kept = { href, at };
        return { prefetch: null, drop: null };
      }
      const drop = take();
      kept = { href, at };
      return { prefetch: href, drop };
    },
    /** A scroll took the touch from the tile that opens [href]: the screen to drop, if it built one. */
    scrolled: (href: string): string | null => (kept?.href === href ? take() : null),
    /** A navigation to [href] is about to run. */
    navigating: (href: string): PrefetchNavigation => {
      if (kept?.href === href) {
        kept = null;
        return { adopted: true, drop: null };
      }
      return { adopted: false, drop: take() };
    },
    /** The screen to drop at [at], when it was kept long enough without a tap. */
    expire: (at: number): string | null =>
      kept !== null && at - kept.at >= PREFETCH_ON_REST.keepMs ? take() : null,
    /** When the kept screen expires, or null with none kept. */
    expireDueAt: (): number | null => (kept === null ? null : kept.at + PREFETCH_ON_REST.keepMs),
    /** The href of the screen kept, if any. */
    kept: (): string | null => kept?.href ?? null,
  };
};

export type PrefetchKeeper = ReturnType<typeof createPrefetchKeeper>;

/** The part of a navigator's state [prefetchedDrop] reads. */
export interface PrefetchNavigatorState {
  readonly key: string;
  readonly type?: string;
  readonly index: number;
  readonly routes: readonly {
    readonly key: string;
    readonly name: string;
    readonly state?: unknown;
  }[];
}

const navigatorOf = (state: unknown): PrefetchNavigatorState | null =>
  typeof state === "object" &&
  state !== null &&
  "key" in state &&
  "routes" in state &&
  Array.isArray(state.routes)
    ? (state as PrefetchNavigatorState)
    : null;

const holding = (
  state: PrefetchNavigatorState,
  routeKey: string,
): PrefetchNavigatorState | null => {
  if (state.routes.some((route) => route.key === routeKey)) return state;
  for (const route of state.routes) {
    const child = navigatorOf(route.state);
    const found = child === null ? null : holding(child, routeKey);
    if (found !== null) return found;
  }
  return null;
};

/**
 * The removal that drops the preloaded route [routeKey] from [root]'s tree: a stack's
 * `REMOVE_ROUTES` of its name, sent to that stack. Null when the route is no longer preloaded
 * (the push adopted it, or it is gone), isn't in a stack, or when the removal, which takes every
 * route of that name but the focused one, would also take a screen open under the top one.
 */
export const prefetchedDrop = (
  root: PrefetchNavigatorState,
  routeKey: string,
): { readonly target: string; readonly routeName: string } | null => {
  const stack = holding(root, routeKey);
  if (stack === null || stack.type !== "stack") return null;
  const at = stack.routes.findIndex((route) => route.key === routeKey);
  const route = stack.routes[at]!;
  if (at <= stack.index) return null;
  const underTop = stack.routes.slice(0, stack.index);
  if (underTop.some((open) => open.name === route.name)) return null;
  return { target: stack.key, routeName: route.name };
};

interface ReportedRoute {
  readonly key?: unknown;
  readonly name?: unknown;
  readonly path?: unknown;
  readonly params?: unknown;
  readonly state?: unknown;
}

const routesOf = (state: unknown): readonly ReportedRoute[] =>
  typeof state === "object" && state !== null && "routes" in state && Array.isArray(state.routes)
    ? (state.routes as readonly ReportedRoute[])
    : [];

/** The routes from [state]'s root down to the route [routeKey], or null without it. */
const chainTo = (state: unknown, routeKey: string): ReportedRoute[] | null => {
  for (const route of routesOf(state)) {
    if (route.key === routeKey) return [route];
    const below = chainTo(route.state, routeKey);
    if (below !== null) return [route, ...below];
  }
  return null;
};

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

/** The focused route of [state]: its `index`, else its last. */
const focusedOf = (state: unknown): ReportedRoute | undefined => {
  const routes = routesOf(state);
  const index = recordOf(state).index;
  return typeof index === "number" ? routes[index] : routes[routes.length - 1];
};

/** A route name's path segments: groups, `index` and `__`-prefixed (expo-router's) left out. */
const nameSegments = (name: unknown, params: Readonly<Record<string, unknown>>): string[] =>
  typeof name !== "string"
    ? []
    : name
        .split("/")
        .filter(
          (part) =>
            part !== "" &&
            part !== "index" &&
            part !== "_layout" &&
            !part.startsWith("__") &&
            !(part.startsWith("(") && part.endsWith(")")),
        )
        .flatMap((part) => {
          const dynamic = /^\[(\.\.\.)?(.+)\]$/.exec(part);
          if (dynamic === null) return [part];
          const value = params[dynamic[2]!];
          return Array.isArray(value) ? value.map(String) : [String(value)];
        });

/** [href]'s path, without its query or hash, as decoded segments. */
const hrefSegments = (href: string): string[] =>
  href
    .split(/[?#]/)[0]!
    .split("/")
    .filter((part) => part !== "")
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });

/**
 * Whether the route [routeKey] that a `PRELOAD` added to [root] (expo-router's `routePreloaded`
 * report, which names no href) is the screen of [href]: the path its route names spell from the
 * root, with their params in place of `[param]` segments, down its own focused routes (or a
 * leaf's `path`, when it carries one). Lets a caller give each report to its own `PRELOAD`.
 */
export const preloadIsFor = (root: unknown, routeKey: string, href: string): boolean => {
  const chain = chainTo(root, routeKey);
  if (chain === null) return false;
  for (let route = focusedOf(chain[chain.length - 1]!.state); route !== undefined;) {
    chain.push(route);
    route = focusedOf(route.state);
  }
  const wanted = hrefSegments(href);
  const leafPath = chain[chain.length - 1]!.path;
  if (typeof leafPath === "string") return hrefSegments(leafPath).join("/") === wanted.join("/");
  const params: Record<string, unknown> = {};
  for (const route of chain) Object.assign(params, recordOf(route.params));
  return chain.flatMap((route) => nameSegments(route.name, params)).join("/") === wanted.join("/");
};
