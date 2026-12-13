import { useMemo } from "react";
import { releaseAnswerKey } from "@wave/core";
import type { PlaylistEntryRow } from "@wave/client";

import { useSightedStore } from "@/lib/screenSight";
import { releaseAnswers } from "./releaseAnswers";
import { entryReleaseSong, releaseSongDate, type ReleaseDateSong } from "./releaseSong";
import { onTypedReleaseDatesChanged, typedReleaseDates } from "./typedReleaseDates";

const snapshot = () => ({ dates: releaseAnswers.get(), typed: typedReleaseDates.get() });
export type PlaylistDates = ReturnType<typeof snapshot>;

const idle = { subscribe: () => () => {}, get: () => undefined };

const playlistDates = (entries: readonly PlaylistEntryRow[]) => {
  const songs = new Map<string, ReleaseDateSong[]>();
  for (const entry of entries) {
    const song = entryReleaseSong(entry);
    const key = releaseAnswerKey(song);
    const group = songs.get(key);
    if (group) group.push(song);
    else songs.set(key, [song]);
  }
  let shown = snapshot();
  const refresh = (keys: Iterable<string>) => {
    let next: PlaylistDates | undefined;
    for (const key of keys) {
      const group = songs.get(key);
      if (!group) continue;
      next ??= snapshot();
      if (shown.dates === next.dates && shown.typed === next.typed) return false;
      for (const song of group) {
        if (
          releaseSongDate(song, shown.dates, shown.typed) !==
          releaseSongDate(song, next.dates, next.typed)
        ) {
          shown = next;
          return true;
        }
      }
    }
    return false;
  };
  return {
    get: () => shown,
    subscribe: (tell: () => void) => {
      const changed = (keys: Iterable<string>) => {
        if (refresh(keys)) tell();
      };
      const stopAnswers = releaseAnswers.subscribe((key) => changed([key]));
      const stopTyped = onTypedReleaseDatesChanged(changed);
      // While covered we hear no changes. Compare once when following resumes.
      refresh(songs.keys());
      return () => {
        stopAnswers();
        stopTyped();
      };
    },
  };
};

/** One visible subscription for both the sorted list and its row years. */
export function usePlaylistDates(entries: readonly PlaylistEntryRow[] | undefined) {
  const store = useMemo(() => (entries?.length ? playlistDates(entries) : idle), [entries]);
  return useSightedStore<PlaylistDates | undefined>(store.subscribe, store.get);
}
