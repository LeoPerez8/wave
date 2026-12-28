import type { ItemAction } from "./itemActions.ts";
import type { NowPlayingAction, NowPlayingSlot } from "./nowPlayingButtons.ts";

export type PlayingSongCardAction = ItemAction | "lyrics" | "shuffle" | "repeat" | "saveAsPlaylist";

export type PlayingSongCardDownloadKind =
  "download" | "failed" | "waiting" | "progress" | "downloaded";

/**
 * Which version of the card: the full one lists every applicable action, the one without the
 * slots' actions (a hold on Now Playing's Play/Pause) leaves out what the slots hold.
 */
export type PlayingSongCardVersion = "full" | "withoutSlots";

export type PlayingSongCardRepeat = "off" | "all" | "one";

/**
 * Where the card offers Save as Playlist, which is about the whole queue and not the song: first
 * over a Jam (spec #2118), sixth over any other queue (spec #2629).
 */
export type PlayingSongCardSavePlace = "first" | "sixth";

export type PlayingSongCardEntry =
  | { readonly action: Exclude<PlayingSongCardAction, "shuffle" | "repeat"> }
  | { readonly action: "shuffle"; readonly state: "on" | "off" }
  | { readonly action: "repeat"; readonly state: PlayingSongCardRepeat };

export interface PlayingSongCardOptions {
  /** Actions the playing song itself can perform, from itemActions/ytSongActions. */
  readonly actions: readonly string[];
  readonly card: PlayingSongCardVersion;
  /** All seven Now Playing slots; only the card without the slots' actions reads them. */
  readonly slots: readonly NowPlayingSlot[];
  readonly shuffle?: boolean | undefined;
  readonly repeat?: PlayingSongCardRepeat | undefined;
  /** The same state as Now Playing's Download button; only download/retry states get a card entry. */
  readonly downloadKind: PlayingSongCardDownloadKind;
  /** Save as Playlist's place; the card has none without it. */
  readonly saveAsPlaylist?: PlayingSongCardSavePlace | undefined;
}

/** How many entries stay ahead of a Save as Playlist in sixth place. */
const BEFORE_SAVE = 5;

const ORDER: readonly PlayingSongCardAction[] = [
  "addToPlaylist",
  "lyrics",
  "magicQueue",
  "shuffle",
  "repeat",
  "download",
  "goToArtist",
  "goToAlbum",
  "share",
  // Party Requests (#48): the start card, or the running party's QR code.
  "partyRequests",
  "editSong",
];

const LAST: readonly PlayingSongCardAction[] = [
  "dislike",
  "removeDislike",
  "removeFromPlaylist",
  "takeOut",
  "removeFromQueue",
  "removeFromHistory",
  "removeFromLibrary",
  "delete",
];

const NEVER: ReadonlySet<string> = new Set([
  "related",
  "queue",
  "favorite",
  "unfavorite",
  "playNext",
  "addToQueue",
]);

const SLOT_ACTION: Partial<Record<PlayingSongCardAction, NowPlayingAction>> = {
  addToPlaylist: "addToPlaylist",
  lyrics: "lyrics",
  magicQueue: "magicQueue",
  shuffle: "shuffle",
  repeat: "repeat",
  download: "download",
  goToArtist: "goToArtist",
  goToAlbum: "goToAlbum",
  share: "share",
  partyRequests: "partyRequests",
  dislike: "dislike",
  delete: "delete",
};

/**
 * The visible playing song card: applicable actions in fixed order. The card without the slots'
 * actions also leaves out any action a slot holds. Save as Playlist takes its place among them
 * ([saveAsPlaylist]), last when fewer than five come before it.
 */
export const playingSongCard = ({
  actions,
  card,
  slots,
  shuffle = false,
  repeat = "off",
  downloadKind,
  saveAsPlaylist,
}: PlayingSongCardOptions): readonly PlayingSongCardEntry[] => {
  const held = card === "withoutSlots" ? slots : [];
  const order: readonly PlayingSongCardAction[] = [
    ...ORDER,
    ...actions.filter(
      (action): action is PlayingSongCardAction =>
        !ORDER.includes(action as PlayingSongCardAction) &&
        !NEVER.has(action) &&
        !LAST.includes(action as PlayingSongCardAction),
    ),
    ...LAST,
  ];
  const entries = order.flatMap((action): PlayingSongCardEntry[] => {
    if (NEVER.has(action)) return [];
    if (action !== "editSong" && !actions.includes(action)) return [];
    if (action === "download" && !["download", "failed"].includes(downloadKind)) return [];
    const slot = SLOT_ACTION[action];
    if (slot !== undefined && held.includes(slot)) return [];
    if (action === "shuffle") return [{ action, state: shuffle ? "on" : "off" }];
    if (action === "repeat") return [{ action, state: repeat }];
    return [{ action }];
  });
  if (saveAsPlaylist === undefined) return entries;
  const at = saveAsPlaylist === "first" ? 0 : BEFORE_SAVE;
  return [...entries.slice(0, at), { action: "saveAsPlaylist" }, ...entries.slice(at)];
};
