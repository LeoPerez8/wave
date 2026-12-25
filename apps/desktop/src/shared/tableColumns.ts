import type { BrowseKind } from "./browse.ts";

/**
 * The columns a Library table shows for its scope (docs/spec-desktop.md, Window and layout), so
 * no header sits over a column that is always empty. The title is always there.
 */
export interface TableColumns {
  /**
   * What leads the title: the thumbnail, or the track number on an album's own page; null for a
   * genre, which has no cover.
   */
  readonly picture: "artwork" | "trackNumber" | null;
  /** A song's artist, or a group's song count. */
  readonly second: "artist" | "songs";
  /** A song's album or an album's artist; null when the scope has nothing to put there. */
  readonly third: "album" | "artist" | null;
  /** The favourite star: songs only. */
  readonly star: boolean;
  /** The length: not in Genres, which reads no song to list itself. */
  readonly time: boolean;
}

export const tableColumns = (kind: BrowseKind): TableColumns => {
  switch (kind) {
    case "album":
      return { picture: "trackNumber", second: "artist", third: null, star: true, time: true };
    case "albums":
      return { picture: "artwork", second: "songs", third: "artist", star: false, time: true };
    case "artists":
    case "playlists":
      return { picture: "artwork", second: "songs", third: null, star: false, time: true };
    case "genres":
      return { picture: null, second: "songs", third: null, star: false, time: false };
    default:
      return { picture: "artwork", second: "artist", third: "album", star: true, time: true };
  }
};
