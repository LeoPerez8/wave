import { grid } from "@/catalog/grid";
import { openTrackActionsById } from "@/playback/ActionsMenu";
import { runSummarySwipe } from "@/playback/rowSwipe";

import type { FindInList } from "./FindInPlaylist";
import { songIdKey } from "./pagedSongRows";

/**
 * What the Library's song lists read by Track id under a Find field share (Songs, a genre's
 * page): their rows' menu and swipe, and how [find] places the list and hides its [spine].
 * [bottomInset] lets the last row scroll out from under the mini player or selection bar.
 */
export const findableSongListProps = <Spine>(
  find: FindInList<number>,
  spine: Spine,
  bottomInset: number,
  sort: string,
) => ({
  motion: { sort, query: find.query },
  keyboardShouldPersistTaps: "handled" as const,
  keyboardDismissMode: "on-drag" as const,
  data: find.shown,
  keyExtractor: songIdKey,
  onMenu: openTrackActionsById,
  onSongSwipe: runSummarySwipe,
  spine: find.found === null ? spine : undefined,
  contentContainerStyle: {
    paddingLeft: grid.margin,
    paddingRight: grid.margin,
    paddingBottom: bottomInset,
    minHeight: find.minHeight,
  },
  initialScrollOffset: find.initialScrollOffset,
});
