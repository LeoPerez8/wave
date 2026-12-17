// node scripts/perf/verifyLoad.ts quiet|playback-with-scan|playback-with-download <file.jsonl> ...
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readResults, type MeasuredStep } from "./results.ts";

type Condition = "quiet" | "playback-with-scan" | "playback-with-download";
type Step = Pick<MeasuredStep, "flushComplete" | "inputLoads" | "interactionMarks">;

/** Do not infer playback from --playing, or active transfers from a queue of waiting jobs. */
export function verifyStepLoad(
  step: Step,
  condition: Condition,
): "matched" | "missing" | "different" {
  if (!step.flushComplete) return "missing";
  let observations;
  try {
    observations = [
      ...(step.inputLoads ?? []).map((line) => JSON.parse(line)),
      ...(step.interactionMarks ?? []).map((line) => JSON.parse(line)?.load),
    ];
  } catch {
    return "missing";
  }
  if (
    !observations.length ||
    observations.some(
      (o) =>
        typeof o?.playing !== "boolean" ||
        typeof o.scan !== "boolean" ||
        !Number.isSafeInteger(o.downloads) ||
        o.downloads < 0,
    )
  )
    return "missing";
  return observations.every(
    (o) =>
      o.playing === (condition !== "quiet") &&
      o.scan === (condition === "playback-with-scan") &&
      o.downloads > 0 === (condition === "playback-with-download"),
  )
    ? "matched"
    : "different";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , condition, ...files] = process.argv;
  if (
    (condition !== "quiet" &&
      condition !== "playback-with-scan" &&
      condition !== "playback-with-download") ||
    !files.length
  )
    throw new Error("Supply a condition and one or more result files");
  for (const file of files) {
    const { run, steps, errors, end } = readResults(readFileSync(file, "utf8"));
    const counts = new Map<string, { matched: number; different: number; missing: number }>();
    for (const step of steps) {
      const key = step.scenario + "/" + step.measure;
      const row = counts.get(key) ?? { matched: 0, different: 0, missing: 0 };
      row[verifyStepLoad(step, condition)]++;
      counts.set(key, row);
    }
    const full = run?.app?.["phoneEffects.effects"] === "full";
    const valid =
      !!run &&
      !run.dryRun &&
      run.perfBuild &&
      run.run === end?.run &&
      !errors.length &&
      full &&
      !!steps.length &&
      [...counts.values()].every((row) => row.different + row.missing === 0);
    console.log(
      JSON.stringify({
        file,
        condition,
        full,
        valid,
        errors: errors.length,
        rows: Object.fromEntries(counts),
      }),
    );
    if (!valid) process.exitCode = 1;
  }
}
