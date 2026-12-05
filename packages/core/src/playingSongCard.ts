import type { NowPlayingAction, NowPlayingSlot } from "./nowPlayingButtons.ts";

export type PlayingSongCardAction =
  | "addToPlaylist"
  | "lyrics"
  | "magicQueue"
  | "shuffle"
  | "repeat"
  | "download"
  | "goToArtist"
  | "goToAlbum"
  | "share"
  | "editSong"
  | "dislike"
  | "delete";

export type PlayingSongCardRepeat = "off" | "all" | "one";

export type PlayingSongCardEntry =
  | { readonly action: Exclude<PlayingSongCardAction, "shuffle" | "repeat"> }
  | { readonly action: "shuffle"; readonly state: "on" | "off" }
  | { readonly action: "repeat"; readonly state: PlayingSongCardRepeat };

export interface PlayingSongCardOptions {
  /** Actions the playing song itself can perform, from itemActions/ytSongActions. */
  readonly actions: readonly string[];
  /** All seven Now Playing slots. */
  readonly slots: readonly NowPlayingSlot[];
  readonly shuffle?: boolean | undefined;
  readonly repeat?: PlayingSongCardRepeat | undefined;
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
  "editSong",
  "dislike",
  "delete",
];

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
  dislike: "dislike",
  delete: "delete",
};

/** The visible playing song card: applicable actions in fixed order, less any action held in a slot. */
export const playingSongCard = ({
  actions,
  slots,
  shuffle = false,
  repeat = "off",
}: PlayingSongCardOptions): readonly PlayingSongCardEntry[] =>
  ORDER.flatMap((action): PlayingSongCardEntry[] => {
    if (action !== "editSong" && !actions.includes(action)) return [];
    const slot = SLOT_ACTION[action];
    if (slot !== undefined && slots.includes(slot)) return [];
    if (action === "shuffle") return [{ action, state: shuffle ? "on" : "off" }];
    if (action === "repeat") return [{ action, state: repeat }];
    return [{ action }];
  });
