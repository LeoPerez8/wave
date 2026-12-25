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
  readonly old: {
    readonly at: string;
    readonly breaches: Breaches;
    /** What it would do, in the loop's words. `improve` is its comment on a P99 over 6 ms. */
    readonly action: Round["action"];
  };
  readonly new: Pick<Round, "at" | "action" | "item" | "reason"> & { readonly breaches: Breaches };
  /** Whether both found the same breaches and would do the same; null when it can't be known. */
  readonly same: boolean | null;
  readonly notCompared: string | null;
  /** The loop acts on a blind spot or on repeated slow requests, which the old watch never did. */
  readonly onlyNew: boolean;
};

/** When a Worker's newest deploy came, in ms, or null when that couldn't be read. */
type DeployedAt = (worker: string) => number | null;

/** The success P99, if the Worker had enough requests to judge one. */
const oldP99 = ({ workers_24h: byWorker }: OldLine, name: string): number | null => {
  const success = byWorker[name]?.cpu_ms_by_status?.["success"];
  return success !== undefined && success.requests >= 100 ? success.p99 : null;
};

const isClean = ({ at }: OldLine, name: string, deployedAt: DeployedAt): boolean => {
  const newest = deployedAt(name);
  return newest !== null && Date.parse(at) - newest >= 86_400_000;
};

const oldBreaches = (line: OldLine, deployedAt: DeployedAt): Breaches => {
  const { r2, workers_24h: byWorker } = line;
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
    const p99 = oldP99(line, name);
    if (p99 !== null) judge(`${name} P99`, p99, 10, 8, isClean(line, name, deployedAt));
  }
  return found;
};

const newBreaches = (
  { hardLimits, alarms }: Definition,
  { alarmsReached, limitsReached }: Round,
): Breaches => {
  const found = (
    watched: readonly { readonly metric: string }[],
    reached: readonly string[],
    as: "limit" | "alarm",
  ) =>
    watched
      .filter(({ metric }) => reached.some((line) => line.startsWith(`${metric} is `)))
      .map(({ metric }) => [metric.replace(/ \(.*\)$/, ""), as] as const);
  return Object.fromEntries([
    ...found(alarms, alarmsReached, "alarm"),
    ...found(hardLimits, limitsReached, "limit"),
  ]);
};

/** The Workers whose clean P99 is over 6 ms on [lines]' last day, or for wave-updates its last two. */
const oldSlow = (lines: readonly { readonly line: OldLine; readonly deployedAt: DeployedAt }[]) =>
  WORKERS.filter((name) => {
    const judged = lines.flatMap(({ line, deployedAt }) => {
      const p99 = isClean(line, name, deployedAt) ? oldP99(line, name) : null;
      return p99 === null ? [] : [{ line, p99 }];
    });
    const needed = name === "wave-updates" ? 2 : 1;
    const recent = judged.slice(-needed);
    return (
      recent.length === needed &&
      recent.at(-1)?.line === lines.at(-1)?.line &&
      recent.every(({ p99 }) => p99 > 6)
    );
  });

const whyNotCompared = (line: OldLine, round: Round, deployedAt: DeployedAt): string | null => {
  if (!round.measured) return `The loop's measurement failed or was mixed. ${round.reason}`;
  const from = Date.parse(line.at);
  if (Date.parse(round.at) < from)
    return "The loop ran before the old watch, so a deploy between them wouldn't show";
  for (const worker of WORKERS) {
    const newest = deployedAt(worker);
    if (newest === null) return `The deploys of ${worker} couldn't be read`;
    if (newest > from) return `${worker} was deployed between the two runs`;
  }
  return null;
};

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
  const rounds = byDay<HistoryLine>(
    newHistory,
    parseHistoryLine,
    (line) => !("resumed" in line),
  ) as ReadonlyMap<string, Round>;
  const newest = [...rounds.values()].at(-1);
  // A day before the loop's first round is judged by the newest deploy known, the safe side.
  const deploysOn =
    (day: string): DeployedAt =>
    (worker) => {
      const seconds = (rounds.get(day) ?? newest)?.metrics[deployMetric(worker)];
      return seconds === undefined ? null : seconds * 1000;
    };
  const lines = [...byDay(oldHistory, (value) => value as OldLine)].map(([day, line]) => ({
    day,
    line,
    deployedAt: deploysOn(day),
  }));
  return lines.flatMap(({ day, line, deployedAt }, index) => {
    const round = rounds.get(day);
    if (round === undefined) return [];
    const { at, action, item, reason } = round;
    const before = oldBreaches(line, deployedAt);
    const after = newBreaches(definition, round);
    const found = Object.values(before);
    const slow = oldSlow(lines.slice(0, index + 1));
    const would = found.includes("limit")
      ? "fix-now"
      : found.includes("alarm")
        ? "alarm"
        : slow.length > 0
          ? "improve"
          : "nothing";
    const onlyNew =
      action === "cover" || (action === "improve" && item?.endsWith(" slowest request") === true);
    const sameAction =
      would === "nothing"
        ? action === "nothing" || onlyNew
        : action === would && (would !== "improve" || slow.some((name) => item === `${name} P99`));
    const notCompared = whyNotCompared(line, round, deployedAt);
    return [
      {
        day,
        old: { at: line.at, breaches: before, action: would },
        new: { at, breaches: after, action, item, reason },
        same: notCompared === null ? sorted(before) === sorted(after) && sameAction : null,
        notCompared,
        onlyNew,
      },
    ];
  });
};
