import { useLyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";
import { PerfProfiler } from "@/lib/renderCost";
import { FADES_IN, openedByFlight } from "@/motion/pageFlight";
import { pageScreenLayout } from "@/pageGradient/PageGradient";
import { startMediumCovers } from "@/library/mediumCovers";
import "../../global.css";
// Lays the chosen theme colours over global.css's, in the chosen appearance, before anything renders.
import "@/settings/theme";

import { Stack } from "expo-router";
import { Storage } from "expo-sqlite/kv-store";
import {
  timingTouch,
  timingTouchEnded,
  timingTouchTakenOver,
  endTransitionsAfter,
  timingStackListeners,
  startTimingFrameCollection,
} from "@/lib/timing";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { TimingDispatchProbe } from "@/lib/TimingDispatchProbe";
import type { GestureResponderEvent } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { FingerWatch } from "@/motion/FingerWatch";
import { SafeAreaProvider } from "react-native-safe-area-context";

import {
  afterFirstSettled,
  startupStep,
  touchEnded,
  touchStarted,
  touchTakenOver,
} from "@/lib/backgroundWork";
import { followFixSongsSummary } from "@/library/findLyricsAndGenre";
import { followLibraryHealth } from "@/library/libraryHealth";
import { startKeptPlayTotals } from "@/library/keptPlayTotals";
import { useAllFilesAccess } from "@/library/hooks";
import { resumePlaylistImports } from "@/library/playlistImports";
import { resumeYtLibraryImport } from "@/library/ytLibraryImport";
import { primePlaylists } from "@/library/playlists";
import { TextDensityProvider } from "@/components/TextDensityProvider";
import { LocalisationProvider } from "@/localisation/localisation";
import { OverlayHost } from "@/overlay/OverlayHost";
import { LookPreviewHost } from "@/settings/LookPreviewBar";
import { AndroidBack } from "@/overlay/AndroidBack";
import { FollowCurrentRoute } from "@/library/routes";
import { useCopiedLinkToasts } from "@/library/copiedLinkOffer";
import { useOpenedLinks } from "@/library/openedLinks";
import { useLauncherShortcuts } from "@/launcher/launcherShortcuts";
import { useOpenSharedText } from "@/library/sharedText";
import { YtLibraryPickerHost } from "@/library/YtLibraryPickerHost";
import { launchScanDone } from "@/library/replacementDuplicates";
import { optimizeLibraryDatabase, restoreArtistPhotos, startInitialScan } from "@/library/runtime";
import { runLibraryUpkeep } from "@/library/libraryUpkeep";
import { ErrorScreen } from "@/log/ErrorScreen";
import { startPhoneEffects } from "@/glass/phoneEffects";
import { afterFlights } from "@/motion/flight";
import { FlightLayer } from "@/motion/FlightLayer";
import { NowPlayingSheet, UnderNowPlaying } from "@/nowPlaying/NowPlayingSheet";
import { PERF_ENABLED, perfTouch, useRenderCount } from "@/perf/perf";
import { PerfProbe } from "@/perf/PerfProbe";
import { startServices } from "@/services";
import { useRecognizeRequests } from "@/recognize/recognizeRequests";
import { SongShareLayer } from "@/share/SongShareLayer";
import { useNavigationBarScheme } from "@/settings/appearance";
import { startPublicProfileNotice } from "@/sync/publicProfileNotice";
import { settleFirstRun, startFirstRun } from "@/sync/signInInvitation";
import { startSync } from "@/sync/startSync";
import { startLogUploads } from "@/log/logUpload";
import { forgetRetiredSettings } from "@/settings/retiredSettings";
import { startWhatsNew } from "@/updates/whatsNew";
import { useThemeColor, useThemeColorSource } from "@/theme/useThemeColor";
import { logTabScreens, useStackScreenOptions } from "@/chrome/tabScreens";
import { startPrebuiltDestinations } from "@/chrome/prebuiltDestinations";
import { useRememberedPathReads } from "@/chrome/pathReads";

endTransitionsAfter(afterFlights);

/** Every touch holds background work; a perf build also notes its native timestamp. */
const onRootTouchStart = (event: GestureResponderEvent): void => {
  timingTouch(event);
  touchStarted();
  if (PERF_ENABLED) perfTouch(event);
};
const onRootTouchEnd = (event: GestureResponderEvent): void => {
  timingTouchEnded(event);
  touchEnded(event);
};
const onRootTouchCancel = (): void => {
  timingTouchTakenOver();
  touchTakenOver();
};

/** A render error shows a screen to try again or send the logs from, instead of closing Wave. */
export { ErrorScreen as ErrorBoundary };

/**
 * The page of a link that started Wave opens over the tabs, so its arrow and Android's Back lead
 * Home. Without it that page is the stack's only one.
 */
export const unstable_settings = { anchor: "(tabs)" };

export default function RootLayout() {
  useRenderCount("RootLayout");
  // Before any screen below reads a path: pushes and the tabs read through one memory.
  useRememberedPathReads();
  useEffect(startTimingFrameCollection, []);
  // First: every colour read below and in the screens comes from this one follow of the theme.
  useThemeColorSource();
  const background = useThemeColor("background");
  const screenOptions = useStackScreenOptions();
  // The status bar follows `useColorScheme` (style "auto"); the navigation bar follows here.
  useNavigationBarScheme();
  const { granted } = useAllFilesAccess();
  // Whether this is a new install, settled before the access screen can be passed.
  useEffect(settleFirstRun, []);
  // A playlist link shared from YT Music or a browser opens its import card, once Wave can
  // read the Library (the import matches against it).
  useOpenSharedText(granted);
  // A wave:// link opens its page, one that came while Wave was starting too.
  useOpenedLinks(granted);
  // Search or Shuffle Favorites, picked from Wave's icon.
  useLauncherShortcuts(granted);
  // A song link copied in another app is offered in a toast on the way back to Wave.
  useCopiedLinkToasts(granted);
  useRecognizeRequests(granted);

  // What the first screen and the player need starts now: the player, the queue it restores,
  // Auto's responder. A no-op when Android Auto already started them headless (src/services.ts).
  useEffect(() => startServices("app"), []);
  useEffect(restoreArtistPhotos, []);

  // An upgrade's credits, recording keys and titles, and the taste sources' write stamp: first
  // of the startup jobs, so the layer's first build leaves them out (src/library/runtime.ts).
  useEffect(() => afterFirstSettled("libraryUpkeep", runLibraryUpkeep), []);

  // Search's index and the local screens' data read the database, not the music files, so they
  // start whatever All files access says (screensFromMemoryGuard.test.ts).
  useEffect(() => {
    let disposed = false;
    let stopSearch: (() => void) | undefined;
    let stopReady: (() => void) | undefined;
    // Search's index, kept in memory and following the Library from then on (#1354).
    const stopSearchIndexStart = afterFirstSettled("searchIndex", () => {
      void import("@/search/searchIndex").then(({ startSearchIndex }) => {
        if (!disposed) stopSearch = startSearchIndex();
      });
    });
    // The local screens' data, kept in memory before they're opened (#1352).
    const stopReadyStart = afterFirstSettled("readyScreens", () => {
      void import("@/library/readyScreens").then(({ startReadyScreens }) => {
        if (!disposed) stopReady = startReadyScreens();
      });
    });
    return () => {
      disposed = true;
      stopSearchIndexStart();
      stopSearch?.();
      stopReadyStart();
      stopReady?.();
    };
  }, []);

  // The bar's tabs (Search first, #1438) and the fixed destinations of the screen in front
  // (Settings and its pages), built hidden so their first tap shows a built screen (#1607). The
  // first in this slot, each next one on a quiet turn, all in transitions: a touch goes first.
  useEffect(() => {
    let stop: (() => void) | undefined;
    const cancel = afterFirstSettled("prebuiltDestinations", () => {
      stop = startPrebuiltDestinations();
    });
    return () => {
      cancel();
      stop?.();
    };
  }, []);

  // The rest waits until the first screen has globally settled and quiet frames have passed, then goes one piece per free turn
  // (src/lib/backgroundWork.ts), in this order.
  useEffect(() => {
    if (granted) {
      // The scan, incremental after the first: new files show up, gone ones leave. Then, when
      // it's due, the check for songs a replacement left twice (src/library/replacementDuplicates.ts).
      const stopScan = afterFirstSettled(
        "scan",
        () => void startInitialScan().then(launchScanDone),
      );
      const stopLyricsIndex = afterFirstSettled("lyricsSearchIndex", () => {
        void import("@/library/lyricsSearchIndex").then(({ startLyricsSearchIndex }) => {
          if (!disposed) stopLyrics = startLyricsSearchIndex();
        });
      });
      let disposed = false;
      let stopLyrics: (() => void) | undefined;
      // Link imports kept when Wave last closed go on filling their playlists.
      const stopImports = afterFirstSettled("imports", resumePlaylistImports);
      // A From YT Music batch Android stopped reads the playlists it hadn't, in order.
      const stopYtImport = afterFirstSettled("ytLibraryImport", resumeYtLibraryImport);
      return () => {
        disposed = true;
        stopLyricsIndex();
        stopLyrics?.();
        stopScan();
        stopImports();
        stopYtImport();
      };
    }
  }, [granted]);

  const genreLookups = useLyricsAndGenreLookupsEnabled();
  // While "Fix songs online" is on: genres for Library songs and streams without one; mood
  // lookups, which send candidate titles and artists to Deezer and ReccoBeats; and Library songs'
  // mood features, by their file's ISRC tag. Each starts after the first screen settles, in this order.
  useEffect(() => {
    if (!granted || !genreLookups) return;
    let disposed = false;
    const stops: (() => void)[] = [];
    const lookup = (name: string, load: () => Promise<() => () => void>) =>
      afterFirstSettled(name, () => {
        void load().then((start) => {
          if (!disposed) stops.push(start());
        });
      });
    const cancels = [
      lookup("genreClassification", () =>
        import("@/library/genreClassification").then((module) => module.startGenreClassification),
      ),
      lookup("djMoodFeatures", () =>
        import("@/dj/djMoodLookup").then((module) => module.startDjMoodLookup),
      ),
      lookup("djLibraryMoodFeatures", () =>
        import("@/dj/djLibraryMoodLookup").then((module) => module.startDjLibraryMoodLookup),
      ),
    ];
    return () => {
      disposed = true;
      for (const cancel of cancels) cancel();
      for (const stop of stops) stop();
    };
  }, [granted, genreLookups]);

  // The kept play totals sum an upgrade's history and credit what Library changes leave owed,
  // a step per settled turn (src/library/keptPlayTotals.ts); readers sum from the history until then.
  useEffect(() => {
    let stop: (() => void) | undefined;
    const cancel = afterFirstSettled("keptPlayTotals", () => {
      stop = startKeptPlayTotals();
    });
    return () => {
      cancel();
      stop?.();
    };
  }, []);

  // This session's heavy effects, logged once; a session drawing the full ones measures its
  // frame times after startup settles, for the next start (src/glass/phoneEffects.ts, #1357).
  useEffect(() => startPhoneEffects(), []);
  // How this session keeps hidden tabs, which those effects picked (src/chrome/tabScreens.tsx).
  useEffect(() => logTabScreens(), []);
  // What retired settings left on the phone, such as the hidden tabs' choice (#1893).
  useEffect(() => afterFirstSettled("retiredSettings", () => forgetRetiredSettings(Storage)), []);

  // SQLite gathers the planner statistics the Library database lacks (src/library/db/connection.ts).
  useEffect(() => afterFirstSettled("optimize", optimizeLibraryDatabase), []);

  // While signed in to a Wave account, the Library syncs with it (src/sync/WaveSync.ts).
  useEffect(() => afterFirstSettled("sync", startSync), []);

  // While signed in, with Send logs to Leo on, the app log uploads (src/log/logUpload.ts).
  useEffect(() => {
    let stop: (() => void) | undefined;
    const cancel = afterFirstSettled("logUpload", () => {
      stop = startLogUploads();
    });
    return () => {
      cancel();
      stop?.();
    };
  }, []);

  useEffect(() => {
    // Playlists live in the database already: read ahead for the first Add to Playlist card.
    if (granted) return afterFirstSettled("playlists", primePlaylists);
  }, [granted]);

  useEffect(() => startMediumCovers(), []);

  // After an update, what's new, once the first screen is up: never over first run's access screen.
  useEffect(() => {
    // Called inside the arrow: naming it here would load the card with the first screen (#727).
    if (granted) return afterFirstSettled("whatsNew", () => startWhatsNew());
  }, [granted]);

  // On a new install, the Wave account invitation and tour follow the access screen.
  // Not startup work: it waits for nothing heavy, and the first run's trip to Android's settings
  // can leave startup work waiting (the activity is recreated in the same runtime).
  useEffect(() => {
    if (granted) startFirstRun();
  }, [granted]);

  // Once per account, the card saying its profile is now public, after its first sync.
  useEffect(() => {
    if (granted) startPublicProfileNotice();
  }, [granted]);

  // A whole-Library lyrics and genre run that ended in the background says how it went.
  useEffect(() => afterFirstSettled("lookupSummary", followFixSongsSummary), []);

  // Library Health's count, kept in memory after each scan, download and Fix Songs run, so its
  // page and Settings › Library's row open without counting (#1599).
  useEffect(() => afterFirstSettled("libraryHealth", followLibraryHealth), []);

  // The root's effects run after every screen's: from here, an unnamed block before the first
  // screen settles is no longer the first mount's (#1434).
  useEffect(() => startupStep("after the first mount"), []);

  return (
    <GestureHandlerRootView
      style={{ flex: 1, backgroundColor: background }}
      onTouchStart={onRootTouchStart}
      onTouchEnd={onRootTouchEnd}
      onTouchCancel={onRootTouchCancel}
    >
      {PERF_ENABLED ? <PerfProbe /> : null}
      {/* When the routing queue hands a step's navigation over: the line's dispatch (#1600). */}
      <TimingDispatchProbe />
      {/* Lets library screens open inside the tab they were opened from. The root itself
          doesn't follow the route: that would render it and Now Playing on every navigation. */}
      <FollowCurrentRoute />
      <AndroidBack />
      {/* The language and its text, for every screen and overlay below. */}
      <LocalisationProvider>
        <TextDensityProvider>
          <SafeAreaProvider>
            <StatusBar style="auto" />
            {/* A Look's preview floats over every screen, Now Playing included (#1839). */}
            <FingerWatch>
              <OverlayHost floating={granted ? <LookPreviewHost /> : null}>
                <UnderNowPlaying>
                  <Stack
                    screenListeners={timingStackListeners}
                    screenLayout={pageScreenLayout}
                    screenOptions={screenOptions}
                  >
                    <Stack.Protected guard={granted}>
                      <Stack.Screen name="(tabs)" />
                      {/* A Recap's stories cover the whole screen, mini player and tab bar too. */}
                      <Stack.Screen
                        name="recap/[id]"
                        options={({ route }) => ({
                          // Rising would carry it away from under the card that grows into it.
                          ...(openedByFlight(route) ? FADES_IN : { animation: "fade_from_bottom" }),
                          gestureEnabled: false,
                        })}
                      />
                      {/* DJ covers them too: its Done bar takes the mini player's place. */}
                      <Stack.Screen name="dj" options={{ animation: "fade_from_bottom" }} />
                      {/* A smart playlist's rules editor covers them too: Save sits at the bottom. */}
                      <Stack.Screen
                        name="smart-rules/[id]"
                        options={{ animation: "fade_from_bottom", gestureEnabled: false }}
                      />
                    </Stack.Protected>
                    <Stack.Protected guard={!granted}>
                      <Stack.Screen name="access" options={FADES_IN} />
                    </Stack.Protected>
                    {/* It leaves for Home as it opens, so it never slides in. */}
                    <Stack.Screen name="+not-found" options={{ animation: "none" }} />
                  </Stack>
                </UnderNowPlaying>
                {/* Always mounted, out of sight until opened, so a tap only starts its spring. */}
                {granted ? (
                  <PerfProfiler id="NowPlayingSheet">
                    <NowPlayingSheet />
                  </PerfProfiler>
                ) : null}
                {/* The song share sheet (Share in Now Playing and song menus), over both. */}
                <SongShareLayer />
                {/* Opens Library › Playlists › Import's and Export's pickers as overlay cards. */}
                <YtLibraryPickerHost />
              </OverlayHost>
            </FingerWatch>
            {/* Covers and titles on their way from one place to another, over everything. */}
            <FlightLayer />
          </SafeAreaProvider>
        </TextDensityProvider>
      </LocalisationProvider>
    </GestureHandlerRootView>
  );
}
