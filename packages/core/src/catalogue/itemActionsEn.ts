import type { ItemAction } from "../itemActions.ts";
import type { MenuCard, PlayAction } from "../menuLayout.ts";
import { playbackTextEn } from "./playbackTextEn.ts";

/** Long-press menus, selection bars and swipe actions (`itemActions`, `menuLayout`, `swipeActions`). */
export const itemActionsEn = {
  /** What each menu entry says, by `ItemAction`. */
  labels: {
    playNext: "Play Next",
    addToQueue: "Add to Queue",
    magicQueue: "Magic Queue",
    addToPlaylist: "Add to Playlist",
    // Keeps a playlist above the others in the Playlists list, whatever its sort.
    pinPlaylist: "Pin to Top",
    unpinPlaylist: "Unpin",
    favorite: "Favorite",
    unfavorite: "Remove from Favorites",
    dislike: "Dislike",
    removeDislike: "Remove dislike",
    removeFromPlaylist: "Remove from Playlist",
    /** A smart playlist's song: out of that playlist only (Forgotten favorites, Just arrived, Never played). */
    takeOut: "Remove from This Playlist",
    removeFromQueue: "Remove from Queue",
    removeFromHistory: "Remove from History",
    goToAlbum: "Go to Album",
    goToArtist: "Go to Artist",
    // An artist's menu (`artistMenu`): opens the follow card; Following once followed.
    follow: "Follow",
    following: "Following",
    renamePlaylist: "Rename Playlist",
    changeImage: "Change Image",
    adjustImage: "Adjust Image",
    removeImage: "Remove Image",
    share: "Share",
    releaseDate: "Release Date",
    editSong: "Song Details",
    deletePlaylist: "Delete Playlist",
    deletePlaylists: "Delete Playlists",
    // A collaborative playlist's entries (docs/spec.md, Collaborative playlists, The menu).
    makeCollaborative: "Make Collaborative",
    collaboration: "Collaboration",
    leavePlaylist: "Leave Playlist",
    fixSong: "Fix Song",
    fixSongs: "Fix Songs",
    select: "Select",
    delete: "Delete",
    removeFromLibrary: "Remove from Library",
    download: "Download",
    cancelDownload: "Cancel Download",
    retryDownload: "Retry Download",
    downloadMissingSongs: "Download Missing Songs",
    retryFailed: "Retry Failed",
    pauseDownloads: "Pause Downloads",
    resumeDownloads: "Resume Downloads",
    // A fully downloaded playlist or album (`removeDownloads.ts`), with the space it frees under it.
    removeDownloads: "Remove Downloads",
    partyRequests: "Party Requests",
    // The playing song's card opens Now Playing's Related view, named as its slot is.
    related: playbackTextEn.related,
  } satisfies Record<ItemAction, string>,
  /**
   * Shorter captions for a bar button. "Unfavorite" is wider than a button of
   * a seven-button bar: its soft hyphen lets it break into two lines there.
   */
  barLabels: {
    unfavorite: "Un­favorite",
    removeFromPlaylist: "Remove",
    takeOut: "Remove",
    removeFromQueue: "Remove",
    removeFromHistory: "Remove",
    downloadMissingSongs: "Download",
  } satisfies Partial<Record<ItemAction, string>>,
  /**
   * Shorter still, for a bar too crowded for the captions above (Core's `fitActionBar`): one
   * line's words, with soft hyphens where a long one may break.
   */
  barShortLabels: {
    playNext: "Play Next",
    addToQueue: "Queue",
    addToPlaylist: "Play\u00adlist",
    favorite: "Fa\u00advor\u00adite",
    unfavorite: "Un\u00adfa\u00advor\u00adite",
    removeFromPlaylist: "Re\u00admove",
    takeOut: "Re\u00admove",
    removeFromQueue: "Re\u00admove",
    removeFromHistory: "Re\u00admove",
    removeFromLibrary: "Re\u00admove",
    delete: "Delete",
    download: "Down\u00adload",
    downloadMissingSongs: "Down\u00adload",
  } satisfies Partial<Record<ItemAction, string>>,
  /** The play actions, on a menu's cards and its Shuffle row. */
  playLabels: {
    play: "Play",
    playNext: "Play Next",
    addToQueue: "Add to Queue",
    shuffle: "Shuffle",
  } satisfies Record<PlayAction, string>,
  /**
   * A menu card's caption, short enough for a fifth of the sheet (`menuLayout`'s cards); screen
   * readers read the full label (`playLabels`, or the entry's own). Soft hyphens mark where a long
   * word may break, when its card has no room for it whole (`fitMenuCards`).
   */
  cardLabels: {
    share: "Share",
    magicQueue: "Magic",
    play: "Play",
    playNext: "Next",
    addToQueue: "Queue",
    addToPlaylist: "Play\u00adlist",
    favorite: "Fa\u00advor\u00adite",
    unfavorite: "Un\u00adfa\u00advor\u00adite",
  } satisfies Record<MenuCard, string>,
  /** A menu's More row, read by screen readers after its label: it shows the menu's other entries. */
  expandMenu: "Expand menu",
  collapseMenu: "Collapse menu",
  moreHint: "Shows more actions",
  /** Settings › Swipe actions' name for a row's way out (Remove from Playlist, Delete…). */
  remove: "Remove",
  /** What a swiped row says once letting go runs its action. */
  release: "Release",
  /** Song Details' head over the file's details (`songFileLines`). */
  file: "File",
  deleteFromDevice: "Delete from Device",
  /** The Song Details card's lines (`songDetailLines`). */
  songDetails: {
    genre: "Genre",
    family: "Family",
    plays: "Plays",
    lastPlayed: "Last played",
    releaseDate: "Released",
    probable: "probable",
    none: "None",
    add: "Add",
  },
  /** A song's star toggled from a swipe, a menu or the selection bar. */
  addedToFavorites: "Added to Favorites",
  addedSongsToFavorites: (count: number): string => `Added ${count} songs to Favorites`,
  /** [count] songs unstarred; the toast offers Undo. */
  removedFromFavorites: (count: number): string =>
    count === 1 ? "Removed from Favorites" : `${count} songs removed from Favorites`,
  /** A song disliked from a menu or the selection bar; the toast offers Undo. */
  dislikedSong: "Song disliked",
  dislikedSongsCount: (count: number): string => `${count} songs disliked`,
  /** A dislike removed in Settings › Disliked songs; the toast offers Undo. */
  dislikeRemoved: "Dislike removed",
  /** An Add to Queue or a Play Next started on the phone ([count]: the songs that went in). */
  addedToQueue: "Added to Queue",
  addedSongsToQueue: (count: number): string => `Added ${count} songs to Queue`,
  playingNext: "Playing Next",
  playingSongsNext: (count: number): string => `Playing ${count} songs next`,
};
