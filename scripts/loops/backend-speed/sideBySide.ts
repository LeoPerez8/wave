// What each version of the watch concluded on the same day. The old one's conclusion is prose in
// its thread, so it is worked out here from its history line with the rules of its prompt, apart
// from report.ts on purpose: one shared function would only agree with itself. It goes away with
// the old watch (#2783).
import {
  parseHistoryLine,
  readEach,
  type Definition,
  type HistoryLine,
  type Round,
} from "../format.ts";
import { deployMetric } from "./report.ts";
import { WORKERS } from "./workers.ts";

/** What was at its hard limit or over its alarm, by the inventory's names. */
type Breaches = Readonly<Record<string, "limit" | "alarm">>;

/** The part of the old watch's history line that its rules read. */
type OldLine = {
  readonly at: string;
  readonly r2: {
    readonly storage_gb_month_projected: number;
    readonly class_a_projected: number;
    readonly class_b_projected: number;
  };
  readonly workers_24h: Readonly<
    Record<
      string,
      {
        readonly requests_24h: number;
        readonly statuses: Readonly<Record<string, number>>;
        /** Lines from before 2026-12-09 don't have it. */
        readonly cpu_ms_by_status?: Readonly<
          Record<string, { readonly requests: number; readonly p99: number }>
        >;
      }
    >
  >;
};

type Day = {
  readonly day: string;
  readonly old: { readonly at: string; readonly breaches: Breaches };
  readonly new: Pick<Round, "at" | "action" | "item" | "reason"> & { readonly breaches: Breaches };
  /** Whether both found the same breaches. */
  readonly same: boolean;
  /** The loop acted on slowest requests seen for days in a row, which the old watch never did. */
  readonly repeatRule: boolean;
};

const oldBreaches = (
  { at, r2, workers_24h: byWorker }: OldLine,
  deployedAt: (worker: string) => number,
): Breaches => {
  const found: Record<string, "limit" | "alarm"> = {};
  const judge = (name: string, value: number, limit: number, alarm: number, clean = true) => {
    if (value >= limit) found[name] = "limit";
    else if (clean && value > alarm) found[name] = "alarm";
  };
  const workers = Object.values(byWorker);
  const total = (of: (worker: (typeof workers)[number]) => number): number =>
    workers.reduce((all, worker) => all + of(worker), 0);
  judge("R2 storage", r2.storage_gb_month_projected, 10, 8);
  judge("R2 Class A", r2.class_a_projected, 1_000_000, 500_000);
  judge("R2 Class B", r2.class_b_projected, 10_000_000, 5_000_000);
  judge(
    "Worker requests",
    total((worker) => worker.requests_24h),
    100_000,
    50_000,
  );
  judge(
    "Worker CPU limit",
    total(({ statuses }) => statuses["exceededCpu"] ?? 0),
    1,
    1,
  );
  for (const name of WORKERS) {
    const success = byWorker[name]?.cpu_ms_by_status?.["success"];
    const clean = Date.parse(at) - deployedAt(name) >= 86_400_000;
    if (success !== undefined && success.requests >= 100)
      judge(`${name} P99`, success.p99, 10, 8, clean);
  }
  return found;
};

const isSlowest = (name: string | null): boolean => name?.endsWith(" slowest request") ?? false;

const newBreaches = ({ hardLimits }: Definition, { problems, limitsReached }: Round): Breaches => ({
  ...Object.fromEntries(
    problems.filter(({ name }) => !isSlowest(name)).map(({ name }) => [name, "alarm"]),
  ),
  ...Object.fromEntries(
    hardLimits
      .filter(({ metric }) => limitsReached.some((reached) => reached.startsWith(`${metric} is `)))
      .map(({ metric }) => [metric.replace(/ \(.*\)$/, ""), "limit"]),
  ),
});

const sorted = (breaches: Breaches): string => JSON.stringify(Object.entries(breaches).sort());

/** The last line of each UTC day in [jsonl]. */
const byDay = <T extends { readonly at: string }>(
  jsonl: string,
  parse: (value: unknown) => T,
  keep: (line: T) => boolean = () => true,
): ReadonlyMap<string, T> => {
  const records = jsonl.split("\n").flatMap((json) => (json.trim() ? [{ where: "", json }] : []));
  const { read } = readEach(records, parse);
  return new Map(read.filter(keep).map((line) => [line.at.slice(0, 10), line]));
};

/** Both conclusions for each UTC day that both histories have. */
export const sideBySide = (
  definition: Definition,
  oldHistory: string,
  newHistory: string,
): readonly Day[] => {
  // A round without metrics measured nothing, so it concluded nothing about the day.
  const rounds = byDay<HistoryLine>(
    newHistory,
    parseHistoryLine,
    (line) => "metrics" in line && Object.keys(line.metrics).length > 0,
  );
  return [...byDay(oldHistory, (value) => value as OldLine)].flatMap(([day, line]) => {
    const round = rounds.get(day);
    if (round === undefined || "resumed" in round) return [];
    const { at, action, item, reason, metrics } = round;
    const before = oldBreaches(line, (worker) => (metrics[deployMetric(worker)] ?? 0) * 1000);
    const after = newBreaches(definition, round);
    return [
      {
        day,
        old: { at: line.at, breaches: before },
        new: { at, breaches: after, action, item, reason },
        same: sorted(before) === sorted(after),
        repeatRule: action === "improve" && isSlowest(item),
      },
    ];
  });
};
