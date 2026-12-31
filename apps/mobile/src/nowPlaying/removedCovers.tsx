import { artworkUri } from "@wave/client/artworkUri";
import { RADIUS } from "@wave/core";
import { View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { showUndoToast } from "@/overlay/undoToast";
import { queueTracks } from "@/playback/queueTracks";

/** More covers than this are a stack nobody can tell apart. */
const STACK = 3;
const SIZE = CELL * 4;
/** What each cover under the first shows of itself. */
const STEP = CELL * 1.5;

/** The covers of [entries], about to leave the queue, by key: read before their songs are let go. */
export const coversOf = (
  entries: readonly { readonly key: string; readonly trackId: string }[],
): ReadonlyMap<string, string | undefined> =>
  new Map(
    // One more, for the playing song, which stays.
    entries
      .slice(0, STACK + 1)
      .map(({ key, trackId }) => [key, artworkUri(queueTracks.get().get(trackId), "thumbnail")]),
  );

/**
 * Says [text], that the songs with [keys] left the queue, on a toast with up to three of their
 * [covers] beside Undo, which runs [undo].
 */
export const showRemoved = (
  text: string,
  keys: readonly string[],
  covers: ReadonlyMap<string, string | undefined>,
  undo: () => void,
): void => {
  const shown = keys.slice(0, STACK);
  void showUndoToast(
    text,
    undo,
    <View
      style={{
        width: SIZE + STEP * (shown.length - 1),
        height: SIZE,
        // Taller than the line beside it, and the pill keeps its height.
        marginVertical: -CELL / 2,
      }}
    >
      {shown
        .map((key, at) => (
          <View key={key} style={{ position: "absolute", left: STEP * at, top: 0 }}>
            <Artwork uri={covers.get(key)} size={SIZE} radius={RADIUS.row} />
          </View>
        ))
        .reverse()}
    </View>,
  );
};
