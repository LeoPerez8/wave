import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createLibraryLengths,
  listLength,
  NO_LENGTH,
  songLength,
  sumLengths,
  UNKNOWN_LENGTH,
  type SelectionLength,
} from "@wave/core";
import { libraryRows, subscribeLibraryRows, type LibraryRows } from "@/library/libraryRows";
import type { ActionItems, MixedItem, TrackItem } from "@/playback/actionTargets";
import type { PlaylistRow } from "@wave/client";

const track = (item: TrackItem) =>
  songLength(
    ("song" in item ? item.song : "ytSong" in item ? item.ytSong : item.unsearched).durationMs,
  );
const playlist = (item: PlaylistRow) => listLength(item.durationMs, item.unknownLengthCount);

const indices = new WeakMap<LibraryRows, ReturnType<typeof createLibraryLengths>>();

// Build the collection index after selection opens. Subsequent taps read only selected ids.
function collectionIndex(rows: LibraryRows) {
  let index = indices.get(rows);
  if (!index) {
    index = createLibraryLengths(rows);
    indices.set(rows, index);
  }
  return index;
}

/**
 * How long the selection [target] plays, for its heading (#2391): songs by
 * their own length, playlists by their totals, albums, artists and genres by
 * their songs in the Library's rows in memory (Core's `createLibraryLengths`,
 * indexed once per change of the rows, after the selection's first frame).
 * What memory can't say counts as unknown ("at least").
 */
export function useSelectionLength(target: ActionItems | null): SelectionLength {
  const rows = useSyncExternalStore(subscribeLibraryRows, libraryRows);
  const needsIndex =
    target?.kind === "album" ||
    target?.kind === "artist" ||
    target?.kind === "genre" ||
    (target?.kind === "mixed" &&
      target.items.some(({ kind }) => kind === "artist" || kind === "album"));
  const [ready, setReady] = useState<LibraryRows | null>(null);
  useEffect(() => {
    if (!needsIndex || !rows) return;
    const timer = setTimeout(() => {
      collectionIndex(rows);
      setReady(rows);
    }, 0);
    return () => clearTimeout(timer);
  }, [needsIndex, rows]);
  const index = rows && ready === rows ? indices.get(rows) : undefined;
  const album = ({ id }: { id: number }) => index?.album(id) ?? UNKNOWN_LENGTH;
  const artist = ({ id }: { id: number }) => index?.artist(id) ?? UNKNOWN_LENGTH;
  const mixed = (entry: MixedItem) => {
    switch (entry.kind) {
      case "track":
        return track(entry.item);
      case "album":
        return album(entry.item);
      case "artist":
        return artist(entry.item);
      case "playlist":
        return playlist(entry.item);
      default:
        return UNKNOWN_LENGTH;
    }
  };
  switch (target?.kind) {
    case "track":
      return sumLengths(target.items.map(track));
    case "playlist":
      return sumLengths(target.items.map(playlist));
    case "album":
      return sumLengths(target.items.map(album));
    case "artist":
      return sumLengths(target.items.map(artist));
    case "genre":
      return sumLengths(target.items.map(({ name }) => index?.genre(name) ?? UNKNOWN_LENGTH));
    case "mixed":
      return sumLengths(target.items.map(mixed));
    default:
      return NO_LENGTH;
  }
}
