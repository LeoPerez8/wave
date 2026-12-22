import IconArrowsSort from "@tabler/icons-react-native/IconArrowsSort";
import {
  GENRE_SORTS,
  sortLabelFor,
  songSortsFor,
  type MenuSort,
  type SongListKind,
} from "@wave/core";

import { IconButton } from "@/components/IconButton";
import { useLocalisation } from "@/localisation/localisation";

import { openSortMenu } from "./SortMenu";
import { ALBUM_SORTS, ARTIST_SORTS, setBrowseSort, useBrowseSort } from "./browseSort";
import { setGenreSort, useGenreSort } from "./genreSort";
import { setSongSort, useSongSort } from "./songSort";

/** The sort glyph, its label telling screen readers [sort]; its press opens a card. */
function SortButton({ sort, onPress }: { sort: MenuSort; onPress: () => void }) {
  const { language, strings } = useLocalisation();
  return (
    <IconButton
      icon={IconArrowsSort}
      label={strings.library.sortButton(sortLabelFor(language)(sort))}
      opensMenu
      onPress={onPress}
    />
  );
}

/**
 * The sort control of a song list's header (`ListIntro`'s `sortControl`):
 * opens a menu of the [kind] list's sorts next to itself. Its label tells
 * screen readers the current sort.
 */
export function SongSortButton({ kind }: { kind: SongListKind }) {
  const sort = useSongSort(kind);
  return (
    <SortButton
      sort={sort}
      onPress={() => openSortMenu(songSortsFor(kind), sort, (chosen) => setSongSort(kind, chosen))}
    />
  );
}

/** Library › Albums' and Artists' sort control, at the end of the count line. */
export function BrowseSortButton({ list }: { list: "albums" | "artists" }) {
  const sort = useBrowseSort(list);
  return (
    <SortButton
      sort={sort}
      onPress={() =>
        openSortMenu(list === "albums" ? ALBUM_SORTS : ARTIST_SORTS, sort, (chosen) =>
          setBrowseSort(list, chosen),
        )
      }
    />
  );
}

/** Library › Genres' sort control, at the end of its count line: Name or Most songs (#2388). */
export function GenreSortButton() {
  const sort = useGenreSort();
  return <SortButton sort={sort} onPress={() => openSortMenu(GENRE_SORTS, sort, setGenreSort)} />;
}
