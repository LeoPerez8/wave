import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { useFocusEffect } from "expo-router";
import { useCallback, type ReactNode } from "react";
import IconStack2 from "@tabler/icons-react-native/IconStack2";
import { shownLibrarySections, type HomeSectionId } from "@wave/core";
import { router } from "@/lib/timingRouter";

import { Hairline } from "@/catalog/Hairline";
import { LIBRARY_SECTIONS } from "@/catalog/sections";
import { useInvitesWaiting } from "@/collaboration/invites";
import { EmptyState } from "@/components/EmptyState";
import { LargeTitleScreen } from "@/components/LargeTitleScreen";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { TextButton } from "@/components/TextButton";
import { HomeSection } from "@/home/HomeSection";
import { folderPhrase } from "@/library/folderPhrase";
import { useHome, useLibraryCounts, useScanRoots, useScanStatus } from "@/library/hooks";
import { libraryShelfTitleLongPress, useLibraryShelf } from "@/library/libraryShelf";
import { useNothingToShow } from "@/library/nothingToShow";
import { RECOGNIZED_SONGS_PATH, useRecognizedSongs } from "@/library/recognizedSongs";
import { promptForMusicFolder } from "@/library/promptForMusicFolder";
import { RescanRefreshControl } from "@/library/RescanRefreshControl";
import { useLocalisation } from "@/localisation/localisation";
import { useRenderCount } from "@/perf/perf";
import { openLibrarySectionActions } from "@/playback/ActionsMenu";
import { openArmedAnchoredMenu } from "@/motion/menuRequest";
import { useHomeSelection } from "@/selection/useHomeSelection";

/**
 * The shelf under the Library's rows: Home's section [id] with Home's data,
 * nothing while it's empty, and a selection of its own that ends when the tab
 * is left. Recently added draws its denser shelf here (#2367).
 */
function LibraryShelfSection({ id }: { id: HomeSectionId }) {
  const home = useHome();
  const selection = useHomeSelection();
  const endSelection = selection.end;
  useFocusEffect(useCallback(() => () => endSelection(), [endSelection]));
  return home === undefined ? null : (
    <HomeSection id={id} home={home} selection={selection} compact />
  );
}

export function useLibraryEntries() {
  const { strings, language } = useLocalisation();
  const counts = useLibraryCounts();
  const invitesWaiting = useInvitesWaiting();
  const recognized = useRecognizedSongs()?.length ?? 0;
  // Entries counting 0 stay hidden until they hold something; Playlists always shows (#2452).
  const shown = shownLibrarySections(counts);
  return {
    language,
    entries: [
      ...LIBRARY_SECTIONS.filter((section) => shown.includes(section.slug)).map((section) => ({
        id: section.slug,
        label: strings.tabs[section.slug],
        section,
        count: counts?.[section.slug],
        onPress: () => router.push(`/library/${section.slug}`),
        onLongPress: () => openLibrarySectionActions(section),
        changed:
          section.slug === "playlists" && invitesWaiting
            ? strings.collaboration.waiting
            : undefined,
      })),
      // Recognize's matches on this phone, after Favorites; hidden while there are none.
      ...(recognized === 0
        ? []
        : [
            {
              id: "recognized",
              label: strings.recognizedSongs.title,
              count: recognized,
              onPress: () => router.push(RECOGNIZED_SONGS_PATH),
            },
          ]),
      {
        id: "followed",
        label: strings.settings.followedArtists,
        onPress: () => router.push("/settings/followed-artists"),
      },
    ],
  };
}

function ScanState() {
  const { strings } = useLocalisation();
  const scanStatus = useScanStatus();
  const nothing = useNothingToShow();
  const roots = useScanRoots();
  // Someone who only streams has playlists, plays or YT Music: no "No music found" for them.
  const empty = scanStatus === "done" && nothing;
  return (
    <>
      <ScanProgressBanner />
      {empty && (
        <EmptyState
          icon={IconStack2}
          title={strings.library.noMusicFound}
          message={strings.library.noAudioIn(folderPhrase(roots, strings))}
          action={
            <TextButton
              label={strings.library.chooseMusicFolder}
              onPress={() => void promptForMusicFolder()}
            />
          }
        />
      )}
    </>
  );
}

function LibraryShelf() {
  const shelf = useLibraryShelf();
  return shelf === "none" ? null : <LibraryShelfSection id={shelf} />;
}

/** One scroll parent for the title, pull-to-rescan, entries and optional shelf.
 * Keep scan and shelf updates local so neither republishes the native column. */
export function LibraryShell({ children }: { children: ReactNode }) {
  useFocusEffect(useCallback(() => openArmedAnchoredMenu("layout-library"), []));
  useScreenContent(true);
  useRenderCount("LibraryScreen");
  useRenderCost("LibraryScreen");
  const { strings } = useLocalisation();
  return (
    <LargeTitleScreen
      title={strings.tabs.library}
      titleLongPress={libraryShelfTitleLongPress}
      refreshControl={<RescanRefreshControl />}
    >
      <ScanState />
      <Hairline />
      {children}
      <LibraryShelf />
    </LargeTitleScreen>
  );
}
