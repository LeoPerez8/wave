import { homeSectionTitle, type HomeSectionId } from "@wave/core";
import { useFocusEffect } from "expo-router";
import { useCallback, type ReactNode } from "react";
import { View } from "react-native";

import { useChromeInset } from "@/chrome/chrome";
import { CELL, grid } from "@/catalog/grid";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useScreenContent } from "@/lib/screenTiming";
import { useLocalisation } from "@/localisation/localisation";
import { HeldScrollView } from "@/motion/HeldScrollLock";
import { PageTopGradient } from "@/pageGradient/PageGradient";
import { type HomeSelection, useHomeSelection } from "@/selection/useHomeSelection";

import { useKeptCommunityPlaylists } from "./communityPlaylists";
import { useFromYourLibrary } from "./fromYourLibrary";
import { CommunityPlaylistTiles, FromYourLibraryTiles, InYourOrbitGrid } from "./HomeSection";
import { useInYourOrbit } from "./inYourOrbit";

/**
 * The full page a Home index row opens (#1699): the section's title over its
 * whole content, scrolled under the chrome, with a selection of its own that
 * ends when the page loses focus. [ready] says its content has answered.
 */
function HomeSectionPage({
  id,
  ready,
  children,
}: {
  id: HomeSectionId;
  ready: boolean;
  children: (selection: HomeSelection) => ReactNode;
}) {
  const { strings } = useLocalisation();
  useScreenContent(ready);
  const bottom = useChromeInset();
  const selection = useHomeSelection();
  const endSelection = selection.end;
  useFocusEffect(useCallback(() => () => endSelection(), [endSelection]));
  return (
    <View className="flex-1 bg-background">
      <PageTopGradient />
      <ScreenHeader title={homeSectionTitle(id, strings)} />
      <HeldScrollView
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          paddingTop: CELL * 2,
          paddingBottom: bottom,
        }}
      >
        {children(selection)}
      </HeldScrollView>
    </View>
  );
}

/** In your orbit's page: its songs as Home's grid drew them; a tap starts a Magic Queue as there. */
export function InYourOrbitPage() {
  const songs = useInYourOrbit();
  return (
    <HomeSectionPage id="in-your-orbit" ready={songs !== undefined}>
      {(selection) =>
        songs !== undefined && <InYourOrbitGrid songs={songs} selection={selection} />
      }
    </HomeSectionPage>
  );
}

/** From your library's page: its playlists in two columns, each opening its playlist. */
export function FromYourLibraryPage() {
  const playlists = useFromYourLibrary();
  return (
    <HomeSectionPage id="from-your-library" ready={playlists !== undefined}>
      {(selection) =>
        playlists !== undefined && (
          <FromYourLibraryTiles playlists={playlists} layout="grid" selection={selection} />
        )
      }
    </HomeSectionPage>
  );
}

/**
 * Community playlists' page: the kept playlists in two columns, each opening
 * its YT Music page. Home, not the page, reads the list again when it's due.
 */
export function CommunityPlaylistsPage() {
  const playlists = useKeptCommunityPlaylists();
  return (
    <HomeSectionPage id="community-playlists" ready>
      {(selection) => (
        <CommunityPlaylistTiles playlists={playlists} layout="grid" selection={selection} />
      )}
    </HomeSectionPage>
  );
}
