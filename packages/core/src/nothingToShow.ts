/**
 * Whether Home and the Library have nothing to show, so they show their empty
 * state ("Nothing here yet", "No music found"). Someone who only streams has
 * no Library song but still has playlists, plays or YT Music: for them
 * neither empty state shows (#2452).
 */

/** What the owner has, each read undefined until it answers. */
export interface ListenerHoldings {
  readonly songs: number | undefined;
  readonly playlists: number | undefined;
  readonly favorites: number | undefined;
  readonly followedArtists: number | undefined;
  /** Whether anything was ever played, streamed songs included. */
  readonly played: boolean | undefined;
  readonly ytMusic: boolean;
}

/**
 * True only when every read has answered and there is no song, playlist,
 * play, favourite or followed artist, with YT Music off.
 */
export const nothingToShow = (held: ListenerHoldings): boolean =>
  !held.ytMusic &&
  held.played === false &&
  held.songs === 0 &&
  held.playlists === 0 &&
  held.favorites === 0 &&
  held.followedArtists === 0;
