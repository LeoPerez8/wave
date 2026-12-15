// node scripts/perf/viewportCosts.ts <run.jsonl> ...
// Each file stays separate. Don't pool a bytes audit with timings from a latency run.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readResults, type MeasuredStep } from "./results.ts";

const distribution = (numbers: number[]) => {
  const n = numbers.length;
  numbers.sort((a, b) => a - b);
  const rank = (q: number) => numbers[Math.ceil(n * q) - 1]!;
  return {
    n,
    min: numbers[0]!,
    p50: rank(0.5),
    p90: rank(0.9),
    p99: rank(0.99),
    max: numbers[n - 1]!,
  };
};

type Window = Pick<MeasuredStep, "viewportMarks">;

/**
 * Home may coalesce revisions before applying them. Report every observed publication, apply
 * and same-window pair. Acknowledgement includes scheduler queues and the trip back to JS.
 * Never subtract overlapping work or call that interval a pure serialization cost.
 */
export function viewportCosts(steps: readonly Window[]) {
  return (["home", "playlists"] as const).flatMap((surface) => {
    const values = new Map<string, number[]>();
    const add = (key: string, value: unknown) => {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return;
      const samples = values.get(key) ?? [];
      samples.push(value);
      values.set(key, samples);
    };
    let published = 0,
      applied = 0,
      paired = 0;
    for (const step of steps) {
      const outstanding = new Map<string, number>();
      for (const mark of step.viewportMarks ?? []) {
        if (!mark.name.startsWith(surface + ".")) continue;
        const record = JSON.parse(mark.detail);
        const source = surface === "home" ? record.shelf : record.source;
        if (typeof source !== "string" || !Number.isSafeInteger(record.revision))
          throw new Error("Missing viewport source or revision");
        const key = JSON.stringify([source, record.revision]);
        if (mark.name === surface + ".publish") {
          published++;
          outstanding.set(key, mark.at);
          const fields =
            surface === "home"
              ? ["bytes", "serializeMs", "cards"]
              : ["deltaMs", "dispatchMs", "jsonBytes", "rows", "shown"];
          for (const field of fields) add(field, record[field]);
        } else if (mark.name === surface + ".apply") {
          applied++;
          for (const field of ["decodeMs", "diffMs", "applyMs"]) add(field, record[field]);
          const at = outstanding.get(key);
          if (at === undefined || mark.at < at) continue;
          add("ackMs", mark.at - at);
          outstanding.delete(key);
          paired++;
        }
      }
    }
    if (published + applied === 0) return [];
    const costs = Object.fromEntries(
      Array.from(values, ([key, samples]) => [key, distribution(samples)]),
    );
    return [{ surface, published, applied, paired, costs }];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.length < 3) throw new Error("Expected one or more perf results files");
  for (const file of process.argv.slice(2)) {
    const { run, steps, errors, end } = readResults(readFileSync(file, "utf8"));
    if (!run?.perfBuild || run.dryRun || !end || errors.length)
      throw new Error("Expected a completed perf run: " + file);
    console.log(
      JSON.stringify({
        file,
        run: run.run,
        payloadAudit: run.app?.payloadBytes === true,
        viewports: viewportCosts(steps),
      }),
    );
  }
}
