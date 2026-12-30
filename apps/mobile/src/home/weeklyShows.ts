import { refreshWeeklyShows } from "@wave/client/follows/refreshWeeklyShows";
import * as Effect from "effect/Effect";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { showsConfigured } from "@/library/showsAvailability";
import { online } from "@/native/waveNative";
import { currentFollowCountry } from "@/settings/followCountry";
import { followedArtistsEnabled } from "@/settings/followedArtists";
import { askWaveService } from "@/sync/askWaveService";
import { waveAccountNow, waveSignedIn } from "@/sync/waveSignedIn";

let checking: Promise<boolean> | undefined;
let checked: { account: string | null; at: number } | undefined;

/** One calendar read across tab switches. Failed reads can retry on the next visit. */
export const checkWeeklyShows = (): Promise<boolean> => {
  if (!showsConfigured || !followedArtistsEnabled() || currentFollowCountry() !== "BR")
    return Promise.resolve(false);
  if (checking) return checking;
  if (checked && checked.account === waveAccountNow() && Date.now() - checked.at < 60_000)
    return Promise.resolve(false);
  checking = appRuntime
    .runPromise(
      Effect.flatMap(LibraryStore, (store) =>
        refreshWeeklyShows(store, {
          enabled: followedArtistsEnabled,
          country: currentFollowCountry,
          signedIn: waveSignedIn,
          accountId: waveAccountNow,
          online,
          ask: askWaveService,
          onSuccess: () => {
            checked = { account: waveAccountNow(), at: Date.now() };
          },
        }),
      ),
    )
    .catch(() => false)
    .finally(() => {
      checking = undefined;
    });
  return checking;
};
