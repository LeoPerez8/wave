import type { LegendListRef } from "@legendapp/list/react-native";
import { recognizedSongsActedOn, selectedCount, selectionWithin } from "@wave/core";
import { useCallback, useEffect, useMemo, type RefObject } from "react";

import type { TrackItem } from "@/playback/actionTargets";
import { useIsSelecting } from "@/selection/selection";
import { useDragSelect, type DragSelectOptions } from "@/selection/useDragSelect";
import { useListSelection } from "@/selection/useListSelection";
import type { SongListSelection } from "@/songs/SongList";
import { libraryFinderForRows } from "@/ytmusic/libraryFinder";

import { useDragSelectPreview } from "./dragSelectPreview.ts";
import { libraryListQueries } from "./hooks";
import type { RecognizedSongEntry } from "./recognizedSongs";
import { useLibraryQuery } from "./sharedQueries";

/** A row of Recognized songs: a day's heading, or a match under it. */
export type RecognizedRow =
  | { readonly kind: "day"; readonly key: string; readonly title: string }
  | { readonly kind: "song"; readonly key: string; readonly song: RecognizedSongEntry };

export const recognizedRowKey = (row: RecognizedRow): string => row.key;
/** A match can be checked, a day's heading can't. */
const checkable = (row: RecognizedRow): boolean => row.kind === "song";

/**
 * Recognized songs' selection: each checked match acts as its song (Core's
 * `recognizedSongsActedOn`). The Library is read only while selecting, and the bar waits for it.
 * A match that leaves the list while selecting (removed, cleared, dropped for a newer one) is
 * unchecked, and the last one to go ends the selection.
 */
export function useRecognizedSelection(
  rows: readonly RecognizedRow[],
  list: RefObject<LegendListRef | null>,
  scroll: DragSelectOptions<RecognizedRow>["scroll"],
) {
  const library = useLibraryQuery(useIsSelecting() ? libraryListQueries.songs : null, null);
  const target = useCallback(
    (selected: readonly RecognizedRow[]) => {
      if (library === null) return null;
      const matches = selected.flatMap((row) => (row.kind === "song" ? [row.song.match] : []));
      const songs = recognizedSongsActedOn(matches, {
        tracks: library,
        find: libraryFinderForRows(library),
      });
      return {
        kind: "track" as const,
        items: songs.map((song): TrackItem =>
          song.source === "library"
            ? { song: song.track }
            : song.source === "stream"
              ? { ytSong: song.song }
              : { unsearched: song.song },
        ),
      };
    },
    [library],
  );
  const items = useMemo(() => rows.filter(checkable), [rows]);
  const listSelection = useListSelection({ items, keyOf: recognizedRowKey, target });

  const { selection: checked, set } = listSelection;
  useEffect(() => {
    if (checked === null) return;
    const left = selectionWithin(checked, items.map(recognizedRowKey));
    if (left !== checked) set(left, selectedCount(left) === 0);
  }, [checked, items, set]);

  const dragSelect = useDragSelect({
    list,
    scroll,
    data: rows,
    keyOf: recognizedRowKey,
    canCheck: checkable,
    selection: listSelection,
  });
  useDragSelectPreview({
    rows: items,
    keyOf: recognizedRowKey,
    start: listSelection.start,
    selection: listSelection,
    ready: items.length > 0,
  });
  const selection = useMemo(
    (): SongListSelection<RecognizedRow> => ({ ...listSelection, checkable }),
    [listSelection],
  );
  return { selection, dragSelect };
}
