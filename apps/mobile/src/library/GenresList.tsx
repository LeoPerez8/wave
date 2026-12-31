import { AnimatedLegendList } from "@legendapp/list/reanimated";
import {
  browseSortHasSpine,
  genreEntryFindText,
  genreEntryNamed,
  genreFamilyList,
  genreListRows,
  spineEntries,
  type GenreListEntry,
  type GenreListRow,
  type ListedFamily,
  type ListedGenre,
} from "@wave/core";
import type { GenreRow } from "@wave/client";
import { useCallback, useMemo, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { ListSpine } from "@/catalog/ListSpine";
import { FAMILY_PLAY, familyGenreRowHeight, genreRowHeight } from "@/catalog/genreBars";
import { GenreBarRow } from "@/catalog/GenreBarRow";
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
import { PartingRow, PartingRows } from "@/motion/PartingRows";
import { useRowArrivals } from "@/motion/rowArrivals";
import { openGenreActions } from "@/playback/ActionsMenu";
import type { ActionItems, GenreItem } from "@/playback/actionTargets";
import { playTarget } from "@/playback/playTarget";
import { selectableRow } from "@/selection/selectableRow";
import { useListSelection } from "@/selection/useListSelection";

import { browseOrder, ListHead, ListOrNothing, ListTop } from "./BrowseLists";
import { useBrowseSort } from "./browseSort";
import { FamilyPlace, SplitFade, SplitGenreRow, useFamilySplit } from "./FamilySplit";
import { FindFrame, useFindInLegendList } from "./FindInPlaylist";
import { genreView } from "./genreView";
import { useGenres } from "./hooks";
import { LibraryReadFeedback, ReadList, useWaited } from "./LibraryReadFeedback";
import { openGenre } from "./routes";
import { useLibraryQueryState } from "./sharedQueries";
import { BrowseSortButton } from "./SongSortButton";
import { useSpineEntries } from "./useSpine";

type Genre = ListedGenre<GenreRow>;
type Family = ListedFamily<Genre>;
type Entry = GenreListEntry<Genre>;
type Row = GenreListRow<Genre>;

const entryKey = (entry: Entry): string => entry.key;
const rowKey = (row: Row): string => row.key;
const rowType = (row: Row): string => row.kind;

/** What a family's actions act on: all its genres' songs, or its only genre. */
const familyItem = (family: Family): GenreItem =>
  family.genres.length === 1 ? family.genres[0]! : family;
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
      return genreRowHeight(fontScale, row.line !== null);
    case "genre":
      return genreRowHeight(fontScale, row.line !== null);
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
 * neither the list nor a family being unfolded reads a song. Find looks through every family and
 * genre in both views.
 */
export function GenresList({ empty }: { empty: string }) {
  const { strings } = useLocalisation();
  const stored = useGenres();
  const read = useLibraryQueryState("genres");
  const sort = useBrowseSort("genres");
  const view = genreView.useValue();
  const all = useMemo(() => genreFamilyList(stored, strings, sort), [stored, strings, sort]);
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
  const find = useFindInLegendList(list, all.findEntries, genreEntryFindText, true);
  const { legendProps } = useListScroll(find.initialOffset, true);
  const viewEntries = view === "families" ? all.familyEntries : all.genreEntries;
  const entries = find.found === null ? viewEntries : find.shown;
  const rows = useMemo(() => genreListRows(all, entries, open), [all, entries, open]);

  const split = useFamilySplit(entries);

  const letters = useMemo(() => {
    if (!browseSortHasSpine(sort)) return [];
    // A letter's place among the entries, and then among the rows the open families add.
    const rowOf = new Map(rows.map((row, index) => [row.key, index]));
    return spineEntries(viewEntries.map((entry) => genreEntryNamed(entry).sort)).map((letter) => ({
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
  const { arrivalOf, moveRow } = useRowArrivals(rows, rowKey, {
    scope: `${view}:${browseOrder(sort)}`,
    arrives: read === "ready",
  });
  const rowState = useMemo(
    () => ({ selection, fontScale, arrivalOf }),
    [selection, fontScale, arrivalOf],
  );
  const renderItem = useCallback(
    ({ item: row, index }: { item: Row; index: number }) => {
      if (row.kind === "play")
        return (
          <PartingRow index={index} style={[{ marginRight: inset }, arrivalOf(row.key)]}>
            <SplitFade flight={split.flightOf(row.family)}>
              <View style={{ height: FAMILY_PLAY.height, paddingLeft: FAMILY_PLAY.paddingLeft }}>
                <PlayShuffle
                  onPlay={() => playTarget(familyTarget(row.family), false)}
                  onShuffle={() => playTarget(familyTarget(row.family), true)}
                />
              </View>
            </SplitFade>
          </PartingRow>
        );
      if (row.kind === "family") {
        const { family } = row;
        const item = familyItem(family);
        return (
          <PartingRow index={index} style={[{ marginRight: inset }, arrivalOf(row.key)]}>
            <FamilyPlace split={split} family={family.key}>
              <GenreBarRow
                opens={"genres" in item ? undefined : item.id}
                name={family.name}
                line={row.line}
                trackCount={family.trackCount}
                share={row.share}
                parts={family.genres}
                open={row.open}
                height={rowHeight(row, fontScale)}
                {...selectableRow<Entry>(
                  { kind: "family", key: row.key, family },
                  selection,
                  () => {
                    if (!("genres" in item)) return openGenre(item.id, item);
                    if (row.open === true) split.close(family);
                    else split.open(family, row.share, fontScale);
                    toggle(family.key);
                  },
                  (options) => openGenreActions(item, options),
                )}
              />
            </FamilyPlace>
          </PartingRow>
        );
      }
      const { genre } = row;
      const bar = {
        opens: genre.id,
        name: genre.name,
        line: row.line,
        trackCount: genre.trackCount,
        share: row.share,
        ...selectableRow<Entry>(
          { kind: "genre", key: `genre:${genre.id}`, genre },
          selection,
          () => openGenre(genre.id, genre),
          (options) => openGenreActions(genre, options),
        ),
      };
      return (
        <PartingRow index={index} style={[{ marginRight: inset }, arrivalOf(row.key)]}>
          {row.kind === "familyGenre" ? (
            <SplitGenreRow
              {...bar}
              flight={split.flightOf(row.family)}
              index={row.family.genres.indexOf(genre)}
              height={familyGenreRowHeight(fontScale)}
            />
          ) : (
            <GenreBarRow {...bar} height={rowHeight(row, fontScale)} />
          )}
        </PartingRow>
      );
    },
    [inset, fontScale, selection, toggle, split, arrivalOf],
  );

  const waited = useWaited(read !== "ready");
  useScreenContent(read === "ready");
  if (read !== "ready")
    return <LibraryReadFeedback queryKey="genres" state={read} list="genres" shape="genres" scan />;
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
    <ReadList waited={waited}>
      <ListOrNothing empty={stored.length === 0 ? empty : null}>
        <FindFrame find={find} of="genres">
          <View nativeID={spine.backdropId} collapsable={false} className="flex-1">
            <PartingRows>
              <AnimatedLegendList
                {...legendProps}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                onScrollBeginDrag={split.drop}
                renderScrollComponent={heldAnimatedListScroll}
                ref={list}
                className="flex-1"
                data={rows}
                keyExtractor={rowKey}
                getItemType={rowType}
                renderItem={renderItem}
                extraData={rowState}
                itemLayoutAnimation={moveRow}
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
            </PartingRows>
          </View>
          <ListSpine spine={find.found === null ? spine : undefined} />
        </FindFrame>
      </ListOrNothing>
    </ReadList>
  );
}
