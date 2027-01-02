import { refreshWeeklyShows } from "@wave/client/follows/refreshWeeklyShows";
import { showCalendarDue, showCalendarKey, type FollowedArtist } from "@wave/core";
import * as Effect from "effect/Effect";
import { appLog } from "@/log/appLog";
import { LibraryStore } from "@/library/LibraryStore";
import { calendarCheck, forgetCalendarCheck } from "@/library/calendarCheck";
import { calendarChecked, calendarVersion, followsSaved } from "@/library/followsSaved";
import { appRuntime } from "@/library/runtime";
import { showsConfigured } from "@/library/showsAvailability";
import { online } from "@/native/waveNative";
import { currentFollowCountry } from "@/settings/followCountry";
import { followedArtistsEnabled } from "@/settings/followedArtists";
import { askWaveService } from "@/sync/askWaveService";
import { waveAccountNow, waveSignedIn } from "@/sync/waveSignedIn";

let checking: Promise<boolean> | undefined;
/** Whether the check under way, or the last one, sent a request. */
let asked = false;
/** What the kept answer (`calendarCheck`) was for, once this launch has matched it or got its own. */
let current: { account: string | null; version: number } | undefined;

const keyFor = (follows: readonly FollowedArtist[]) =>
  showCalendarKey({ account: waveAccountNow(), country: currentFollowCountry(), follows });
const due = () => showCalendarDue(calendarCheck.get()?.at ?? null, Date.now());

/**
 * One calendar read across tab switches, and one a day across launches. A pull ([force]) always
 * asks. Anything but a complete answer leaves the next visit to ask again.
 */
export const checkWeeklyShows = (force = false): Promise<boolean> => {
  const report = (summary: string) =>
    appLog("info", "WaveShows", `${force ? "pull" : "visit"} ${summary}`);
  if (!showsConfigured || !followedArtistsEnabled() || currentFollowCountry() !== "BR") {
    forgetCalendarCheck();
    report(
      !showsConfigured ? "unconfigured" : !followedArtistsEnabled() ? "disabled" : "outside BR",
    );
    return Promise.resolve(false);
  }
  if (checking) {
    if (!force) return checking;
    report("joined");
    // The visit it joined may find its answer still good and ask nothing.
    return checking.then((changed) => (asked ? changed : checkWeeklyShows(true)));
  }
  const version = calendarVersion();
  if (!force && current?.version === version && current.account === waveAccountNow() && !due())
    return Promise.resolve(false);
  asked = false;
  let complete = false;
  const cover = (follows: readonly FollowedArtist[]) => {
    calendarChecked(follows, version);
    current = { account: waveAccountNow(), version };
  };
  /** A launch's first visit knows only what was kept: it compares the follows themselves. */
  const keptAnswerHolds = Effect.gen(function* () {
    // A follow removed and put back reads the same, but what was saved for it may have changed.
    if (force || current !== undefined || followsSaved.get() !== 0 || due()) return false;
    if (!(yield* Effect.tryPromise(waveSignedIn))) return false;
    const follows = yield* (yield* LibraryStore).listFollows;
    if (calendarCheck.get()?.key !== keyFor(follows)) return false;
    // With a pull from the account meanwhile, the check repeated below compares again.
    if (version === calendarVersion()) cover(follows);
    return true;
  }).pipe(Effect.orElseSucceed(() => false));
  checking = appRuntime
    .runPromise(
      Effect.gen(function* () {
        if (yield* keptAnswerHolds) {
          complete = true;
          return false;
        }
        asked = true;
        return yield* refreshWeeklyShows(yield* LibraryStore, {
          report,
          enabled: followedArtistsEnabled,
          country: currentFollowCountry,
          signedIn: waveSignedIn,
          accountId: waveAccountNow,
          online,
          ask: askWaveService,
          onSuccess: (follows) => {
            complete = true;
            cover(follows);
            calendarCheck.set({ at: Date.now(), key: keyFor(follows) });
          },
        });
      }),
    )
    .catch(() => {
      report("runtime failed");
      return false;
    })
    .then(async (changed) => {
      checking = undefined;
      if (!complete) forgetCalendarCheck();
      // A return after following someone may have joined a request for the old set.
      if (version !== calendarVersion()) return (await checkWeeklyShows()) || changed;
      return changed;
    });
  return checking;
};
