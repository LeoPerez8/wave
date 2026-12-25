import { AnimatedLegendList } from "@legendapp/list/reanimated";
import {
  browseSortHasSpine,
  genreBarShare,
  genreFamilyList,
  genreFindText,
  genreListRows,
  largestGenre,
  spineEntries,
  type GenreListEntry,
  type GenreListRow,
  type ListedFamily,
  type ListedGenre,
} from "@wave/core";
import type { GenreRow } from "@wave/client";
import { useCallback, useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { AlphabetSpine } from "@/catalog/AlphabetSpine";
import {
  FAMILY_PLAY,
  familyGenreRowHeight,
  GenreBarRow,
  genreRowHeight,
} from "@/catalog/GenreBarRow";
import { grid } from "@/catalog/grid";
import { PlayShuffle } from "@/catalog/PlayShuffle";
import { useChromeInset } from "@/chrome/chrome";
import { TextButton } from "@/components/TextButton";
import { useLegendListRef } from "@/lib/legendListRef";
import { useScreenContent } from "@/lib/screenTiming";
import { useListScroll } from "@/lib/useListScroll";
import { useTabScrollToTop } from "@/lib/useTabScrollToTop";
import { useLocalisation } from "@/localisation/localisation";
import { heldAnimatedListScroll } from "@/motion/HeldScrollLock";
import { openGenreActions } from "@/playback/ActionsMenu";
import type { ActionItems, GenreItem } from "@/playback/actionTargets";
import { playTarget } from "@/playback/playTarget";
import { selectableRow } from "@/selection/selectableRow";
import { useListSelection } from "@/selection/useListSelection";

import { ListHead, ListTop, NothingYet } from "./BrowseLists";
import { useBrowseSort } from "./browseSort";
import { FindFrame, useFindInLegendList } from "./FindInPlaylist";
import { genreView } from "./genreView";
import { useGenres } from "./hooks";
import { LibraryReadFeedback } from "./LibraryReadFeedback";
import { openGenre } from "./routes";
import { useLibraryQueryState } from "./sharedQueries";
import { BrowseSortButton } from "./SongSortButton";
import { SpineRow } from "./SpineHead";
import { useSpineEntries } from "./useSpine";

type Genre = ListedGenre<GenreRow>;
type Family = ListedFamily<Genre>;
type Entry = GenreListEntry<Genre>;
type Row = GenreListRow<Genre>;

const named = (entry: Entry): Genre | Family =>
  entry.kind === "family" ? entry.family : entry.genre;
const findEntry = (entry: Entry) => genreFindText(named(entry).name);
const entryKey = (entry: Entry): string => entry.key;
const rowKey = (row: Row): string => row.key;
const rowType = (row: Row): string => row.kind;

/** What a family's actions act on: all its genres' songs, or its only genre. */
const familyItem = ({ name, sort, trackCount, genres }: Family): GenreItem =>
  genres.length === 1 ? genres[0]! : { id: genres[0]!.id, name, sort, trackCount, genres };
const actionItems = (entries: readonly Entry[]): ActionItems => ({
  kind: "genre",
  items: entries.map((entry) => (entry.kind === "family" ? familyItem(entry.family) : entry.genre)),
});

const familyTarget = (family: Family): ActionItems => ({
  kind: "genre",
  items: [familyItem(family)],
});

const NONE_OPEN: ReadonlySet<string> = new Set();

const rowHeight = (row: Row, fontScale: number): number => {
  switch (row.kind) {
    case "family":
      return genreRowHeight(fontScale, row.open !== true && row.family.line !== null);
    case "genre":
      return genreRowHeight(fontScale, row.genre.line !== null);
    case "play":
      return FAMILY_PLAY.height;
    case "familyGenre":
      return familyGenreRowHeight(fontScale) + (row.last ? FAMILY_PLAY.after : 0);
  }
};

/**
 * Library › Genres (#2856): the genre families, each unfolding in place into Play, Shuffle and its
 * genres, or every genre with its family under it; a button on the count line switches between
 * them. Core's `genreFamilyList` works both out from the genres' counts, which are in memory, so
 * neither the list nor a family being unfolded reads a song. A bar is as long as its family or genre is
 * relative to the largest, a scale that Find narrowing the list keeps. Find looks through every
 * family and genre in both views.
 */
export function GenresList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const stored = useGenres();
  const sort = useBrowseSort("genres");
  const view = genreView.useValue();
  const all = useMemo(() => genreFamilyList(stored, strings, sort), [stored, strings, sort]);
  const largest = useMemo(
    () => ({ family: largestGenre(all.families), genre: largestGenre(all.genres) }),
    [all],
  );
  // Kept while the screen lives, whichever view shows.
  const [open, setOpen] = useState(NONE_OPEN);
  const toggle = useCallback(
    (key: string) =>
      setOpen((before) => {
        const after = new Set(before);
        if (!after.delete(key)) after.add(key);
        return after;
      }),
    [],
  );

  const list = useLegendListRef();
  useTabScrollToTop(list);
  const bottomInset = useChromeInset();
  const { fontScale } = useWindowDimensions();
  const find = useFindInLegendList(list, all.findEntries, findEntry, true);
  const { legendProps } = useListScroll(find.initialOffset, true);
  const viewEntries = view === "families" ? all.familyEntries : all.genreEntries;
  const entries = find.found === null ? viewEntries : find.shown;
  const rows = useMemo(() => genreListRows(entries, open), [entries, open]);

  const letters = useMemo(() => {
    if (!browseSortHasSpine(sort)) return [];
    // A letter's place among the entries, and then among the rows the open families add.
    const rowOf = new Map(rows.map((row, index) => [row.key, index]));
    return spineEntries(viewEntries.map((entry) => named(entry).sort)).map((letter) => ({
      ...letter,
      index: rowOf.get(viewEntries[letter.index]!.key) ?? 0,
    }));
  }, [viewEntries, rows, sort]);
  const spine = useSpineEntries(letters, list);
  const inset = find.found === null ? spine.rowInset : 0;

  // A family or genre checked stays checked in the other view, under Find and inside its family.
  const byKey = useMemo(
    () => new Map([...all.familyEntries, ...all.genreEntries].map((entry) => [entry.key, entry])),
    [all],
  );
  const lookup = useCallback((key: string) => byKey.get(key), [byKey]);
  const selection = useListSelection({
    items: entries,
    keyOf: entryKey,
    target: actionItems,
    lookup,
  });

  // Legend List draws a mounted row again only when its item or this changes, and a row takes its
  // height, which follows the text, from `renderItem` (#2755).
  const rowState = useMemo(() => ({ selection, fontScale }), [selection, fontScale]);
  const renderItem = useCallback(
    ({ item: row }: { item: Row }) => {
      if (row.kind === "play")
        return (
          <SpineRow inset={inset}>
            <View style={{ height: FAMILY_PLAY.height, paddingLeft: FAMILY_PLAY.paddingLeft }}>
              <PlayShuffle
                onPlay={() => playTarget(familyTarget(row.family), false)}
                onShuffle={() => playTarget(familyTarget(row.family), true)}
              />
            </View>
          </SpineRow>
        );
      if (row.kind === "family") {
        const { family } = row;
        const item = familyItem(family);
        return (
          <SpineRow inset={inset}>
            <GenreBarRow
              name={family.name}
              line={row.open === true ? null : family.line}
              trackCount={family.trackCount}
              share={genreBarShare(family.trackCount, largest.family)}
              parts={family.genres}
              open={row.open}
              height={rowHeight(row, fontScale)}
              {...selectableRow<Entry>(
                { kind: "family", key: row.key, family },
                selection,
                () => (row.open === null ? openGenre(item.id, item) : toggle(family.key)),
                (options) => openGenreActions(item, options),
              )}
            />
          </SpineRow>
        );
      }
      const { genre } = row;
      const inFamily = row.kind === "familyGenre";
      const largestHere = inFamily ? row.family.genres[0]!.trackCount : largest.genre;
      return (
        <SpineRow inset={inset}>
          <GenreBarRow
            name={genre.name}
            line={inFamily ? null : genre.line}
            trackCount={genre.trackCount}
            share={genreBarShare(genre.trackCount, largestHere)}
            inFamily={inFamily}
            height={inFamily ? familyGenreRowHeight(fontScale) : rowHeight(row, fontScale)}
            {...selectableRow<Entry>(
              { kind: "genre", key: `genre:${genre.id}`, genre },
              selection,
              () => openGenre(genre.id, genre),
              (options) => openGenreActions(genre, options),
            )}
          />
        </SpineRow>
      );
    },
    [inset, largest, fontScale, selection, toggle],
  );

  const read = useLibraryQueryState("genres");
  useScreenContent(read === "ready");
  if (read !== "ready")
    return <LibraryReadFeedback queryKey="genres" state={read} list="genres" shape="genres" scan />;
  if (stored.length === 0) return <NothingYet message={empty} />;
  const families = view === "families";
  const head = (
    <ListHead
      line={
        families
          ? strings.library.familyCount(all.families.length)
          : strings.library.kindCounts.genre(all.genres.length)
      }
      sortControl={
        <>
          <TextButton
            label={families ? strings.library.seeGenres : strings.library.seeFamilies}
            labelVariant={{ variant: "subheadline", weight: 500 }}
            labelProps={{ numberOfLines: 1 }}
            onPress={() => genreView.set(families ? "genres" : "families")}
          />
          <BrowseSortButton list="genres" />
        </>
      }
    />
  );
  return (
    <FindFrame find={find} of="genres">
      <AnimatedLegendList
        {...legendProps}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderScrollComponent={heldAnimatedListScroll}
        ref={list}
        className="flex-1"
        data={rows}
        keyExtractor={rowKey}
        getItemType={rowType}
        renderItem={renderItem}
        extraData={rowState}
        estimatedItemSize={genreRowHeight(fontScale, true)}
        getFixedItemSize={(row: Row) => rowHeight(row, fontScale)}
        recycleItems
        contentContainerStyle={{
          paddingLeft: grid.margin,
          paddingRight: grid.margin,
          paddingBottom: bottomInset,
          minHeight: find.minHeight,
        }}
        initialScrollOffset={find.initialScrollOffset}
        ListHeaderComponent={<ListTop find={find} of="genres" spine={spine} head={head} />}
      />
      {spine.show && find.found === null && (
        <AlphabetSpine
          entries={spine.entries}
          onJump={spine.onJump}
          topRow={spine.topRow}
          headHeight={spine.headHeight}
        />
      )}
    </FindFrame>
  );
}
