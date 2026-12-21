/**
 * One artist menu, whatever the artist was read from (spec #2577): a Library artist and a
 * YouTube Music one list the same entries in the same order, wherever the menu opens. Only what
 * depends on the source differs: Fix Songs works on the Library's files. The menu is planned
 * from the artist's facts alone, as an album's is (`albumMenu`); the app wires each entry to
 * what it does and lays it out (`menuLayout`), which adds Play and Shuffle.
 */

/** Where the artist's songs come from, and what only that source offers. */
export type ArtistMenuSource =
  | {
      readonly kind: "library";
      /** Fix Songs has something to do: online lookups are on and a file lacks something. */
      readonly fixSongs: boolean;
    }
  | { readonly kind: "stream" };

/** What an artist's menu is planned from. */
export interface ArtistMenuFacts {
  readonly source: ArtistMenuSource;
  /** The account follows the artist: the entry reads Following. */
  readonly followed: boolean;
  /** YT Music is on: Magic Queue grows from the artist. */
  readonly ytMusic: boolean;
  /** The menu opened from a list that can select: it offers Select. */
  readonly selectable?: boolean | undefined;
  /** It has no songs to play (a YouTube Music artist read offline): only Follow is left. */
  readonly empty?: boolean | undefined;
}

/** One entry of an artist's menu: Follow reads Following once the artist is followed. */
export type ArtistMenuAction =
  | "playNext"
  | "addToQueue"
  | "magicQueue"
  | "addToPlaylist"
  | "follow"
  | "following"
  | "fixSongs"
  | "select";

export interface ArtistMenuEntry {
  readonly action: ArtistMenuAction;
}

/**
 * An artist's menu entries, in order: Play Next, Add to Queue, Magic Queue (YT Music on), Add
 * to Playlist, Follow or Following, Fix Songs (a Library artist's), Select. Play and Shuffle are
 * the layout's, as for every collection. An artist with no songs offers only Follow.
 */
export const artistMenu = ({
  source,
  followed,
  ytMusic,
  selectable = false,
  empty = false,
}: ArtistMenuFacts): ArtistMenuEntry[] => {
  const follow: ArtistMenuEntry = { action: followed ? "following" : "follow" };
  if (empty) return [follow];
  return [
    { action: "playNext" },
    { action: "addToQueue" },
    ...(ytMusic ? [{ action: "magicQueue" } as const] : []),
    { action: "addToPlaylist" },
    follow,
    ...(source.kind === "library" && source.fixSongs ? [{ action: "fixSongs" } as const] : []),
    ...(selectable ? [{ action: "select" } as const] : []),
  ];
};
