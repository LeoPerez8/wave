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
import { collectionSongIds } from "@/library/sectionSongs";
import {
  genreItemIds,
  type ActionItems,
  type ItemOf,
  type TrackItem,
} from "@/playback/actionTargets";
import type { PlaylistRow } from "@wave/client";

const track = (item: TrackItem) =>
  songLength(
    ("song" in item ? item.song : "ytSong" in item ? item.ytSong : item.unsearched).durationMs,
  );
const playlist = (item: PlaylistRow) => listLength(item.durationMs, item.unknownLengthCount);

interface CollectionIndex extends ReturnType<typeof createLibraryLengths> {
  /** The ids of the songs each genre checked so far lists. */
  readonly genreSongs: Map<number, Promise<readonly number[]>>;
}

const indices = new WeakMap<LibraryRows, CollectionIndex>();

// Build the collection index after selection opens. Subsequent taps read only selected ids.
function collectionIndex(rows: LibraryRows) {
  let index = indices.get(rows);
  if (!index) {
    index = { ...createLibraryLengths(rows), genreSongs: new Map() };
    indices.set(rows, index);
  }
  return index;
}

/** The length of the songs the genres [ids] list, each once. */
const genresLength = async (
  { genreSongs, songs }: CollectionIndex,
  ids: readonly number[],
): Promise<SelectionLength> => {
  const lists = ids.map((id) => {
    const known = genreSongs.get(id);
    if (known !== undefined) return known;
    const read = collectionSongIds("genre", id);
    genreSongs.set(id, read);
    // A read that failed is tried again when the genre is next checked.
    read.catch(() => genreSongs.delete(id));
    return read;
  });
  return songs((await Promise.all(lists)).flat());
};

/**
 * The length of the genres [ids] (joined, "" for none), by the songs they list: their tags don't
 * say them. The one before stays until the next is read, as the ids of a genre newly checked are.
 */
function useGenresLength(ids: string, index: CollectionIndex | undefined): SelectionLength {
  const [length, setLength] = useState(UNKNOWN_LENGTH);
  const selecting = ids !== "";
  useEffect(() => {
    if (!selecting || index === undefined) return;
    let current = true;
    const show = (read: SelectionLength) => {
      if (current) setLength(read);
    };
    genresLength(index, ids.split(",").map(Number)).then(show, () => show(UNKNOWN_LENGTH));
    return () => {
      current = false;
    };
  }, [selecting, ids, index]);
  useEffect(() => (selecting ? () => setLength(UNKNOWN_LENGTH) : undefined), [selecting]);
  return length;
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
  const genres = useGenresLength(
    target?.kind === "genre" ? target.items.flatMap(genreItemIds).join() : "",
    index,
  );
  // One length per item kind; a mixed selection's entries go through the same map.
  const lengths: {
    readonly [K in Exclude<ItemKind, "genre">]: (item: ItemOf[K]) => SelectionLength;
  } = {
    track,
    playlist,
    album: ({ id }) => index?.album(id) ?? UNKNOWN_LENGTH,
    artist: ({ id }) => index?.artist(id) ?? UNKNOWN_LENGTH,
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
  const lengthOf = <K extends keyof typeof lengths>(kind: K, item: ItemOf[K]): SelectionLength =>
    lengths[kind](item);
  const sumOf = <K extends keyof typeof lengths>(items: {
    readonly kind: K;
    readonly items: readonly ItemOf[K][];
  }) => sumLengths(items.items.map((item) => lengthOf(items.kind, item)));
  if (target === null) return NO_LENGTH;
  return target.kind === "genre" ? genres : sumOf(target);
}
