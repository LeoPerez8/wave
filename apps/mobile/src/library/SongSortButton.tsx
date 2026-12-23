import IconArrowsSort from "@tabler/icons-react-native/IconArrowsSort";
import {
  browseSortsFor,
  sortLabelFor,
  songSortsFor,
  type BrowseList,
  type MenuSort,
  type SongListKind,
} from "@wave/core";

import { IconButton } from "@/components/IconButton";
import { useLocalisation } from "@/localisation/localisation";

import { openSortMenu } from "./SortMenu";
import { setBrowseSort, useBrowseSort } from "./browseSort";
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

/** Library › Albums', Artists' or Genres' sort control, at the end of its count line (#2388, #2659). */
export function BrowseSortButton({ list }: { list: BrowseList }) {
  const sort = useBrowseSort(list);
  return (
    <SortButton
      sort={sort}
      onPress={() =>
        openSortMenu(browseSortsFor(list), sort, (chosen) => setBrowseSort(list, chosen))
      }
    />
  );
}
