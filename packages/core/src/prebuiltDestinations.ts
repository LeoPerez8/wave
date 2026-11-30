/**
 * What Wave builds before its first tap (#1607, proposals 8 and 11 of #1599): the bar's other
 * tabs, so a first visit is a kept switch, and the fixed destinations the screen in front reaches,
 * so their push lands on a built screen. The app builds one per quiet turn, in a transition, and
 * asks again; this rule says which one and what to drop so the built pushes stay under the cap.
 */
import type { TabBar, TabBarTab } from "./tabBar.ts";

/** A pushed screen that takes no params: its path, and the root stack's route name for it. */
export interface FixedDestination {
  readonly path: string;
  readonly route: string;
}

/** How many pushed destinations may stay built ahead at once (two, to start). */
export const PREBUILT_LIMITS = { pushes: 2 } as const;
export type PrebuiltLimits = { readonly pushes: number };

const destination = (path: string): FixedDestination => {
  const route = path.slice(1);
  // A folder's own screen is its `index` route.
  return { path, route: route === "settings" ? "settings/index" : route };
};

/**
 * Per screen in front, the fixed destinations it reaches, most used first. DJ is left out: its
 * screen reads the Library's snapshot and asks for similar songs as it mounts, which is the
 * open's own work, not render. Discover is a redirect to Home's section and draws nothing.
 * Settings' pages are the two that only show settings (no reads at mount).
 */
const FIXED_DESTINATIONS: Readonly<Record<string, readonly FixedDestination[]>> = {
  "/": [destination("/settings")],
  "/settings": [destination("/settings/appearance"), destination("/settings/playback")],
};

/** The fixed destinations [front] (a path) reaches, most used first; none for most screens. */
export const fixedDestinationsFrom = (front: string): readonly FixedDestination[] =>
  FIXED_DESTINATIONS[front] ?? [];

/** What the app knows when it asks for the next thing to build. */
export interface PrebuildState {
  /** The path of the screen in front. */
  readonly front: string;
  readonly bar: TabBar;
  /** The tabs built already, warmed ahead or visited. Home is always built. */
  readonly builtTabs: readonly TabBarTab[];
  /** The most tabs kept mounted, the shown one included (`TabScreens.retain`). */
  readonly retain: number;
  /** The root stack's routes built ahead and not shown yet, oldest first. */
  readonly preloaded: readonly string[];
  /** The root stack's routes open now, the one in front included. */
  readonly open: readonly string[];
}

/** One thing to build: a tab, or a pushed destination with the preloaded routes to drop first. */
export type Prebuild =
  | { readonly kind: "tab"; readonly tab: TabBarTab }
  | {
      readonly kind: "push";
      readonly path: string;
      readonly route: string;
      readonly drop: readonly string[];
    };

/** The tabs to build ahead, in order: Search first (#1438), then the bar's others in its order. */
const tabOrder = (bar: TabBar): readonly TabBarTab[] => [
  ...bar.filter((tab) => tab === "search"),
  ...bar.filter((tab) => tab !== "search" && tab !== "index"),
];

const nextTab = (state: PrebuildState): TabBarTab | null => {
  const kept = new Set<TabBarTab>(["index", ...state.builtTabs]);
  if (kept.size >= state.retain) return null;
  return tabOrder(state.bar).find((tab) => !kept.has(tab)) ?? null;
};

/**
 * The next thing to build ahead, or null when nothing is left for this screen. Tabs come first
 * (they are reachable from every tab and kept anyway once visited), then the destinations of the
 * screen in front. A push past [limits]' cap drops the oldest preloaded routes this screen doesn't
 * reach; a route open in the stack is never dropped (the stack's removal goes by name), and when
 * not enough can go, nothing is built.
 */
export const nextPrebuild = (
  state: PrebuildState,
  limits: PrebuiltLimits = PREBUILT_LIMITS,
): Prebuild | null => {
  const tab = nextTab(state);
  if (tab !== null) return { kind: "tab", tab };
  const wanted = fixedDestinationsFrom(state.front).slice(0, Math.max(0, limits.pushes));
  const next = wanted.find(
    ({ route }) => !state.preloaded.includes(route) && !state.open.includes(route),
  );
  if (next === undefined) return null;
  const over = state.preloaded.length + 1 - limits.pushes;
  if (over <= 0) return { kind: "push", path: next.path, route: next.route, drop: [] };
  const droppable = state.preloaded.filter(
    (route) => !state.open.includes(route) && !wanted.some((want) => want.route === route),
  );
  if (droppable.length < over) return null;
  return { kind: "push", path: next.path, route: next.route, drop: droppable.slice(0, over) };
};
