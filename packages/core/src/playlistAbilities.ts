/**
 * How the signed-in listener stands to a playlist: it's theirs alone, one they collaborate on
 * (its owner or a member), someone else's (a YouTube Music playlist), or one they're invited to
 * and haven't joined.
 */
export type PlaylistStanding = "owned" | "collaborative" | "notOwned" | "invited";

/**
 * What a playlist allows (spec #2577). The Playlist page draws its controls from this and never
 * from where the playlist was read, so one Wave doesn't own leaves no empty control behind.
 */
export interface PlaylistAbilities {
  /** Its songs play, open their menu, swipe and are selected. */
  readonly songActions: boolean;
  readonly addSongs: boolean;
  /** Its songs are dragged to a new place, while the list shows the playlist's own order. */
  readonly reorder: boolean;
  readonly remove: boolean;
  readonly sort: boolean;
  readonly rename: boolean;
  readonly changeImage: boolean;
  /** Song suggestions to add close its page. */
  readonly suggestions: boolean;
  /** It can be made collaborative, or already has members to show; null for neither. */
  readonly collaboration: "start" | "members" | null;
}

/** What a playlist allows a listener who stands to it as [standing]. */
export const playlistAbilities = (standing: PlaylistStanding): PlaylistAbilities => {
  const edits = standing === "owned" || standing === "collaborative";
  return {
    songActions: standing !== "invited",
    addSongs: edits,
    reorder: edits,
    remove: edits,
    sort: edits,
    rename: edits,
    changeImage: edits,
    suggestions: edits,
    collaboration: standing === "owned" ? "start" : standing === "notOwned" ? null : "members",
  };
};
