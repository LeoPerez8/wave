import { useMemo } from "react";
import { releaseAnswerKey, type ReleaseAnswer } from "@wave/core";
import type { PlaylistEntryRow } from "@wave/client";

import { freeTurn } from "@/lib/backgroundWork";
import { useSightedStore } from "@/lib/screenSight";
import { releaseAnswers } from "./releaseAnswers";
import { entryReleaseSong, releaseSongDate, type ReleaseDateSong } from "./releaseSong";
import { onTypedReleaseDatesChanged, typedReleaseDates } from "./typedReleaseDates";

export type PlaylistDates = {
  dates: Readonly<Record<string, ReleaseAnswer>>;
  typed: ReturnType<typeof typedReleaseDates.get>;
};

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
  const dates: Record<string, ReleaseAnswer> = {};
  for (const key of songs.keys()) {
    const answer = releaseAnswers.read(key);
    if (answer) dates[key] = answer;
  }
  let shown: PlaylistDates = { dates, typed: typedReleaseDates.get() };
  const refresh = (keys: Iterable<string>) => {
    const typed = typedReleaseDates.get();
    let changed: Record<string, ReleaseAnswer> | undefined;
    let visible = false;
    for (const key of keys) {
      const group = songs.get(key);
      if (!group) continue;
      const answer = releaseAnswers.read(key);
      if (answer !== shown.dates[key]) {
        changed ??= { ...shown.dates };
        if (answer) changed[key] = answer;
        else delete changed[key];
      } else if (typed === shown.typed) continue;
      // On resume, include every change since the screen was covered, even after a match.
      if (!visible)
        visible = group.some(
          (song) =>
            releaseSongDate(song, shown.dates, shown.typed, key) !==
            releaseSongDate(song, changed ?? shown.dates, typed, key),
        );
    }
    if (visible) shown = { dates: changed ?? shown.dates, typed };
    return visible;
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
      let active = true;
      const needed = Array.from(songs)
        .filter(([, group]) => group.some((song) => song.original == null))
        .map(([key]) => key);
      void releaseAnswers
        .warm(
          needed,
          () => active,
          () => freeTurn("playlist release dates"),
        )
        .then(() => {
          if (active) changed(needed);
        })
        .catch(() => {
          /* Retry persisted answers when the screen returns. */
        });
      return () => {
        active = false;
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
