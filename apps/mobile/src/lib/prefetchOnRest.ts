import {
  createPrefetchKeeper,
  prefetchedDrop,
  preloadIsFor,
  type PrefetchNavigatorState,
} from "@wave/core";
import { router as expoRouter, unstable_navigationEvents } from "expo-router";
import { navigationRef } from "expo-router/build/global-state/navigationRef";

import { appLog } from "@/log/appLog";
import { PERF_ENABLED } from "@/perf/perf";

/**
 * Builds the screen a tile or row opens while the finger rests on it (#1603), through
 * expo-router's `router.prefetch` (a `PRELOAD`, which expo-router applies in a transition), so
 * the push at the lift adopts it. Core's keeper holds at most one (`createPrefetchKeeper`);
 * this drops the others from the stack that preloaded them (`prefetchedDrop`).
 *
 * A push that adopts the kept screen waits for its build to commit, up to [ADOPT_WAIT_MS]: an
 * urgent push dispatched while the transition still renders would throw that render away and
 * build the screen again from nothing.
 */
const ADOPT_WAIT_MS = 400;

const keeper = createPrefetchKeeper();

// One slot each: the keeper keeps at most one screen, and a rest dispatches no `PRELOAD` while
// another hasn't reported, so none of these holds more than one href.

/** The kept href's preloaded route, once its build committed (`routePreloaded`). */
let built: { readonly href: string; readonly routeKey: string } | null = null;
/** The push waiting for its href's build to commit. */
let waiting: { readonly href: string; readonly push: () => void; readonly timer: Timer } | null =
  null;
/**
 * The href whose `PRELOAD` was dispatched last and hasn't reported its route, for at most
 * [ADOPT_WAIT_MS] (expo-router reports only a `PRELOAD` it applies: a refused or overtaken one
 * never does). Then it is [late]: its report, if one still comes, is dropped unless kept.
 */
let reporting: { readonly href: string; readonly timer: Timer } | null = null;
let late: string | null = null;
let builtAt: { readonly href: string; readonly at: number } | null = null;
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
  if (builtAt?.href === href) builtAt = null;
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
    if (waiting?.href === href) {
      const { push, timer } = waiting;
      waiting = null;
      clearTimeout(timer);
      push();
      return;
    }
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
 * over it, so other prefetches wait (#1607), for at most [ADOPT_WAIT_MS].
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
    const left = keeper.kept();
    if (left !== null && keeper.scrolled(left) !== null) drop(left);
    scheduleExpiry();
    return () => {};
  }
  const { prefetch, drop: previous } = keeper.rest(href, performance.now());
  if (previous !== null) drop(previous);
  if (prefetch !== null) {
    prepare?.();
    if (late === prefetch) late = null;
    const timer = setTimeout(() => {
      if (waiting?.href !== prefetch) stopReporting(prefetch, true);
    }, ADOPT_WAIT_MS);
    reporting = { href: prefetch, timer };
    builtAt = { href: prefetch, at: performance.now() };
    expoRouter.prefetch(prefetch as Parameters<typeof expoRouter.prefetch>[0]);
  }
  scheduleExpiry();
  return () => {
    const scrolled = keeper.scrolled(href);
    if (scrolled !== null) drop(scrolled);
    scheduleExpiry();
  };
};

/**
 * Runs [push], a navigation to [href]: at once, unless it adopts the screen kept for it whose
 * build hasn't committed yet; then once it has, or after [ADOPT_WAIT_MS]. A kept screen for
 * anything else is dropped before it, so the stack can't adopt it for this push.
 */
export const navigateAdopting = (href: string, push: () => void): void => {
  const { adopted, drop: stale } = keeper.navigating(href);
  scheduleExpiry();
  if (stale !== null) drop(stale);
  // Internal comparison builds measure the tap-to-screen path itself. A rest prefetch is only
  // speculative work: waiting for its route event adds up to 400 ms before the real navigation
  // is even dispatched. Let Expo adopt a route that is ready, but always dispatch the navigation
  // immediately while comparing. Any later route report is treated as an obsolete preload and
  // removed by the listener below when it is still outside the active stack.
  if (PERF_ENABLED) {
    if (built?.href === href) built = null;
    if (reporting?.href === href) stopReporting(href, true);
    push();
    return;
  }
  if (!adopted) {
    push();
    return;
  }
  const started = builtAt?.href === href ? builtAt.at : undefined;
  builtAt = null;
  const ahead =
    started === undefined
      ? ""
      : ` ${Math.round(performance.now() - started)} ms after its build began`;
  if (late === href) late = null;
  if (built?.href === href || reporting?.href !== href) {
    built = null;
    appLog("info", "WavePrefetch", `Push to ${href} adopted its built screen${ahead}`);
    push();
    return;
  }
  appLog("info", "WavePrefetch", `Push to ${href} waits for its build${ahead}`);
  const timer = setTimeout(() => {
    if (waiting?.href !== href) return;
    waiting = null;
    // The push adopts whatever it finds; a report after it is no longer this rest's.
    stopReporting(href, false);
    appLog("info", "WavePrefetch", `Push to ${href} stopped waiting for its build`);
    push();
  }, ADOPT_WAIT_MS);
  waiting = { href, push, timer };
};
