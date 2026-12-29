import {
  createLibraryQueries,
  createRecentKeeps,
  type LibraryQueryState,
  type LibraryQueryTraits,
  type LibraryReads,
} from "@wave/core";
import type * as Effect from "effect/Effect";
import { useCallback, useContext, useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { firstContentShown, inSlice } from "@/lib/backgroundWork";
import { useReadEachRender } from "@/lib/readEachRender";
import { CoveredByNowPlaying, useScreenSight } from "@/lib/screenSight";
import { attachInSight } from "@/lib/sight";
import { registerPerfMeta } from "@/perf/perf";

import { onLibraryChange } from "./libraryChanges";
import type { Stats } from "@/stats/Stats";

import type { LibraryStore, LibraryStoreError } from "./LibraryStore";

import { appRuntime } from "./runtime";

/**
 * A Library query that screens share: one read serves every screen showing
 * [key], and only changes reaching [reads] re-read it (Core's
 * `createLibraryQueries`). The same key must always read the same thing:
 * put every parameter in it (`album:12`).
 */
/** What a query may read: the Library, or Stats over it (`stats/hooks.ts`). */
export type LibraryQueryServices = LibraryStore | Stats;

export interface LibraryQuery<A> {
  readonly key: string;
  readonly reads: LibraryReads;
  readonly read: Effect.Effect<A, LibraryStoreError, LibraryQueryServices>;
  readonly traits: LibraryQueryTraits<A>;
}

/** Declares a shared Library query. Make it once (a module constant, or `useMemo` over its key). */
export const libraryQuery = <A>(
  key: string,
  reads: LibraryReads,
  read: Effect.Effect<A, LibraryStoreError, LibraryQueryServices>,
  traits: LibraryQueryTraits<A> = {},
): LibraryQuery<A> => ({ key, reads, read, traits });

type AnyQuery = LibraryQuery<unknown>;

/** What each key reads, while the registry holds it. */
const definitions = new Map<string, AnyQuery>();
let stopFollowing: (() => void) | null = null;

const registry = createLibraryQueries<unknown>({
  now: Date.now,
  schedule: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  read: (key, settle) => {
    // Reads are synchronous SQLite under the Effect: start them outside whatever asked
    // (a writer's call, a navigation or Now Playing listener), never inside it.
    setTimeout(() => {
      const definition = definitions.get(key);
      if (definition === undefined) {
        settle({ ok: false });
        return;
      }
      appRuntime.runPromise(definition.read).then(
        // The screens' listeners run here, after the read's await: a named slice (#1359).
        (value) => inSlice("Library query", () => settle({ ok: true, value })),
        // Keep showing the last good result; scan errors surface in the banner.
        () => settle({ ok: false }),
      );
    }, 0);
  },
  dropped: (key) => {
    definitions.delete(key);
    if (definitions.size === 0) {
      stopFollowing?.();
      stopFollowing = null;
    }
  },
});

// Kept queries wait out plays while Wave is on screen, catch up at most once when leaving,
// and do not continuously re-read on song changes while backgrounded (#1489, #2173).
const away = (state: string | null | undefined): boolean => state === "background";
registry.away(away(AppState.currentState));
AppState.addEventListener("change", (state) => registry.away(away(state)));

registerPerfMeta("libraryQueries", () => ({ ...registry.stats() }));

const NONE = (): undefined => undefined;
const idle = () => () => {};

/**
 * Runs a Library query for the calling screen and returns its result, or
 * [initial] until the first one. A null query asks nothing: [initial] stands.
 *
 * - Screens showing the same query share its result and its reads.
 * - It re-reads when a Library change reaches its reads: an edit at once,
 *   scan batches at most every 1.5 s. While the screen is out of sight
 *   (another tab, a pushed screen, Now Playing over it, the app in the
 *   background) it doesn't re-read;
 *   it catches up once when the screen comes back.
 */
export const useLibraryQuery = <A>(query: LibraryQuery<A> | null, initial: A): A => {
  const definition: AnyQuery | null = query;
  const sight = useScreenSight();

  const subscribe = useCallback(
    (onChange: () => void) => {
      if (definition === null) return idle();
      const { key } = definition;
      definitions.set(key, definition);
      stopFollowing ??= onLibraryChange(registry.change);
      return attachInSight(registry, key, definition.reads, sight, onChange, definition.traits);
    },
    [definition, sight],
  );
  const key = definition?.key;
  const snapshot = useSyncExternalStore(
    subscribe,
    key === undefined ? NONE : () => registry.current(key) ?? registry.state(key),
  );
  const current = typeof snapshot === "string" ? undefined : snapshot;

  // The first result an app screen in sight shows lets startup work go (src/lib/backgroundWork.ts).
  const coverable = useContext(CoveredByNowPlaying);
  const shown = current !== undefined;
  useEffect(() => {
    if (shown && coverable && sight.visible()) firstContentShown();
  }, [shown, coverable, sight]);

  return current === undefined ? initial : (current.value as A);
};

/**
 * Holds [query] ready in memory for the screens that will show it (#1352,
 * Core's `keep`): read now, re-read as the Library changes whether or not a
 * screen shows it, so opening one draws its result and reads nothing. Plays
 * are the exception (`waitsForSight`, #1489): a screen showing it reads them
 * when it comes into sight, starting from the kept result, and Wave reads
 * them once it leaves the screen.
 * Returns the release. What's kept, and its bound, is `readyScreens.ts`'s.
 */
export const keepLibraryQuery = <A>(query: LibraryQuery<A>): (() => void) => {
  const definition: AnyQuery = query as AnyQuery;
  definitions.set(definition.key, definition);
  stopFollowing ??= onLibraryChange(registry.change);
  return registry.keep(definition.key, definition.reads, definition.traits);
};

/** Read an already mounted route's result without starting or retaining another query. */
export const peekLibraryQuery = <A>(query: LibraryQuery<A>): A | undefined =>
  registry.current(query.key)?.value as A | undefined;

/** How many pushed screens opened last stay kept for a quick return (`keepRecentlyOpened`). */
const RECENT_SCREENS_KEPT = 8;

const recentQueries = new Map<string, AnyQuery>();
const recentKeeps = createRecentKeeps<string>({
  max: RECENT_SCREENS_KEPT,
  keep: (key) => {
    const query = recentQueries.get(key);
    const release = query === undefined ? () => {} : keepLibraryQuery(query);
    return () => {
      recentQueries.delete(key);
      release();
    };
  },
});

/**
 * A pushed screen showing [query] was opened: its data stays kept (`keepLibraryQuery`)
 * for a quick return, among the `RECENT_SCREENS_KEPT` opened last.
 */
export const keepRecentlyOpened = <A>(query: LibraryQuery<A>): void => {
  if (!recentQueries.has(query.key)) recentQueries.set(query.key, query as AnyQuery);
  recentKeeps.touch(query.key);
};

/** Whether a screen in sight shows [key]'s shared query right now. */
export const libraryQueryInSight = (key: string): boolean => registry.inSight(key);

/**
 * [query]'s result once it is read, without showing it: what a kept query
 * that others are picked from (Library › Playlists) holds. Undefined when its
 * read failed.
 */
export const libraryQueryResult = <A>(query: LibraryQuery<A>): Promise<A | undefined> =>
  new Promise((resolve) => {
    const definition: AnyQuery = query as AnyQuery;
    definitions.set(definition.key, definition);
    stopFollowing ??= onLibraryChange(registry.change);
    let consumer: { readonly detach: () => void } | null = null;
    let done = false;
    const finish = (): void => {
      if (done) return;
      const state = registry.state(definition.key);
      if (state === "loading") return;
      done = true;
      resolve(registry.current(definition.key)?.value as A | undefined);
      // Outside the registry's own call.
      void Promise.resolve().then(() => consumer?.detach());
    };
    consumer = registry.attach(definition.key, definition.reads, {
      ...definition.traits,
      visible: false,
      onChange: finish,
      onStateChange: finish,
    });
    finish();
  });

/**
 * Whether the calling screen's query [key] is still in its first read, failed it, or has a result
 * (an empty list may only stand for one not read yet). The screen's own `useLibraryQuery`
 * re-renders it as this changes; a child showing it is given the state, not the key (#2641).
 */
export const useLibraryQueryState = (key: string): LibraryQueryState =>
  useReadEachRender(() => registry.state(key));

/** Explicit recovery for just this failed first read. Existing content stays on screen. */
export const retryLibraryQuery = (key: string): void => registry.retry(key);
