import {
  parseTakenOut,
  sameTakenOut,
  storedTakenOut,
  takenOutSetting,
  TAKE_OUT_PLAYLISTS,
  type TakenOutList,
  type TakenOutLists,
  type TakeOutId,
} from "@wave/core";
import { useSyncExternalStore } from "react";

import { persistedSetting } from "@/lib/persistedSetting";

const listSetting = (id: TakeOutId) =>
  persistedSetting<TakenOutList>({
    key: takenOutSetting(id),
    synced: true,
    read: parseTakenOut,
    write: storedTakenOut,
    equals: sameTakenOut,
  });

/**
 * The songs taken out of Forgotten favorites, Just arrived and Never played (Core's
 * `smartTakenOut.ts`): one synced setting per playlist, newest first, by recording key, apart
 * from the playlist's rules. Free of screens and queries, so Android Auto's service reads it too.
 */
export const takenOutSettings: { readonly [I in TakeOutId]: ReturnType<typeof listSetting> } = {
  "forgotten-favorites": listSetting("forgotten-favorites"),
  "just-arrived": listSetting("just-arrived"),
  "never-played": listSetting("never-played"),
};

let last: { readonly values: readonly TakenOutList[]; readonly lists: TakenOutLists } | null = null;

/** Every playlist's list now: the same object while none of them changed, so a read keyed by it stays. */
export const takenOutListsNow = (): TakenOutLists => {
  const values = TAKE_OUT_PLAYLISTS.map((id) => takenOutSettings[id].get());
  if (last !== null && values.every((value, index) => value === last!.values[index]))
    return last.lists;
  const lists: TakenOutLists = Object.fromEntries(
    TAKE_OUT_PLAYLISTS.flatMap((id, index) =>
      values[index]!.length === 0 ? [] : [[id, values[index]!]],
    ),
  );
  last = { values, lists };
  return lists;
};

const subscribe = (listener: () => void): (() => void) => {
  const stops = TAKE_OUT_PLAYLISTS.map((id) => takenOutSettings[id].subscribe(listener));
  return () => {
    for (const stop of stops) stop();
  };
};

/** Every playlist's list ([takenOutListsNow]); re-renders when one changes. */
export const useTakenOutLists = (): TakenOutLists =>
  useSyncExternalStore(subscribe, takenOutListsNow);
