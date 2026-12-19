/**
 * What Made for you's rules (Core's `madeForYouPlaylists`) read from the
 * Library: for Just arrived, the songs added from a moment on. Core decides
 * the window, the order and what's left out; this read only bounds what it
 * reads, so Home doesn't read the whole Library for it.
 */
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { songRows, type TrackRow } from "./tracks.ts";

/** The Library's songs (missing ones too, as its lists show them) added at [from] or later. */
export const songsAddedSince = (db: LibraryDatabase, from: number): TrackRow[] =>
  songRows(db, "library", sql`WHERE "tracks"."added_at" >= ${from}`);
