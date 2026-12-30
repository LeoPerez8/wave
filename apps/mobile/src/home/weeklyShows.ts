import { refreshWeeklyShows } from "@wave/client/follows/refreshWeeklyShows";
import * as Effect from "effect/Effect";
import { appLog } from "@/log/appLog";
import { LibraryStore } from "@/library/LibraryStore";
import { calendarChecked, calendarVersion } from "@/library/followsSaved";
import { appRuntime } from "@/library/runtime";
import { showsConfigured } from "@/library/showsAvailability";
import { online } from "@/native/waveNative";
import { currentFollowCountry } from "@/settings/followCountry";
import { followedArtistsEnabled } from "@/settings/followedArtists";
import { askWaveService } from "@/sync/askWaveService";
import { waveAccountNow, waveSignedIn } from "@/sync/waveSignedIn";

let checking: Promise<boolean> | undefined;
let checked: { account: string | null; version: number; at: number } | undefined;

/** One calendar read across tab switches. Failed reads can retry on the next visit. */
export const checkWeeklyShows = (force = false): Promise<boolean> => {
  const report = (summary: string) =>
    appLog("info", "WaveShows", `${force ? "pull" : "visit"} ${summary}`);
  if (!showsConfigured || !followedArtistsEnabled() || currentFollowCountry() !== "BR") {
    report(
      !showsConfigured ? "unconfigured" : !followedArtistsEnabled() ? "disabled" : "outside BR",
    );
    return Promise.resolve(false);
  }
  if (checking) {
    if (force) report("joined");
    return checking;
  }
  const version = calendarVersion();
  if (
    !force &&
    checked?.version === version &&
    checked.account === waveAccountNow() &&
    Date.now() - checked.at < 60_000
  )
    return Promise.resolve(false);
  checking = appRuntime
    .runPromise(
      Effect.flatMap(LibraryStore, (store) =>
        refreshWeeklyShows(store, {
          report,
          enabled: followedArtistsEnabled,
          country: currentFollowCountry,
          signedIn: waveSignedIn,
          accountId: waveAccountNow,
          online,
          ask: askWaveService,
          onSuccess: (follows) => {
            calendarChecked(follows, version);
            checked = { account: waveAccountNow(), version, at: Date.now() };
          },
        }),
      ),
    )
    .catch(() => {
      report("runtime failed");
      return false;
    })
    .then(async (changed) => {
      checking = undefined;
      // A return after following someone may have joined a request for the old set.
      if (version !== calendarVersion()) return (await checkWeeklyShows()) || changed;
      return changed;
    });
  return checking;
};
