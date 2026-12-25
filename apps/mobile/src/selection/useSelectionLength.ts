import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createLibraryLengths,
  listLength,
  NO_LENGTH,
  songLength,
  sumLengths,
  UNKNOWN_LENGTH,
  type ItemKind,
  type SelectionLength,
} from "@wave/core";
import { libraryRows, subscribeLibraryRows, type LibraryRows } from "@/library/libraryRows";
import type { ActionItems, ItemOf, TrackItem } from "@/playback/actionTargets";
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
  // One length per item kind; a mixed selection's entries go through the same map.
  const lengths: { readonly [K in ItemKind]: (item: ItemOf[K]) => SelectionLength } = {
    track,
    playlist,
    album: ({ id }) => index?.album(id) ?? UNKNOWN_LENGTH,
    artist: ({ id }) => index?.artist(id) ?? UNKNOWN_LENGTH,
    // A family is as long as its genres: a song's length counts in its own genre alone.
    genre: ({ name, genres }) =>
      genres === undefined
        ? (index?.genre(name) ?? UNKNOWN_LENGTH)
        : sumLengths(genres.map((genre) => index?.genre(genre.name) ?? UNKNOWN_LENGTH)),
    mixed: (entry) => {
      switch (entry.kind) {
        case "track":
        case "album":
        case "artist":
        case "playlist":
          return lengthOf(entry.kind, entry.item);
        default:
          return UNKNOWN_LENGTH;
      }
    },
  };
  const lengthOf = <K extends ItemKind>(kind: K, item: ItemOf[K]): SelectionLength =>
    lengths[kind](item);
  const sumOf = <K extends ItemKind>(items: {
    readonly kind: K;
    readonly items: readonly ItemOf[K][];
  }) => sumLengths(items.items.map((item) => lengthOf(items.kind, item)));
  return target ? sumOf(target) : NO_LENGTH;
}
