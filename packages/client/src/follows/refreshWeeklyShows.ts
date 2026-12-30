import { refreshedShows, weeklyCalendarResponse, type FollowedArtist } from "@wave/core";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import type { FollowStore } from "./followStore.ts";
import type { FollowShowsPorts } from "./followShowsCheck.ts";

type CalendarPorts = Pick<
  FollowShowsPorts,
  "enabled" | "country" | "signedIn" | "online" | "ask"
> & {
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
  Effect.gen(function* () {
    const allowed = () => ports.enabled() && ports.country() === "BR" && ports.online();
    if (!allowed() || !(yield* Effect.tryPromise(ports.signedIn))) return false;
    const account = ports.accountId?.();
    if (account === null) return false;
    const follows = (yield* store.listFollows).filter((f) => f.level === "shows");
    if (!follows.length) return false;
    const response = weeklyCalendarResponse(
      yield* Effect.tryPromise(() => ports.ask("/v1/shows/calendar")).pipe(
        Effect.timeout("20 seconds"),
      ),
    );
    if (!response || !(yield* Effect.tryPromise(ports.signedIn))) return false;
    return yield* showWrites.withPermits(1)(
      Effect.gen(function* () {
        const current = (yield* store.listFollows).filter((f) => f.level === "shows");
        const pending = new Map(current.map((f) => [f.key, f.followedAt]));
        const cache = new Map((yield* store.followShowCache).artists.map((row) => [row.key, row]));
        let changed = false;
        const now = Date.now();
        for (const { key, followedAt } of follows) {
          if (!allowed() || ports.accountId?.() !== account) return false;
          // A local follow waiting for sync was never checked by the service.
          if (!response.artistKeys.has(key)) continue;
          if (pending.get(key) !== followedAt) continue;
          pending.delete(key);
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
          revision++;
          yield* store.saveFollowShows({
            key,
            country: "BR",
            shows,
            attractionId: previous?.attractionId ?? "",
            checkedAt: previous?.country === "BR" ? previous.checkedAt : 0,
          });
          changed = true;
        }
        // Retry on the next visit if a new or unsynced follow still needs a lookup.
        if (pending.size === 0) ports.onSuccess?.(current);
        return changed;
      }),
    );
  }).pipe(Effect.orElseSucceed(() => false));
