import { createPrefetchKeeper, prefetchedDrop, type PrefetchNavigatorState } from "@wave/core";
import { router as expoRouter, unstable_navigationEvents } from "expo-router";
import { navigationRef } from "expo-router/build/global-state/navigationRef";

import { appLog } from "@/log/appLog";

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

/** The preloaded route of each prefetched href, once its build committed (`routePreloaded`). */
const routeKeys = new Map<string, string>();
/** Pushes waiting for their href's build to commit. */
const waiting = new Map<
  string,
  { readonly push: () => void; readonly timer: ReturnType<typeof setTimeout> }
>();
/** Prefetched hrefs dropped before their build reported its route: dropped as it does. */
const dropOnArrival = new Set<string>();
/** The href whose `PRELOAD` was dispatched last and hasn't reported its route yet. */
let reporting: string | null = null;
const builtAt = new Map<string, number>();
let expiry: ReturnType<typeof setTimeout> | undefined;
let listening = false;

const drop = (href: string): void => {
  builtAt.delete(href);
  const routeKey = routeKeys.get(href);
  if (routeKey === undefined) {
    if (reporting === href) dropOnArrival.add(href);
    return;
  }
  routeKeys.delete(href);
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
  unstable_navigationEvents.addListener("routePreloaded", ({ routeKey }) => {
    const href = reporting;
    if (href === null) return;
    reporting = null;
    routeKeys.set(href, routeKey);
    if (dropOnArrival.delete(href)) {
      drop(href);
      return;
    }
    const push = waiting.get(href);
    if (push !== undefined) {
      waiting.delete(href);
      routeKeys.delete(href);
      clearTimeout(push.timer);
      push.push();
    }
  });
};

/**
 * Whether a rest's build hasn't reported its route yet. Another `PRELOAD` meanwhile would be
 * taken for it (`routePreloaded` names no href), so other prefetches wait (#1607).
 */
export const restPrefetchReporting = (): boolean => reporting !== null;

/**
 * The finger rested on a tile or row that opens [href]: builds that screen, dropping the one
 * built before. [prepare] runs first: what the screen reads as it mounts (the row the list
 * knew). Returns what a scroll taking the touch calls, to drop it again.
 */
export const prefetchOnRest = (href: string, prepare?: () => void): (() => void) => {
  listen();
  const { prefetch, drop: previous } = keeper.rest(href, performance.now());
  if (previous !== null) drop(previous);
  if (prefetch !== null) {
    prepare?.();
    reporting = prefetch;
    builtAt.set(prefetch, performance.now());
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
  if (!adopted) {
    push();
    return;
  }
  const started = builtAt.get(href);
  builtAt.delete(href);
  const ahead =
    started === undefined
      ? ""
      : ` ${Math.round(performance.now() - started)} ms after its build began`;
  if (routeKeys.has(href) || reporting !== href) {
    routeKeys.delete(href);
    appLog("info", "WavePrefetch", `Push to ${href} adopted its built screen${ahead}`);
    push();
    return;
  }
  appLog("info", "WavePrefetch", `Push to ${href} waits for its build${ahead}`);
  const timer = setTimeout(() => {
    if (!waiting.delete(href)) return;
    appLog("info", "WavePrefetch", `Push to ${href} stopped waiting for its build`);
    push();
  }, ADOPT_WAIT_MS);
  waiting.set(href, { push, timer });
};
