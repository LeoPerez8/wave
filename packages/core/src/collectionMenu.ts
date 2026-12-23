/**
 * A playlist's, album's, artist's or genre's long-press menu opens from a few facts read at
 * once, never from the collection's songs (#1644). An entry whose state needs the songs (a
 * playlist's download entries, Fix Songs) keeps its place in a reserved slot: rows that show
 * from the first frame, waiting, and settle once the songs are read after it, without
 * anything joining, leaving or moving.
 */
import type { YtPlaylistDownloadAction } from "./ytSongsDownload.ts";

/** What a playlist's menu knows of its download as it opens, without reading its entries. */
export interface DownloadSlotFacts {
  /** It holds YT Music or unsearched entries: something it could download. */
  readonly downloadable: boolean;
  /** Every entry is a file here and one was downloaded from YouTube Music: all of it is downloaded. */
  readonly allDownloaded?: boolean | undefined;
  /** Songs of its download group are waiting or downloading (the journal, in memory). */
  readonly onItsWay: boolean;
}

/** The entry a reserved download row stands for until it settles. */
export type DownloadSlotAction = YtPlaylistDownloadAction | "pauseDownloads" | "removeDownloads";

/**
 * The rows a playlist's menu reserves for its download entries, each as the entry it most
 * likely settles to: Pause and Cancel while its songs are on their way, else the one row
 * Download Playlist, Retry Failed or Remove Downloads takes; none with nothing to download or
 * remove.
 */
export const downloadSlot = ({
  downloadable,
  allDownloaded = false,
  onItsWay,
}: DownloadSlotFacts): readonly DownloadSlotAction[] => {
  if (onItsWay) return ["pauseDownloads", "cancelPlaylistDownload"];
  if (allDownloaded) return ["removeDownloads"];
  return downloadable ? ["downloadPlaylist"] : [];
};

/** One reserved row: waiting under the entry it stands for, or settled to an entry read. */
export type SlotRow<A, E> =
  | { readonly kind: "waiting"; readonly action: A }
  | { readonly kind: "settled"; readonly entry: E };

/**
 * A reserved slot's rows: each of [reserved] waits until [settled], the entries the read
 * found (null before it), fills them in order. The slot keeps its size: a row the read leaves
 * empty stays waiting (inert), and with more entries than rows the last entry takes the last
 * row (a Cancel stays reachable), the rest showing at the next open.
 */
export const settleSlot = <A, E>(
  reserved: readonly A[],
  settled: readonly E[] | null,
): readonly SlotRow<A, E>[] => {
  const fits =
    settled === null || settled.length <= reserved.length || reserved.length === 0
      ? settled
      : [...settled.slice(0, reserved.length - 1), ...settled.slice(-1)];
  return reserved.map((action, index): SlotRow<A, E> => {
    const entry = fits?.[index];
    return entry === undefined ? { kind: "waiting", action } : { kind: "settled", entry };
  });
};

/**
 * A collection menu's entries in the order its sheet lists them: [actions] (Core's
 * `itemActions`, `albumMenu`), its [downloads] right after Add to Playlist (none without it) and
 * a playlist's Pin to Top or Unpin,
 * then [extras] (a playlist's Graveyard, a new release's Go to Artist and Hide), and Select
 * last. An extra takes the place of the planned entry of the same action, so a new release's
 * own Go to Artist is its only one. The React menu and the native host's plan (#2252) list them
 * alike.
 */
export const orderMenuEntries = <E extends { readonly action: string }>(
  actions: readonly E[],
  downloads: readonly E[],
  extras: readonly E[],
): E[] => {
  const own = new Set(extras.map((entry) => entry.action));
  const pin = actions.find(({ action }) => action === "pinPlaylist" || action === "unpinPlaylist");
  const before = pin?.action ?? "addToPlaylist";
  const withDownloads = actions.flatMap((entry) =>
    own.has(entry.action) ? [] : entry.action === before ? [entry, ...downloads] : [entry],
  );
  return [
    ...withDownloads.filter((entry) => entry.action !== "select"),
    ...extras,
    ...withDownloads.filter((entry) => entry.action === "select"),
  ];
};
