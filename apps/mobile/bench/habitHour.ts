/**
 * An hour of Habits' map opening into its songs (#3324): the read a tap waits for, against a year
 * and more of plays. Prints, per size, the plays in the hour, the statements run and the median
 * time of the whole read and of its plays alone, beside the plays of the whole map (what a read
 * without the hour's own lookups would go over), then the plays' plan.
 *
 * Desktop numbers: Node with sql.js (SQLite compiled to WebAssembly), not the phone's SQLite. Run
 * from the repo root:
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON apps/mobile/bench/habitHour.ts [--quick]
 */
import { shownSongs } from "@wave/client/db/songs";
import { habitHourPlays, statsHabitsInput, statsHourSongs } from "@wave/client/db/statsHabits";
import { statsDatabaseReads } from "@wave/client/db/statsQueries";
import { addHistory, openTestDatabase, traceQueries } from "@wave/client/testing";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { printMeta, timeRuns } from "./measure.ts";

const quick = process.argv.includes("--quick");
const RUNS = quick ? 5 : 41;
/** Plays over the last 400 days: a listener's year, and four times it. */
const LEVELS = quick ? [12_000] : [12_000, 50_000];
const NOW = new Date(2026, 11, 25, 20).getTime();
const HOUR = 3_600_000;
/** Friday from 6 PM to 8 PM. */
const CELL = 9 * 7 + 4;

printMeta({ runs: RUNS });
for (const plays of LEVELS) {
  const db = await openTestDatabase();
  addHistory(db, { artist: "Heard Artist", tracks: 3_000, plays });
  // Spread over 400 days, half of them in the evening from 6 PM on, as a strong hour has them.
  const first = new Date(2025, 10, 20).getTime();
  db.run(sql`UPDATE play_events SET started_at = ${first}
    + (id * 7919 % 400) * ${24 * HOUR}
    + CASE WHEN id % 2 THEN (id * 31 % 24) * ${HOUR} ELSE 18 * ${HOUR} + (id * 31 % 4) * ${HOUR / 2} END
    + (id * 104729 % 1800) * 1000`);
  const store = {
    ...statsDatabaseReads(db),
    habitHourPlays: (cell: number, now: number) => Effect.sync(() => habitHourPlays(db, cell, now)),
    shownSongs: (ids: readonly number[]) => Effect.sync(() => shownSongs(db, ids)),
  };
  const read = () => Effect.runSync(statsHourSongs(store, CELL, () => NOW));
  const only = () => habitHourPlays(db, CELL, NOW);
  const traced = traceQueries(db, read);
  console.log(
    JSON.stringify({
      kind: "habit-hour",
      plays,
      playsInTheHour: only().length,
      songs: traced.result.length,
      statements: traced.queries.length,
      whole: timeRuns(read, RUNS),
      playsAlone: timeRuns(only, RUNS),
      wholeMap: timeRuns(() => statsHabitsInput(db, NOW), Math.min(RUNS, 9)),
    }),
  );
  if (plays === LEVELS[0])
    console.log(JSON.stringify({ kind: "plan", plan: traced.queries[0]!.plan }));
}
