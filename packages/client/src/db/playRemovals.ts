/**
 * Removing plays from Listening History (#2632), and Undo. A removal is a row of its own in
 * `play_removals`, stamped for the Wave account as a dislike is, and the play's row stays: Undo
 * brings it back as it was, at its time. The database marks the play (`play_events.removed`,
 * `playRemovalsMigration.ts`) and takes it out of the kept totals; every other read of the
 * history leaves out the plays marked. Kept free of Expo for the store tests.
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { settlePlayWrite } from "./keptPlayTotals.ts";
import * as schema from "./schema.ts";
import { stamped } from "./sync.ts";

/**
 * The local ids of the plays removed, as a statement: for a read that an index answers alone,
 * which reading `removed` would send to each play's row. As long as the removals, not the history.
 */
export const removedPlayIds = sql`SELECT gone.id FROM play_removals AS r
  JOIN play_events AS gone ON gone.sync_id = r.play_id WHERE NOT r.deleted`;

/** Whether the play with the id [playId] is removed, for the insert of a play that may come after its removal. */
export const isRemovedPlay = (playId: string) =>
  sql<boolean>`EXISTS (SELECT 1 FROM play_removals WHERE play_id = ${playId} AND NOT deleted)`;

/** Plays per statement: a removal's row binds a few values. */
const PLAYS_PER_STATEMENT = 200;

/** Counts again, in the write, the days [plays] plays left owed (each its own at most). */
const settle = (tx: LibraryDatabase, plays: number): void => {
  if (plays > 0) settlePlayWrite(tx, plays);
};

/**
 * Removes the plays [ids] at [now] and returns those it removed, for `restorePlays` to bring
 * back. Only a play Listening History lists can be removed: counted, and not imported. So one
 * going on can be once it counts, and its later progress changes the play, not its removal.
 */
export const removePlays = (db: LibraryDatabase, ids: readonly number[], now: number): number[] =>
  db.transaction((tx) => {
    const { playEvents, playRemovals } = schema;
    const removed: number[] = [];
    for (const some of chunks([...new Set(ids)], PLAYS_PER_STATEMENT)) {
      const removable = and(
        inArray(playEvents.id, some),
        eq(playEvents.counted, true),
        isNull(playEvents.importedFrom),
        eq(playEvents.removed, false),
      );
      // A play from before Wave kept ids gets one, which its removal is kept under.
      tx.update(playEvents)
        .set({ syncId: sql`lower(hex(randomblob(16)))` })
        .where(and(removable, isNull(playEvents.syncId)))
        .run();
      const plays = tx
        .select({ id: playEvents.id, playId: sql<string>`${playEvents.syncId}` })
        .from(playEvents)
        .where(removable)
        .all();
      if (plays.length === 0) continue;
      tx.insert(playRemovals)
        .values(plays.map(({ playId }) => ({ playId, changedAt: now })))
        .onConflictDoUpdate({
          target: playRemovals.playId,
          set: { deleted: false, ...stamped(playRemovals, now) },
        })
        .run();
      for (const { id } of plays) removed.push(id);
    }
    settle(tx, removed.length);
    return removed;
  });

/** Those of the plays [ids] that are removed now, here or by the Wave account. */
export const removedPlaysAmong = (db: LibraryDatabase, ids: readonly number[]): number[] =>
  chunks(ids).flatMap((some) =>
    db
      .select({ id: schema.playEvents.id })
      .from(schema.playEvents)
      .where(and(inArray(schema.playEvents.id, some), eq(schema.playEvents.removed, true)))
      .all()
      .map(({ id }) => id),
  );

/** Brings the removed plays [ids] back at [now] (Undo): each removal stays as a tombstone. */
export const restorePlays = (db: LibraryDatabase, ids: readonly number[], now: number): void =>
  db.transaction((tx) => {
    const { playEvents, playRemovals } = schema;
    const plays = [...new Set(ids)];
    for (const some of chunks(plays))
      tx.update(playRemovals)
        .set({ deleted: true, ...stamped(playRemovals, now) })
        .where(
          and(
            eq(playRemovals.deleted, false),
            inArray(
              playRemovals.playId,
              tx
                .select({ playId: sql<string>`${playEvents.syncId}` })
                .from(playEvents)
                .where(inArray(playEvents.id, some)),
            ),
          ),
        )
        .run();
    settle(tx, plays.length);
  });
