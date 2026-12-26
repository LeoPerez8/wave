import IconThumbDown from "@tabler/icons-react-native/IconThumbDown";
import IconThumbDownFilled from "@tabler/icons-react-native/IconThumbDownFilled";
import type { StatsSongEntry } from "@wave/client/db/statsSongs";
import {
  discoverTrackId,
  isDisliked,
  statsSongLine,
  type RowMenuAction,
  type StatsSongList,
} from "@wave/core";
import { cloneElement, useCallback, useMemo, type ReactElement } from "react";
import { useWindowDimensions, View } from "react-native";

import { twoLineRowHeight } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { usePositions } from "@/lib/usePositions";
import { useDislikedSongs } from "@/library/dislikes";
import { useLocalisation } from "@/localisation/localisation";
import type { MenuOptions } from "@/playback/ActionsMenu";
import { isSnapshotSong, playRankedSongs } from "@/playback/snapshotSongs";
import { useListSelection } from "@/selection/useListSelection";
import { mixedSongEntry, openMixedSongActions, runMixedSongSwipe } from "@/songs/mixedSongs";
import { SongPreview } from "@/songs/SongList";
import type { SongRowActions } from "@/songs/SongRow";

import { rankedSongsTarget } from "./rankingSelection";
import type { StatsSong } from "./Stats";

const DISLIKE_CELL = 48;

const keyOf = ({ item }: StatsSongEntry): string => discoverTrackId(item);
/** A song known only from its plays has no menu, check or dislike until a tap finds its video. */
const known = ({ item }: StatsSongEntry): boolean => !isSnapshotSong(item);

/** Dislikes a song as its menu does, with Undo on the toast; filled once disliked, when a tap removes it. */
function DislikeSong({ item }: { item: StatsSong }) {
  const { strings } = useLocalisation();
  const disliked = isDisliked(
    useDislikedSongs(),
    item.source === "library" ? { id: item.track.id } : { videoId: item.song.videoId },
  );
  const { title } = item.source === "library" ? item.track : item.song;
  return (
    <IconButton
      icon={disliked ? IconThumbDownFilled : IconThumbDown}
      label={`${strings.itemActions.labels.dislike}, ${title}`}
      accessibilityRole="switch"
      accessibilityState={{ checked: disliked }}
      tone="secondary"
      size={DISLIKE_CELL}
      onPress={() => runMixedSongSwipe(item, disliked ? "removeDislike" : "dislike")}
    />
  );
}

/**
 * One list of Stats' Songs page: rows that play it, open their menu and select as a ranking's do,
 * each with why it's there. Most skipped's have Dislike.
 */
export function StatsSongRows({ kind, songs }: StatsSongList<StatsSongEntry>) {
  const { language } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  const items = useMemo(() => songs.map(({ item }) => item), [songs]);
  const places = usePositions(songs);
  const context = useMemo(() => ({ kind: "stats", id: `songs-${kind}` }) as const, [kind]);
  const listed = useListSelection({ items: songs, keyOf, target: rankedSongsTarget });
  const selection = useMemo(() => ({ ...listed, checkable: known }), [listed]);
  const song = useCallback(
    ({ item, reason }: StatsSongEntry) =>
      mixedSongEntry(
        item,
        {
          detail: statsSongLine(reason, language),
          spokenDetail: statsSongLine(reason, language, "spoken"),
        },
        true,
      ),
    [language],
  );
  const dislikes = kind === "skipped" && !listed.selecting;
  const decorateRow = useCallback(
    (row: ReactElement, entry: StatsSongEntry) =>
      dislikes && known(entry)
        ? cloneElement(row as ReactElement<SongRowActions>, {
            accessory: <DislikeSong item={entry.item} />,
            accessoryWidth: DISLIKE_CELL,
          })
        : row,
    [dislikes],
  );
  return (
    // The rows mount a few a frame: their room is there first, so the lists below don't move.
    <View style={{ minHeight: songs.length * twoLineRowHeight(fontScale) }}>
      <SongPreview
        data={songs}
        keyExtractor={keyOf}
        song={song}
        context={context}
        onPlay={(entry) => void playRankedSongs(items, places.get(entry), context)}
        onMenu={(entry, options: MenuOptions) => openMixedSongActions(entry.item, options)}
        selection={selection}
        onSongSwipe={(entry, shown: RowMenuAction) => runMixedSongSwipe(entry.item, shown)}
        decorateRow={decorateRow}
      />
    </View>
  );
}
