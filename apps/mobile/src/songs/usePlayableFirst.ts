import { playableFirst, raisesPlayable, raiseWait, type QueueContext } from "@wave/core";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { createScrollHold } from "@/motion/scrollHold";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { useIsSelecting } from "@/selection/selection";

import type { ListedSong } from "./mixedSongs";
import type { RowMotion } from "./useRowMotion";

/** Whether [song] plays with no connection: its file is on this phone. */
export const playsOffline = (song: ListedSong): boolean =>
  song.source === "library" && song.track.path !== null;

const OWN_ORDER: RowMotion = { sort: "own" };
const PLAYABLE_FIRST: RowMotion = { sort: "playable" };

/**
 * [listed] as a list played from [context] shows it: Core's `playableFirst` once the phone has been
 * offline a while. A list opened offline opens so. [listProps] go to its `SongList`, whose rows
 * walk to the new order once no finger scrolls them and no selection is open.
 */
export function usePlayableFirst<T>(
  listed: readonly T[],
  songOf: (item: T) => ListedSong,
  context: QueueContext,
) {
  const held = useIsSelecting();
  const offline = !useSyncExternalStore(subscribeConnectivity, online);
  const [raised, setRaised] = useState(() => offline && raisesPlayable(context));
  const [scrolling] = useState(createScrollHold);
  // The end of a scroll the screen is left in may never be heard.
  useFocusEffect(useCallback(() => () => scrolling.release(), [scrolling]));
  const wait = raiseWait({ context, raised, offline, held });
  useEffect(() => {
    if (wait === null) return;
    let asked = true;
    const timer = setTimeout(
      () =>
        scrolling.run(() => {
          if (asked) setRaised(offline);
        }),
      wait,
    );
    return () => {
      asked = false;
      clearTimeout(timer);
    };
  }, [wait, offline, scrolling]);
  const { rows, playing } = useMemo(
    () =>
      raised
        ? playableFirst(listed, (item) => playsOffline(songOf(item)))
        : { rows: listed, playing: 0 },
    [raised, listed, songOf],
  );
  return {
    rows,
    /** What Shuffle draws from: a song that needs the connection would only wait for it. */
    shuffled: useMemo(() => (playing === 0 ? rows : rows.slice(0, playing)), [rows, playing]),
    listProps: { motion: raised ? PLAYABLE_FIRST : OWN_ORDER, ...scrolling.handlers },
  };
}
