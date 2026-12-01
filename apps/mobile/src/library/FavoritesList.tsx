import { useScreenContent } from "@/lib/screenTiming";
import IconStar from "@tabler/icons-react-native/IconStar";
import { View } from "react-native";

import { grid } from "@/catalog/grid";
import { EmptyState } from "@/components/EmptyState";
import { useLocalisation } from "@/localisation/localisation";

import { FavoritesExportLine } from "./FavoritesExportLine";
import { LibraryReadFeedback } from "./LibraryReadFeedback";
import { useFavoriteSongs } from "./hooks";
import { SongSortButton } from "./SongSortButton";
import { useSortedSongs } from "./songSort";
import { ListIntro, songCount, TrackList } from "./TrackList";

/** Tapping a favorite plays the Favorites list from it. */
const FAVORITES_CONTEXT = { kind: "favorites", id: null } as const;

/** Library › Favorites: every starred song in the sort you chose (most recently starred first until then). */
export function FavoritesList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const starred = useFavoriteSongs();
  const { sort, songs } = useSortedSongs("favorites", starred);
  useScreenContent(songs !== undefined);
  if (songs === undefined) return <LibraryReadFeedback queryKey="favorites" list="favorites" />;

  if (songs.length === 0) {
    return (
      <View style={{ paddingHorizontal: grid.margin }}>
        <EmptyState icon={IconStar} title={strings.library.noFavorites} message={empty} />
      </View>
    );
  }

  return (
    <TrackList
      songs={songs}
      context={FAVORITES_CONTEXT}
      sort={sort}
      findable
      songCards
      header={
        <>
          <FavoritesExportLine />
          <ListIntro
            line={songCount(songs.length, strings)}
            songs={songs}
            context={FAVORITES_CONTEXT}
            sortControl={<SongSortButton kind="favorites" />}
          />
        </>
      }
    />
  );
}
