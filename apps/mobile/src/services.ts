import { startReleaseDates } from "@/library/releaseDates";
import { readLookRows } from "@wave/core";
import * as Effect from "effect/Effect";
import { Storage } from "expo-sqlite/kv-store";

import { makeAuto, type Auto } from "@/auto/Auto";
import { startAutoLyrics } from "@/auto/autoLyrics";
import { startAutoResponder } from "@/auto/autoResponder";
import { scheduleFollowCheck } from "@/home/followCheckTask";
import { afterFirstSettled } from "@/lib/backgroundWork";
import { onSyncedSettingChange } from "@/lib/persistedSetting";
import { LOOKS_KEY, onLookChange } from "@/settings/lookChanges";
import { startArtworkExpiry } from "@/library/artworkExpiry";
import { startBackgroundFill } from "@/library/backgroundFill";
import { startAutoFix } from "@/library/autoFix";
import { startOriginalSearch } from "@/library/originalSearch";
import { LibraryStore } from "@/library/LibraryStore";

import { appRuntime } from "@/library/runtime";
import type { AutoRequest } from "@/native/wavePlayer";
import { startNotificationStar } from "@/nowPlaying/startNotificationStar";
import { connectPlayer } from "@/playback/actions";
import { startPlayingAlbum } from "@/playback/startPlayingAlbum";
import { startPlayingSearches } from "@/playback/playingSearches";
import { startRecognizeTile } from "@/recognize/startRecognizeTile";
import { applyCrossfade } from "@/settings/crossfade";
import { applyNormalizeVolume } from "@/settings/normalizeVolume";
import { applyStreamBuffer } from "@/settings/streamBuffer";
import { recapStartup } from "@/stats/recapStartup";
import { startListeningNow } from "@/sync/listeningNow";
import { WaveSync } from "@/sync/WaveSync";
import { startAppUpdates } from "@/updates/appUpdates";
import { startDownloads } from "@/ytmusic/YtDownloads";

const startRecaps = recapStartup(async () => {
  const { startRecapAvailability } = await import("@/stats/recapAvailabilityLive");
  await startRecapAvailability();
});

/** What starts the app services: the Activity's root layout or the headless `WaveService` task. */
export type ServicesStarter = "app" | "headless";

/** Who started the app services in this JS runtime, once they are. */
let startedBy: ServicesStarter | null = null;

/** The `Auto` service, built once from the app's services on the car's first request (`makeAuto`). */
let auto: Promise<Auto["Service"]> | null = null;

/**
 * Answers one Auto request through the `Auto` service. What Auto shows when it
 * fails is the responder's call (`startAutoResponder`).
 */
const answerAuto = (request: AutoRequest): Promise<unknown> => {
  auto ??= appRuntime.runPromise(makeAuto);
  return auto.then((service) => appRuntime.runPromise(service.answer(request)));
};

/**
 * Stamps a synced preference the owner changed in the Library store, for the
 * Wave account, which takes it up a few seconds later.
 */
const stampPreference = (key: string): void => {
  appRuntime
    .runPromise(
      Effect.gen(function* () {
        const store = yield* LibraryStore;
        yield* store.stampPreference(key);
        const sync = yield* WaveSync;
        yield* sync.changed({ songs: false });
      }),
    )
    .catch((error: unknown) => console.warn("[wave] Couldn't record a preference change", error));
};

/** Stamps a saved Look the owner saved, changed or deleted, for the Wave account. */
const stampLookChange = (id: string, deleted: boolean): void => {
  appRuntime
    .runPromise(
      Effect.gen(function* () {
        const store = yield* LibraryStore;
        yield* store.stampLook(id, deleted);
        const sync = yield* WaveSync;
        yield* sync.changed({ songs: false });
      }),
    )
    .catch((error: unknown) => console.warn("[wave] Couldn't record a Look change", error));
};

/** Stamps the Looks this phone kept before Looks synced, so the account gets them too. */
const stampLooksKeptHere = (): void => {
  const ids = readLookRows(Storage.getItemSync(LOOKS_KEY)).map((look) => look.id);
  if (ids.length === 0) return;
  appRuntime
    .runPromise(
      Effect.gen(function* () {
        const store = yield* LibraryStore;
        yield* store.stampLooksKept(ids);
      }),
    )
    .catch((error: unknown) => console.warn("[wave] Couldn't record the Looks kept", error));
};

/**
 * Starts the app services that work without UI: the library store, the queue
 * and player sync, playback persistence and play history (one `appRuntime`),
 * the Android Auto responder, Auto's lyrics, the notification's star, the
 * playing song's album, the Recognize tile, Listening now's starts, the searches of unsearched
 * songs about to play, the background fill of the others and the stamps of synced preference
 * changes.
 * The Activity's root layout and the headless `WaveService` task (index.ts) both call it;
 * whichever comes first starts them, and later calls change nothing, so one
 * JS runtime never initialises them twice. The library scan stays with the UI.
 */
export const startServices = (by: ServicesStarter): void => {
  // The app's resume reads the journal and may read the whole Library: after the first screen.
  if (by === "app") afterFirstSettled("downloads", () => startDownloads(true));
  else startDownloads(false);
  // Registering is idempotent, so it doesn't matter who started the services first.
  if (by === "app") afterFirstSettled("artworkExpiry", startArtworkExpiry);
  if (by === "app") afterFirstSettled("followCheck", scheduleFollowCheck);
  // Once per runtime, and only with the app: a headless start has no open to check on.
  // Called inside the arrow: naming it here would load expo-updates with the first screen (#727).
  if (by === "app") afterFirstSettled("updates", () => startAppUpdates());
  if (startedBy !== null) {
    console.log(`[wave] services already started by the ${startedBy}; the ${by} reuses them`);
    return;
  }
  startedBy = by;
  console.log(`[wave] services started by the ${by}`);
  void connectPlayer();
  // Each song that starts goes up while the profile is public, with the app or without it.
  startListeningNow();
  afterFirstSettled("recapAvailability", () => {
    void startRecaps().catch((error: unknown) =>
      console.warn("[wave] Could not start Recap availability", error),
    );
  });
  startPlayingSearches();
  // It reads every playlist's unsearched songs: in the app, after the first screen.
  if (by === "app") afterFirstSettled("backgroundFill", startBackgroundFill);
  else startBackgroundFill();
  // It reads every playlist's music videos and searches after the fill: after the first screen.
  if (by === "app") afterFirstSettled("originalSearch", startOriginalSearch);
  else startOriginalSearch();
  // It reads what Wave fixed this week, for Library Health, then waits: after the first screen.
  if (by === "app") afterFirstSettled("autoFix", startAutoFix);
  else startAutoFix();
  // It reads Library songs and streamed playlist entries: in the app, after the first screen.
  if (by === "app") afterFirstSettled("releaseDates", startReleaseDates);
  else startReleaseDates();
  // It reads the stars: in the app, after the first screen.
  if (by === "app") afterFirstSettled("notificationStar", startNotificationStar);
  else startNotificationStar();
  // It may ask about the song a restored queue is on: in the app, after the first screen.
  if (by === "app") afterFirstSettled("playingAlbum", startPlayingAlbum);
  else startPlayingAlbum();
  applyCrossfade();
  applyStreamBuffer();
  applyNormalizeVolume();
  onSyncedSettingChange(stampPreference);
  onLookChange(stampLookChange);
  if (by === "app") afterFirstSettled("lookStamps", stampLooksKeptHere);
  else stampLooksKeptHere();
  startAutoResponder(answerAuto);
  startAutoLyrics();
  startRecognizeTile();
};
