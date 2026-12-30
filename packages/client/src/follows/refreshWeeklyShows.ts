import { refreshedShows, weeklyCalendarResponse, type FollowedArtist } from "@wave/core";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { WaveServiceRefusal } from "../askWaveService.ts";
import type { FollowStore } from "./followStore.ts";
import type { FollowShowsPorts } from "./followShowsCheck.ts";

type CalendarPorts = Pick<
  FollowShowsPorts,
  "enabled" | "country" | "signedIn" | "online" | "ask"
> & {
  /** Only fixed outcomes and counts can reach the app log. */
  readonly report?: (summary: string) => void;
  readonly accountId?: () => string | null;
  readonly onSuccess?: (follows: readonly FollowedArtist[]) => void;
};

/** Serialize only cache writes, never hold the calendar behind network requests. */
export const showWrites = Semaphore.makeUnsafe(1);
let revision = 0;
export const calendarRevision = () => revision;

/** Refresh all known Brazilian listings without waiting for the next provider check. */
export const refreshWeeklyShows = <E>(
  store: FollowStore<E>,
  ports: CalendarPorts,
): Effect.Effect<boolean> =>
  Effect.suspend(() => {
    let stage = "session";
    let local = 0;
    let covered = 0;
    let received = 0;
    let saved = 0;
    const finish = (outcome: string) => {
      ports.report?.(
        `${outcome} local=${local} covered=${covered} received=${received} saved=${saved}`,
      );
      return saved > 0;
    };
    return Effect.gen(function* () {
      const allowed = () => ports.enabled() && ports.country() === "BR" && ports.online();
      if (!ports.enabled()) return finish("disabled");
      if (ports.country() !== "BR") return finish("outside BR");
      if (!ports.online()) return finish("offline");
      if (!(yield* Effect.tryPromise(ports.signedIn))) return finish("signed out");
      const account = ports.accountId?.();
      if (account === null) return finish("account unavailable");
      stage = "follows";
      const follows = (yield* store.listFollows).filter((f) => f.level === "shows");
      local = follows.length;
      if (!local) return finish("no show follows");
      stage = "request";
      const response = weeklyCalendarResponse(
        yield* Effect.tryPromise({
          try: () => ports.ask("/v1/shows/calendar"),
          catch: (error) => error,
        }).pipe(Effect.timeout("20 seconds")),
      );
      if (!response) return finish("invalid response");
      received = response.shows.length;
      stage = "session";
      if (!(yield* Effect.tryPromise(ports.signedIn))) return finish("signed out");
      return yield* showWrites.withPermits(1)(
        Effect.gen(function* () {
          stage = "follows";
          const current = (yield* store.listFollows).filter((f) => f.level === "shows");
          const pending = new Map(current.map((f) => [f.key, f.followedAt]));
          local = current.length;
          stage = "cache";
          const cache = new Map(
            (yield* store.followShowCache).artists.map((row) => [row.key, row]),
          );

          const now = Date.now();
          for (const { key, followedAt } of follows) {
            if (!allowed() || ports.accountId?.() !== account) {
              finish("context changed");
              return false;
            }
            // A local follow waiting for sync was never checked by the service.
            if (!response.artistKeys.has(key)) continue;
            if (pending.get(key) !== followedAt) continue;
            pending.delete(key);
            covered++;
            const previous = cache.get(key);
            const cached = previous?.country === "BR" ? previous.shows : [];
            const shows = refreshedShows(
              cached,
              null,
              {
                shows: response.shows.filter((s) => s.artistKey === key),
                suppressed: response.suppressed.filter((s) => s.artistKey === key),
                failed: response.failed,
              },
              "BR",
              now,
            );
            if (JSON.stringify(cached) === JSON.stringify(shows)) continue;
            stage = "save";
            revision++;
            yield* store.saveFollowShows({
              key,
              country: "BR",
              shows,
              attractionId: previous?.attractionId ?? "",
              checkedAt: previous?.country === "BR" ? previous.checkedAt : 0,
            });
            saved++;
          }
          // Retry on the next visit if a new or unsynced follow still needs a lookup.
          if (pending.size === 0) ports.onSuccess?.(current);
          return finish(pending.size === 0 ? "complete" : "partial");
        }),
      );
    }).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          if (error instanceof WaveServiceRefusal && Number.isInteger(error.status))
            return finish(`HTTP ${error.status}`);
          if (
            stage === "request" &&
            (error as { code?: unknown } | null)?.code === "ERR_WAVE_FORBIDDEN_REQUEST"
          )
            return finish("native route refused");
          return finish(`${stage} failed`);
        }),
      ),
    );
  });
