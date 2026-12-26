/**
 * What Fix Songs last looked up of each Library file (`schema.fixAttempts`): kept by runs started
 * by hand and by Wave's own batches, which take the songs due again (Core's `autoFixesDue`). Kept
 * free of Expo so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { PLAIN_FIX_SEARCH_RULES, type FixAttempt, type FixProblem } from "@wave/core";
import { eq, inArray, sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { selectCountedPlays } from "./playTotals.ts";
import { genreChangesOf } from "./genreChanges.ts";
import * as schema from "./schema.ts";
import { selectLibraryHealthSongs } from "./tracks.ts";

const { fixAttempts, tracks } = schema;

/**
 * Every Library file (or only those with [ids]) as Library Health counts it, with its song's
 * counted plays, what was looked up of it and whether Wave replaced its genre (Core's
 * `AutoFixSong`), by title.
 */
export const selectAutoFixSongs = (db: LibraryDatabase, ids?: readonly number[]) => {
  const songs = selectLibraryHealthSongs(db, ids);
  const plays = selectCountedPlays(
    db,
    songs.map((song) => song.id),
  );
  const rows =
    ids === undefined
      ? db.select().from(fixAttempts).all()
      : chunks(ids).flatMap((some) =>
          db.select().from(fixAttempts).where(inArray(fixAttempts.trackId, some)).all(),
        );
  const attempts = new Map<number, FixAttempt[]>();
  for (const { trackId, problem, lookedUpAt, rules, failedAt } of rows) {
    const attempt = { problem, at: lookedUpAt, rules, ...(failedAt === null ? {} : { failedAt }) };
    const kept = attempts.get(trackId);
    if (kept === undefined) attempts.set(trackId, [attempt]);
    else kept.push(attempt);
  }
  const changes = genreChangesOf(db, ids);
  return songs.map((song) => ({
    ...song,
    plays: plays.get(song.id) ?? 0,
    attempts: attempts.get(song.id) ?? [],
    genreChange: changes.get(song.id) ?? null,
  }));
};

/** What one fix looked up of the file at [path], and what of it a batch filled on its own. */
export interface LookedUp {
  readonly path: string;
  readonly attempts: readonly FixAttempt[];
  readonly autoFilled?: readonly FixProblem[];
}

/**
 * Keeps [lookedUp]. An attempt by older rules never replaces one by newer rules, nor settles what
 * failed since, and a problem
 * Wave filled on its own keeps when. A file gone from the Library keeps nothing.
 */
export const keepFixAttempts = (
  db: LibraryDatabase,
  { path, attempts, autoFilled = [] }: LookedUp,
): void => {
  if (attempts.length === 0) return;
  const track = db.select({ id: tracks.id }).from(tracks).where(eq(tracks.path, path)).get();
  if (track === undefined) return;
  const newer = sql`excluded.rules >= ${fixAttempts.rules}`;
  db.insert(fixAttempts)
    .values(
      attempts.map(({ problem, at, rules }) => ({
        trackId: track.id,
        problem,
        lookedUpAt: at,
        rules,
        autoFilledAt: autoFilled.includes(problem) ? at : null,
      })),
    )
    .onConflictDoUpdate({
      target: [fixAttempts.trackId, fixAttempts.problem],
      set: {
        lookedUpAt: sql`CASE WHEN ${newer} THEN excluded.looked_up_at ELSE ${fixAttempts.lookedUpAt} END`,
        rules: sql`max(excluded.rules, ${fixAttempts.rules})`,
        autoFilledAt: sql`coalesce(excluded.auto_filled_at, ${fixAttempts.autoFilledAt})`,
        failedAt: sql`CASE WHEN ${newer} THEN NULL ELSE ${fixAttempts.failedAt} END`,
      },
    })
    .run();
};

/**
 * What a fix failed at of the file at [path], [at] when: the write failed, or, in a batch of Wave's
 * own, a service didn't answer.
 */
export interface FailedFix {
  readonly path: string;
  readonly problems: readonly FixProblem[];
  readonly at: number;
}

/**
 * Keeps [failed], so it rests a while (Core's `FIX_FAILED_AGAIN_MS`). It isn't a lookup: what was
 * looked up before stays as it was, and a problem never looked up is kept as by the oldest rules.
 */
export const keepFailedFix = (db: LibraryDatabase, { path, problems, at }: FailedFix): void => {
  const track = db.select({ id: tracks.id }).from(tracks).where(eq(tracks.path, path)).get();
  if (track === undefined || problems.length === 0) return;
  db.insert(fixAttempts)
    .values(
      problems.map((problem) => ({
        trackId: track.id,
        problem,
        lookedUpAt: at,
        rules: PLAIN_FIX_SEARCH_RULES,
        failedAt: at,
      })),
    )
    .onConflictDoUpdate({
      target: [fixAttempts.trackId, fixAttempts.problem],
      set: { failedAt: at },
    })
    .run();
};

/** How many songs Wave filled something in or gave another genre on its own after [since], each once. */
export const countAutoFixed = (db: LibraryDatabase, since: number): number =>
  db.get<{ songs: number }>(sql`SELECT count(*) AS songs FROM (
    SELECT track_id FROM fix_attempts WHERE auto_filled_at > ${since}
    UNION SELECT track_id FROM genre_changes WHERE state = 'replaced' AND changed_at > ${since})`)
    ?.songs ?? 0;
