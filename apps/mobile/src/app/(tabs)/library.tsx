import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import IconStack2 from "@tabler/icons-react-native/IconStack2";
import type { HomeSectionId } from "@wave/core";
import { router } from "@/lib/timingRouter";

import { nativeTabs } from "@/chrome/tabScreens";
import { EntryRow } from "@/catalog/EntryRow";
import { Hairline } from "@/catalog/Hairline";
import { LIBRARY_SECTIONS } from "@/catalog/sections";
import { useInvitesWaiting } from "@/collaboration/invites";
import { EmptyState } from "@/components/EmptyState";
import { LargeTitleScreen } from "@/components/LargeTitleScreen";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { TextButton } from "@/components/TextButton";
import { HomeSection } from "@/home/HomeSection";
import { folderPhrase } from "@/library/folderPhrase";
import {
  useHome,
  useLibraryCounts,
  useScanRoots,
  useScanStatus,
  useTrackCount,
} from "@/library/hooks";
import { libraryShelfTitleLongPress, useLibraryShelf } from "@/library/libraryShelf";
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
 * is left.
 */
function LibraryShelfSection({ id }: { id: HomeSectionId }) {
  const home = useHome();
  const selection = useHomeSelection();
  const endSelection = selection.end;
  useFocusEffect(useCallback(() => () => endSelection(), [endSelection]));
  return home === undefined ? null : <HomeSection id={id} home={home} selection={selection} />;
}

const NativeEntries = nativeTabs
  ? (require("@/chrome/LibraryViewport") as typeof import("@/chrome/LibraryViewport"))
      .LibraryViewport
  : null;

export default function LibraryScreen() {
  useFocusEffect(useCallback(() => openArmedAnchoredMenu("layout-library"), []));
  useScreenContent(true);
  useRenderCount("LibraryScreen");
  useRenderCost("LibraryScreen");
  const { strings, language } = useLocalisation();
  const scanStatus = useScanStatus();
  const trackCount = useTrackCount();
  const roots = useScanRoots();
  const counts = useLibraryCounts();
  const shelf = useLibraryShelf();
  const invitesWaiting = useInvitesWaiting();
  const empty = scanStatus === "done" && trackCount === 0;

  return (
    <LargeTitleScreen
      title={strings.tabs.library}
      titleLongPress={libraryShelfTitleLongPress}
      refreshControl={<RescanRefreshControl />}
    >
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
      <Hairline />
      {NativeEntries ? (
        <NativeEntries
          language={language}
          entries={[
            ...LIBRARY_SECTIONS.map((section) => ({
              id: section.slug,
              label: strings.tabs[section.slug],
              count: counts?.[section.slug],
              onPress: () => router.push(`/library/${section.slug}`),
              onLongPress: () => openLibrarySectionActions(section),
              changed:
                section.slug === "playlists" && invitesWaiting
                  ? strings.collaboration.waiting
                  : undefined,
            })),
            {
              id: "followed",
              label: strings.settings.followedArtists,
              onPress: () => router.push("/settings/followed-artists"),
            },
          ]}
        />
      ) : (
        <>
          {LIBRARY_SECTIONS.map((section) => (
            <EntryRow
              key={section.slug}
              label={strings.tabs[section.slug]}
              count={counts?.[section.slug]}
              onPress={() => router.push(`/library/${section.slug}`)}
              onLongPress={() => openLibrarySectionActions(section)}
              changed={
                section.slug === "playlists" && invitesWaiting
                  ? strings.collaboration.waiting
                  : undefined
              }
            />
          ))}
          <EntryRow
            label={strings.settings.followedArtists}
            onPress={() => router.push("/settings/followed-artists")}
          />
        </>
      )}
      {/* The shelf picked from a long press on the title; None draws nothing and reads nothing. */}
      {shelf !== "none" && <LibraryShelfSection id={shelf} />}
    </LargeTitleScreen>
  );
}
