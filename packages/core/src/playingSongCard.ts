import type { ItemAction } from "./itemActions.ts";
import type { NowPlayingAction, NowPlayingSlot } from "./nowPlayingButtons.ts";

export type PlayingSongCardAction = ItemAction | "lyrics" | "shuffle" | "repeat";

export type PlayingSongCardDownloadKind =
  "download" | "failed" | "waiting" | "progress" | "downloaded";

/**
 * Which version of the card: the full one lists every applicable action, the one without the
 * slots' actions (a hold on Now Playing's Play/Pause) leaves out what the slots hold.
 */
export type PlayingSongCardVersion = "full" | "withoutSlots";

export type PlayingSongCardRepeat = "off" | "all" | "one";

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
}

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

const NEVER: ReadonlySet<string> = new Set([
  "related",
  "sleepTimer",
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
 * actions also leaves out any action a slot holds.
 */
export const playingSongCard = ({
  actions,
  card,
  slots,
  shuffle = false,
  repeat = "off",
  downloadKind,
}: PlayingSongCardOptions): readonly PlayingSongCardEntry[] => {
  const held = card === "withoutSlots" ? slots : [];
  const order: readonly PlayingSongCardAction[] = [
    ...ORDER,
    ...actions.filter(
      (action): action is PlayingSongCardAction =>
        !ORDER.includes(action as PlayingSongCardAction) &&
        !NEVER.has(action) &&
        action !== "dislike" &&
        action !== "delete",
    ),
    "dislike",
    "delete",
  ];
  return order.flatMap((action): PlayingSongCardEntry[] => {
    if (NEVER.has(action)) return [];
    if (action !== "editSong" && !actions.includes(action)) return [];
    if (action === "download" && !["download", "failed"].includes(downloadKind)) return [];
    const slot = SLOT_ACTION[action];
    if (slot !== undefined && held.includes(slot)) return [];
    if (action === "shuffle") return [{ action, state: shuffle ? "on" : "off" }];
    if (action === "repeat") return [{ action, state: repeat }];
    return [{ action }];
  });
};
