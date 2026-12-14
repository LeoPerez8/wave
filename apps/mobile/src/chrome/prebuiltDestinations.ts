/**
 * The bar's other tabs and the fixed destinations of the screen in front, built before their
 * first tap (#1607): a first visit to a tab is then a kept switch, and a push to Settings lands on
 * a built screen. One per quiet turn (#1593's gate on a weak phone, then a free turn), in a
 * transition, so a touch meanwhile goes first. Core's `nextPrebuild` says what and caps the
 * pushed screens kept built; a preloaded screen isn't focused, so its per-show reads (Settings'
 * accounts, `useFocusEffect`) still run when it shows.
 */
import { TAB_PATH, type Prebuild, type PrebuildState, type TabBarTab } from "@wave/core";
import * as Effect from "effect/Effect";
import { router } from "expo-router";
import { navigationRef } from "expo-router/build/global-state/navigationRef";
import { startTransition } from "react";

import "@/home/homeWorkQuiet";
import { homeWork } from "@/home/homeWork";
import { whenFree } from "@/lib/backgroundWork";
import { restPrefetchReporting } from "@/lib/prefetchOnRest";
import { currentPath, subscribeCurrentRoute } from "@/library/routes";
import { getTabBar } from "@/settings/tabBar";

import { createPrebuilder } from "./prebuilder";
import { nativeTabs, TAB_SCREENS, warmTabScreen, warmedTabs } from "./tabScreens";

/** The parts of a navigator's state read here. */
interface StackState {
  readonly key?: string;
  readonly index?: number;
  readonly routes: readonly { readonly name: string; readonly state?: StackState }[];
}

const TABS = "(tabs)";
const isTab = (name: string): name is TabBarTab => name in TAB_PATH;

/** The root stack's state: the one holding the tabs, under expo-router's own root route. */
const rootStack = (): StackState | null => {
  if (!navigationRef.isReady()) return null;
  let state: StackState | undefined = navigationRef.getRootState() as StackState | undefined;
  while (state !== undefined) {
    if (state.routes.some((route) => route.name === TABS)) return state;
    state = state.routes.length === 1 ? state.routes[0]?.state : undefined;
  }
  return null;
};

const prebuildState = (): PrebuildState | null => {
  const stack = rootStack();
  if (stack === null) return null;
  const index = stack.index ?? stack.routes.length - 1;
  const names = stack.routes.map((route) => route.name);
  // The tab navigator holds routes only for the tabs visited or preloaded.
  const visited = (stack.routes.find((route) => route.name === TABS)?.state?.routes ?? [])
    .map((route) => route.name)
    .filter(isTab);
  return {
    front: currentPath(),
    bar: getTabBar(),
    builtTabs: [...new Set([...warmedTabs(), ...visited])],
    retain: nativeTabs ? 0 : TAB_SCREENS.retain,
    preloaded: names.slice(index + 1),
    open: names.slice(0, index + 1),
  };
};

const build = (step: Prebuild): void => {
  if (step.kind === "tab") {
    startTransition(() => warmTabScreen(step.tab));
    return;
  }
  // A rest's build that hasn't reported its route would take this one's report for its own.
  if (restPrefetchReporting()) return;
  const key = rootStack()?.key;
  // The stack's own removal (expo-router 58 has no "remove this preloaded route"): by name, never
  // an open screen, which Core already left out of the drop.
  if (step.drop.length > 0 && key !== undefined)
    navigationRef.dispatch({
      type: "REMOVE_ROUTES",
      payload: { routeNames: [...step.drop] },
      target: key,
    });
  startTransition(() => router.prefetch(step.path as Parameters<typeof router.prefetch>[0]));
};

/** The quiet a weak phone waits for between taps, then a free turn. */
const quietTurn = (run: () => void): (() => void) => {
  let cancelled = false;
  let cancelFree: (() => void) | undefined;
  void Effect.runPromise(homeWork.quietTurn).then(
    () => {
      if (!cancelled) cancelFree = whenFree(run, "prebuiltDestinations");
    },
    () => {},
  );
  return () => {
    cancelled = true;
    cancelFree?.();
  };
};

const prebuilder = createPrebuilder({
  state: prebuildState,
  turn: quietTurn,
  routeChanged: subscribeCurrentRoute,
  build,
});

/** Starts building ahead; started in a startup slot (`afterFirstSettled`). Returns the stop. */
export const startPrebuiltDestinations = (): (() => void) => prebuilder.start();
