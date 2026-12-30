/**
 * The show check: asks the sync service's show routes about each shows-level artist
 * whose shows are due and saves the answers. The phone and the desktop run this one check;
 * each gives its own settings, session and way to reach the service.
 */
import {
  dueShowChecks,
  refreshedShows,
  showsPath,
  showsResponse,
  showCheckDay,
  showChecksLeftToday,
  type FollowCheckContext,
} from "@wave/core";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type { FollowStore } from "./followStore.ts";
import { checkArtistShows } from "./showsCheck.ts";
import { calendarRevision, showWrites } from "./refreshWeeklyShows.ts";

export interface FollowShowsPorts {
  /** Whether this build can reach the service at all. */
  readonly configured: boolean;
  /** Followed artists' switch, read again before each step. */
  readonly enabled: () => boolean;
  /** The country shows are looked up in, read again before each step; "" for none. */
  readonly country: () => string;
  readonly signedIn: () => Promise<boolean>;
  readonly online: () => boolean;
  /** Artists asked about today (UTC), toward the service's daily limit. */
  readonly checksToday: {
    readonly get: () => { readonly day: number; readonly count: number } | null;
    readonly set: (value: { readonly day: number; readonly count: number }) => void;
  };
  /**
   * One GET to the service with the account's session (`askWaveService`); rejects on any
   * refusal. A session that is gone (`ERR_WAVE_SIGNED_OUT`, `ERR_WAVE_SESSION_ENDED`) or a
   * limit the service answers ends the whole check.
   */
  readonly ask: (path: string) => Promise<unknown>;
  /** Waits for a quiet moment before each request. */
  readonly settle?: Effect.Effect<void>;
  /** 600 ms keeps checks below 100 of the session's 120 requests/minute. */
  readonly pause?: Duration.Input;
  /** Hears each save of an artist's shows. */
  readonly saved?: () => void;
}

/** A refusal that stops the whole check, so no other artist is asked. */
class CheckStops extends Error {}
const stops = (cause: unknown): boolean => {
  const { code, status } = (cause ?? {}) as Record<string, unknown>;
  return code === "ERR_WAVE_SIGNED_OUT" || code === "ERR_WAVE_SESSION_ENDED" || status === 429;
};

/**
 * Signed out it asks nothing; a session that ends meanwhile or a limit the service answers
 * stops it. Artists never checked go first, then the oldest checks (Core's `dueShowChecks`),
 * and it stops without asking once today's artists reach the service's daily limit
 * (`showChecksLeftToday`). One check runs at a time; a second one meanwhile does nothing.
 * Succeeds with whether it saved anything.
 */
export const followShowsCheck = (ports: FollowShowsPorts) => {
  const allowed = (country: string) =>
    ports.configured && ports.enabled() && country === ports.country();
  const request = (path: string) =>
    Effect.tryPromise({
      try: () => ports.ask(path),
      catch: (cause) => (stops(cause) ? new CheckStops() : cause),
    }).pipe(Effect.timeout("20 seconds"));
  const count = Effect.sync(() => {
    const day = showCheckDay(Date.now());
    const asked = ports.checksToday.get();
    ports.checksToday.set({ day, count: asked?.day === day ? asked.count + 1 : 1 });
  });
  let checking = false;
  return <E>(store: FollowStore<E>, context: FollowCheckContext = "home") =>
    Effect.suspend(() => {
      let changed = false;
      return Effect.acquireUseRelease(
        Effect.sync(() => {
          if (checking) return false;
          checking = true;
          return true;
        }),
        (acquired) =>
          !acquired
            ? Effect.void
            : Effect.gen(function* () {
                const country = ports.country();
                if (!country || !allowed(country)) return;
                if (!(yield* Effect.promise(ports.signedIn))) return;
                let stopped = false;
                const follows = yield* store.listFollows;
                let revision = calendarRevision();
                let cache = yield* store.followShowCache;
                const due = dueShowChecks({
                  follows,
                  showChecks: cache.artists,
                  country,
                  now: Date.now(),
                  context,
                });
                for (const follow of due) {
                  if (!allowed(country) || stopped) return;
                  if (showChecksLeftToday(ports.checksToday.get(), Date.now()) === 0) return;
                  if (revision !== calendarRevision()) {
                    revision = calendarRevision();
                    cache = yield* store.followShowCache;
                  }
                  // A newer calendar may have replaced or cancelled a show during the request.
                  // Leave a stale check due instead of writing the old snapshot back.
                  const save = (row: Parameters<typeof store.saveFollowShows>[0]) =>
                    showWrites.withPermits(1)(
                      Effect.gen(function* () {
                        if (revision !== calendarRevision() || !allowed(country))
                          return yield* Effect.fail(new Error("Stale show check"));
                        yield* store.saveFollowShows(row);
                      }),
                    );
                  const previous = cache.artists.find((a) => a.key === follow.key);
                  let counted = false;
                  yield* Effect.gen(function* () {
                    const ask = (path: string) =>
                      Effect.gen(function* () {
                        if (!ports.online()) return yield* Effect.fail(new Error("Offline"));
                        yield* Effect.sleep(ports.pause ?? "600 millis");
                        if (ports.settle) yield* ports.settle;
                        if (stopped || !allowed(country))
                          return yield* Effect.fail(new Error("Not allowed"));
                        // Offline it fails without asking, so it doesn't count.
                        if (!ports.online()) return yield* Effect.fail(new Error("Offline"));
                        if (!counted) {
                          counted = true;
                          yield* count;
                        }
                        return yield* request(path).pipe(
                          Effect.tapError((error) =>
                            Effect.sync(() => {
                              if (error instanceof CheckStops) stopped = true;
                            }),
                          ),
                        );
                      });
                    const cached = previous?.country === country ? previous.shows : [];
                    // Older databases require a string. An empty id retries the lookup next time.
                    let attractionId = previous?.attractionId ?? "";
                    const tm = yield* checkArtistShows(
                      { key: follow.key, name: follow.name, attractionId: attractionId || null },
                      country,
                      {
                        request: (path) => ask(path).pipe(Effect.orElseSucceed(() => null)),
                        keepAttraction: (id) => {
                          attractionId = id;
                          return save({
                            key: follow.key,
                            attractionId,
                            country,
                            shows: cached,
                            checkedAt: 0,
                          });
                        },
                      },
                    );
                    if (stopped) return;
                    const extra = showsResponse(
                      yield* ask(showsPath(follow.name, country)).pipe(
                        Effect.orElseSucceed(() => null),
                      ),
                      follow.key,
                    );
                    if (tm === null && extra === null) return;
                    const shows = refreshedShows(
                      cached,
                      tm?.shows ?? null,
                      extra,
                      country,
                      Date.now(),
                    );
                    if (!allowed(country)) return;
                    const current = yield* store.getFollow(follow.name);
                    if (current?.level !== "shows" || current.followedAt !== follow.followedAt)
                      return;
                    yield* save({
                      key: follow.key,
                      attractionId,
                      country,
                      shows,
                      checkedAt: Date.now(),
                    });
                    changed = true;
                    yield* Effect.sync(() => ports.saved?.());
                  }).pipe(Effect.ignore);
                }
              }),
        (acquired) =>
          Effect.sync(() => {
            if (acquired) checking = false;
          }),
      ).pipe(Effect.map(() => changed));
    });
};
