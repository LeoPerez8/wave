import type { WaveSession } from "@wave/core";

import { libraryEdited, libraryVersion } from "@/library/LibraryScan";
import { onDislikesSaved, reloadDislikes } from "@/library/dislikes";
import { onFavoritesSaved, reloadFavorites } from "@/library/favorites";
import { reloadFollowSuggestionDismissals } from "@/library/followSuggestionDismissals";
import { reloadFollows } from "@/library/follows";
import { followsSaved } from "@/library/followsSaved";
import { downloadSyncedStars } from "@/library/starSongs";
import { onPlaylistsEdited, playlistsChanged } from "@/library/playlists";
import { appRuntime } from "@/library/runtime";
import { WaveAccount } from "@/native/waveAccount";
import { WaveSoulseek } from "@/native/waveSoulseek";
import { onPlaysRecorded, playHistoryChanged, type PlaysRecorded } from "@/playback/PlayHistory";
import { followPulledBestQuality } from "@/settings/bestQuality";
import { syncedLooks } from "@/settings/looks";

import type { SyncedChanges } from "@wave/client/sync/syncCycle";
import { syncedPreferences } from "./syncedPreferences";
import { WaveSync } from "./WaveSync";

let started = false;
/** Whether `WaveSync` was built: once an account signed in, so signed out it never loads. */
let syncing = false;

// Signed out, edits go nowhere: signing in joins the Library with the account anew.
const changed = (songs: boolean) => (): void => {
  if (!syncing) return;
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  void appRuntime.runPromise(WaveSync.use((sync) => sync.changed({ songs }))).catch(() => {});
};

/** A play's start or end goes up with the next batch of play ends; imported plays as an edit does. */
const recorded = (what: PlaysRecorded): void => {
  if (!syncing) return;
  if (what === "imported") return changed(false)();
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  void appRuntime.runPromise(WaveSync.use((sync) => sync.played(what))).catch(() => {});
};

/**
 * Shows what the Wave account changed: lists over playlists, stars, plays,
 * follows, dismissed follow suggestions and dislikes re-read, and every list once
 * missing songs came in or left. Missing songs with a star download
 * (`downloadSyncedStars`).
 */
const showPulled = (changes: SyncedChanges): void => {
  if (changes.library) libraryEdited();
  if (changes.playlists) playlistsChanged();
  // Missing songs that left keep their stars, as favorites without a file.
  if (changes.favorites || changes.library) reloadFavorites();
  if (changes.plays) playHistoryChanged();
  if (changes.follows) reloadFollows().catch(() => {});
  if (changes.dismissedSuggestions) reloadFollowSuggestionDismissals().catch(() => {});
  if (changes.dislikes) void reloadDislikes();
  if (changes.favorites || changes.library) void downloadSyncedStars();
};

/**
 * Starts syncing the Library with the Wave account while signed in
 * (`WaveSync`), and tells it of the changes made here: playlist edits,
 * stars, dislikes, follows, plays (Wave's own in batches, imported ones as edits) and the song
 * list (scans, downloads, deletions). Plays pulled from the account aren't
 * changes made here, so they start no sync. Synced preferences tell it as they're stamped
 * (`startServices`). Missing songs with a star download, those starred
 * before Wave started too. Signed out, `WaveSync` isn't built: the first
 * signed-in session builds it. The app's root layout calls it; a headless
 * start (Android Auto) doesn't sync. Safe to call repeatedly.
 */
export const startSync = (): void => {
  if (started) return;
  started = true;
  const signedIn = (session: WaveSession): void => {
    if (session.status === "signedIn") startSyncing();
  };
  WaveAccount.addListener("onSessionChanged", signedIn);
  WaveAccount.session().then(signedIn, () => {});
  // Stars already here (pulled by an older Wave, or by a run that didn't finish) download too.
  void downloadSyncedStars();
  onPlaylistsEdited(changed(false));
  onFavoritesSaved(changed(false));
  onDislikesSaved(changed(false));
  followsSaved.subscribe(changed(false));
  onPlaysRecorded(recorded);
  libraryVersion.subscribe(changed(true));
};

/**
 * The page of the collaborative playlist [playlistId] pulls it (`WaveSync.syncPlaylist`).
 * Signed out, `WaveSync` isn't built and nothing is sent.
 */
export const syncCollaborativePage = (playlistId: number): Promise<void> => {
  if (!syncing) return Promise.resolve();
  return appRuntime
    .runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      WaveSync.use((sync) => sync.syncPlaylist(playlistId)),
    )
    .catch(() => {});
};

/** Builds `WaveSync` and starts it, the first time an account is signed in. */
const startSyncing = (): void => {
  if (syncing) return;
  syncing = true;
  void appRuntime
    .runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      WaveSync.use((sync) =>
        sync.start({
          preferences: syncedPreferences,
          looks: syncedLooks,
          pulled: showPulled,
          soulseek: () => WaveSoulseek.followWaveAccount().finally(followPulledBestQuality),
        }),
      ),
    )
    .catch((error: unknown) => console.warn("[wave] Couldn't start syncing", error));
};

/** Syncs now, while signed in (an invite was just joined, so its playlist arrives). */
export const syncNow = (): void => {
  if (!syncing) return;
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  void appRuntime.runPromise(WaveSync.use((sync) => sync.now)).catch(() => {});
};
