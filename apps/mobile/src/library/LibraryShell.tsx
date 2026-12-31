import { useRenderCost } from "@/lib/renderCost";
import { useScreenContent } from "@/lib/screenTiming";
import { useFocusEffect } from "expo-router";
import { useCallback, type ReactNode } from "react";
import IconStack2 from "@tabler/icons-react-native/IconStack2";
import { libraryEntryHolds, type HomeSectionId, type LibraryEntryId } from "@wave/core";

import { Hairline } from "@/catalog/Hairline";
import { useInvitesWaiting } from "@/collaboration/invites";
import { EmptyState } from "@/components/EmptyState";
import { LargeTitleScreen } from "@/components/LargeTitleScreen";
import { ScanProgressBanner } from "@/components/ScanProgressBanner";
import { TextButton } from "@/components/TextButton";
import { HomeSection } from "@/home/HomeSection";
import { folderPhrase } from "@/library/folderPhrase";
import { useHome, useLibraryCounts, useScanRoots, useScanStatus } from "@/library/hooks";
import { libraryEntries } from "@/library/libraryEntriesSetting";
import { libraryEntryLabel } from "@/library/libraryEntryLabel";
import { libraryShelfTitleLongPress, useLibraryShelf } from "@/library/libraryShelf";
import { useNothingToShow } from "@/library/nothingToShow";
import { RECOGNIZED_SONGS_PATH, useRecognizedSongs } from "@/library/recognizedSongs";
import { promptForMusicFolder } from "@/library/promptForMusicFolder";
import { RescanRefreshControl } from "@/library/RescanRefreshControl";
import { useLocalisation } from "@/localisation/localisation";
import { useRenderCount } from "@/perf/perf";
import { MotionSlot } from "@/motion/MotionSlot";
import { PartingRow, PartingRows } from "@/motion/PartingRows";
import { pushPage } from "@/motion/pushPage";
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

/** The shelf's place among the rows that step aside: under every entry. */
const AFTER_ENTRIES = Number.MAX_SAFE_INTEGER;

const entryPath = (id: LibraryEntryId) => {
  if (id === "recognized") return RECOGNIZED_SONGS_PATH;
  if (id === "followed") return "/settings/followed-artists";
  return `/library/${id}` as const;
};

export function useLibraryEntries() {
  const { strings, language } = useLocalisation();
  const counts = useLibraryCounts();
  const invitesWaiting = useInvitesWaiting();
  const recognized = useRecognizedSongs()?.length ?? 0;
  const arranged = libraryEntries.useValue();
  // In the owner's order (Edit Library); an entry counting 0 stays out until it holds something (#2452).
  const shown = arranged.filter((id) => libraryEntryHolds(id, { counts, recognized }));
  return {
    language,
    entries: shown.map((id) => ({
      id,
      label: libraryEntryLabel(id, strings),
      count: id === "followed" ? undefined : id === "recognized" ? recognized : counts?.[id],
      opens: entryPath(id),
      onPress: () => pushPage(entryPath(id)),
      changed: id === "playlists" && invitesWaiting ? strings.collaboration.waiting : undefined,
    })),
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
      <MotionSlot>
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
      </MotionSlot>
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
      <PartingRows>
        <ScanState />
        <Hairline />
        {children}
        <PartingRow index={AFTER_ENTRIES}>
          <LibraryShelf />
        </PartingRow>
      </PartingRows>
    </LargeTitleScreen>
  );
}
