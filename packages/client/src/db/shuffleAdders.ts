/**
 * Who added each collaborative playlist item Even Shuffle orders, so the members take turns
 * (Core's `Shuffle`, `adders`). Kept free of Expo so the store tests run it against a real
 * SQLite (`testDatabase.ts`).
 */
import { inArray } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

/**
 * The account that added each of the playlist items among [itemIds], by item id, as the sync
 * service recorded it; items with no recorded adder (a playlist that was never collaborative)
 * are left out.
 */
export const shuffleAdders = (
  db: LibraryDatabase,
  itemIds: readonly number[],
): Map<number, string> =>
  new Map(
    chunks([...new Set(itemIds)]).flatMap((some) =>
      db
        .select({ id: schema.playlistItems.id, addedBy: schema.playlistItems.addedBy })
        .from(schema.playlistItems)
        .where(inArray(schema.playlistItems.id, some))
        .all()
        .flatMap(({ id, addedBy }): [number, string][] =>
          addedBy === null ? [] : [[id, addedBy]],
        ),
    ),
  );
