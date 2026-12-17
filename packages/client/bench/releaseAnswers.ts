import { performance } from "node:perf_hooks";
import { closeTestDatabase, openTestDatabase } from "../src/db/testDatabase.ts";
import {
  saveReleaseAnswer,
  selectReleaseAnswer,
  selectReleaseAnswers,
} from "../src/db/releaseDates.ts";

const db = await openTestDatabase();
try {
  const keys = Array.from({ length: 1_000 }, (_, index) => `bench-${index}`);
  keys.forEach((key, index) =>
    saveReleaseAnswer(db, key, {
      date: `19${String(index % 100).padStart(2, "0")}-06`,
      source: "first-release",
      retryAt: null,
    }),
  );
  const timings = { before: [] as number[], after: [] as number[] };
  for (let run = 0; run < 7; run++) {
    for (const mode of run % 2 ? (["after", "before"] as const) : (["before", "after"] as const)) {
      const start = performance.now();
      const rows =
        mode === "before"
          ? keys.flatMap((key) => {
              const answer = selectReleaseAnswer(db, key);
              return answer === undefined ? [] : [{ key, answer }];
            })
          : selectReleaseAnswers(db, keys);
      rows.sort((a, b) => (a.answer.date ?? "").localeCompare(b.answer.date ?? ""));
      timings[mode].push(performance.now() - start);
    }
  }
  const summarize = (samples: number[]) => {
    const sorted = [...samples].sort((a, b) => a - b);
    return { median: sorted[3]!, min: sorted[0]!, max: sorted.at(-1)! };
  };
  console.log(
    JSON.stringify({ runs: 7, before: summarize(timings.before), after: summarize(timings.after) }),
  );
} finally {
  closeTestDatabase(db);
}
