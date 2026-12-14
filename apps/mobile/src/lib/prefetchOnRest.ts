import {
  createPrefetchKeeper,
  prefetchedDrop,
  preloadIsFor,
  type PrefetchNavigatorState,
} from "@wave/core";
import { router as expoRouter, unstable_navigationEvents } from "expo-router";
import { navigationRef } from "expo-router/build/global-state/navigationRef";

import { appLog } from "@/log/appLog";

/**
 * Builds the screen a tile or row opens while the finger rests on it (#1603), through
 * expo-router's `router.prefetch` (a `PRELOAD`, which expo-router applies in a transition), so
 * the push at the lift adopts it. Core's keeper holds at most one (`createPrefetchKeeper`);
 * this drops the others from the stack that preloaded them (`prefetchedDrop`).
 *
 * A push adopts a ready screen immediately. Only subsequent speculative work
 * waits for a route report. Navigation never waits on a preload.
 */
const REPORT_TIMEOUT_MS = 400;

const keeper = createPrefetchKeeper();

// One slot each: the keeper keeps at most one screen, and a rest dispatches no `PRELOAD` while
// another hasn't reported, so none of these holds more than one href.

/** The kept href's preloaded route, once its build committed (`routePreloaded`). */
let built: { readonly href: string; readonly routeKey: string } | null = null;
/**
 * The href whose `PRELOAD` was dispatched last and hasn't reported its route, for at most
 * [REPORT_TIMEOUT_MS] (expo-router reports only a `PRELOAD` it applies: a refused or overtaken one
 * never does). Then it is [late]: its report, if one still comes, is dropped unless kept.
 */
let reporting: { readonly href: string; readonly timer: Timer } | null = null;
let late: string | null = null;
let expiry: Timer | undefined;
let listening = false;

type Timer = ReturnType<typeof setTimeout>;

/** Drops the preloaded route [routeKey] from the stack that preloaded it. */
const dropRoute = (routeKey: string): void => {
  const root = navigationRef.current?.getRootState() as PrefetchNavigatorState | undefined;
  if (root === undefined) return;
  const removal = prefetchedDrop(root, routeKey);
  if (removal === null) return;
  navigationRef.current?.dispatch({
    type: "REMOVE_ROUTES",
    payload: { routeNames: [removal.routeName] },
    target: removal.target,
  });
};

/** Drops [href]'s screen; one that hasn't reported yet is dropped as it reports (`listen`). */
const drop = (href: string): void => {
  if (built?.href !== href) return;
  const { routeKey } = built;
  built = null;
  dropRoute(routeKey);
};

/** Stops waiting for [href]'s report: one still to come is then [late]. */
const stopReporting = (href: string, stillWanted: boolean): void => {
  if (reporting?.href !== href) return;
  clearTimeout(reporting.timer);
  reporting = null;
  late = stillWanted ? href : null;
};

const scheduleExpiry = (): void => {
  clearTimeout(expiry);
  const due = keeper.expireDueAt();
  if (due === null) return;
  expiry = setTimeout(
    () => {
      const expired = keeper.expire(performance.now());
      if (expired !== null) {
        appLog("info", "WavePrefetch", `Dropped ${expired}: not opened`);
        drop(expired);
      }
      scheduleExpiry();
    },
    Math.max(0, due - performance.now()),
  );
};

const listen = (): void => {
  if (listening) return;
  listening = true;
  unstable_navigationEvents.addListener("routePreloaded", ({ routeKey, state }) => {
    // The report names a route, not the href: it is this rest's only if that route spells it.
    const href = [reporting?.href, late].find(
      (candidate): candidate is string =>
        candidate != null && preloadIsFor(state, routeKey, candidate),
    );
    if (href === undefined) return;
    if (reporting?.href === href) stopReporting(href, false);
    else late = null;
    // Dropped (a scroll, an expiry, another rest or push) before it reported.
    if (keeper.kept() !== href) {
      dropRoute(routeKey);
      return;
    }
    built = { href, routeKey };
  });
};

/**
 * Whether a rest's build hasn't reported its route yet. Another `PRELOAD` meanwhile could build
 * over it, so other prefetches wait (#1607), for at most [REPORT_TIMEOUT_MS].
 */
export const restPrefetchReporting = (): boolean => reporting !== null;

/**
 * The finger rested on a tile or row that opens [href]: builds that screen, dropping the one
 * built before. [prepare] runs first: what the screen reads as it mounts (the row the list
 * knew). Returns what a scroll taking the touch calls, to drop it again.
 */
export const prefetchOnRest = (href: string, prepare?: () => void): (() => void) => {
  listen();
  if (reporting !== null && keeper.kept() !== href) {
    // Another build hasn't reported: this rest builds nothing, and the one kept is let go.
    abandonRest();
    return () => {};
  }
  const { prefetch, drop: previous } = keeper.rest(href, performance.now());
  if (previous !== null) drop(previous);
  if (prefetch !== null) {
    prepare?.();
    if (late === prefetch) late = null;
    const timer = setTimeout(() => {
      stopReporting(prefetch, true);
    }, REPORT_TIMEOUT_MS);
    reporting = { href: prefetch, timer };
    expoRouter.prefetch(prefetch as Parameters<typeof expoRouter.prefetch>[0]);
  }
  scheduleExpiry();
  return () => {
    const scrolled = keeper.scrolled(href);
    if (scrolled !== null) drop(scrolled);
    scheduleExpiry();
  };
};

/** Back cannot adopt a resting finger's destination. Keep listening for a
 * pending build so its eventual report removes only the unused route. */
export const abandonRest = (): void => {
  const href = keeper.kept();
  if (href === null) return;
  if (keeper.scrolled(href) !== null) drop(href);
  scheduleExpiry();
};

/** Push immediately, dropping an unrelated route and discarding a late preload report. */
export const navigateAdopting = (href: string, push: () => void): void => {
  const { drop: stale } = keeper.navigating(href);
  scheduleExpiry();
  if (stale !== null) drop(stale);
  if (built?.href === href) built = null;
  if (reporting?.href === href) stopReporting(href, true);
  push();
};
