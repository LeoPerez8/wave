// What a loop's round does: the decision table of #2778, in its order. The rules around it are in
// docs/agents/loops.md, and round.ts is the command.
import {
  parseReport,
  type Attempt,
  type Definition,
  type HistoryLine,
  type Report,
  type ReportItem,
  type Round,
} from "./format.ts";

const DAY = 86_400_000;
const ACCEPTED_TO_MERGE = 10;
/** A problem inside the noise is real once this many rounds in a row show it. */
const ROUNDS_TO_REPEAT = 3;

/** What always needs the owner, whichever loop changes it. Broad: a false match costs one review. */
const PROTECTED: readonly (readonly [string, RegExp])[] = [
  [
    "sign-in",
    /account|session|sign(?:ed)?[-_]?(?:in|out)|auth(?!or)|cookie|credential|secret|keystore/i,
  ],
  ["data migrations", /migrat|schema/i],
  [
    "native dependencies",
    /(?:^|\/)(?:package\.json|pnpm-(?:lock|workspace)\.yaml|app\.config\.ts)$|^patches\/|^apps\/mobile\/plugins\/|gradle/i,
  ],
  ["signing", /signing|signature|sign-|authenticode/i],
  ["CI", /^\.github\/|^scripts\/ci\/|^\.[^/]+$/],
  [
    "the loops' own files",
    /^scripts\/loops\/|^docs\/agents\/|^\.agents\/|(?:^|\/)(?:AGENTS|CLAUDE)\.md$/,
  ],
];

const byTime = (a: { readonly at: string }, b: { readonly at: string }): number =>
  Date.parse(a.at) - Date.parse(b.at);

const percent = (share: number): string => `${Math.round(share * 1000) / 10}%`;

/** The PRs whose latest event is `open`. */
const openPrs = (attempts: readonly Attempt[]): number[] => {
  const latest = new Map<number, Attempt["result"]>();
  for (const { pr, result } of attempts.toSorted(byTime)) if (pr !== null) latest.set(pr, result);
  return [...latest].flatMap(([pr, result]) => (result === "open" ? [pr] : []));
};

/** Trust: ten accepted in a row earn it, a revert takes it away. */
const autonomyOf = ({ autonomy }: Definition, attempts: readonly Attempt[]): Round["autonomy"] => {
  let acceptedInARow = 0;
  let earned = false;
  for (const { result } of attempts.toSorted(byTime)) {
    if (result === "accepted") acceptedInARow += 1;
    else if (result !== "open" && result !== "discarded") acceptedInARow = 0;
    if (acceptedInARow >= ACCEPTED_TO_MERGE) earned = true;
    if (result === "reverted") earned = false;
  }
  return autonomy.level === "earned"
    ? { merge: earned ? "loop" : "owner", acceptedInARow, mergeOnly: autonomy.mergeOnly }
    : { merge: "owner", acceptedInARow, mergeOnly: null };
};

/** Who merges a loop's PR that changes [paths]. */
export const whoMerges = ({
  definition,
  attempts,
  paths,
  stopped,
}: {
  readonly definition: Definition;
  readonly attempts: readonly Attempt[];
  readonly paths: readonly string[];
  readonly stopped: boolean;
}): { readonly merge: "owner" | "loop"; readonly reason: string } => {
  const owner = (reason: string) => ({ merge: "owner", reason }) as const;
  if (stopped) return owner("The stop switch is on");
  if (paths.length === 0) return owner("No changed path was given");
  for (const path of paths) {
    const area = PROTECTED.find(([, pattern]) => pattern.test(path));
    if (area !== undefined) return owner(`${path} is protected: ${area[0]}`);
    const allowed = definition.paths.some((entry) =>
      entry.endsWith("/") ? path.startsWith(entry) : path === entry,
    );
    if (!allowed) return owner(`${path} is outside the loop's paths`);
  }
  const { merge, acceptedInARow, mergeOnly } = autonomyOf(definition, attempts);
  if (merge === "loop") return { merge, reason: `Only for: ${mergeOnly}` };
  return owner(
    mergeOnly === null
      ? "This loop never merges on its own"
      : `${acceptedInARow} of ${ACCEPTED_TO_MERGE} PRs accepted in a row`,
  );
};

const readReport = (report: unknown): Report => {
  try {
    return parseReport(report);
  } catch (error) {
    const failed = `The report is invalid: ${(error as Error).message}`;
    return { failed, versions: [], items: [], metrics: {} };
  }
};

/** Why [item]'s measurement doesn't count, or null when it does. */
const whyUncovered = (
  { coverage }: Definition,
  item: ReportItem | undefined,
  now: string,
): string | null => {
  if (item === undefined || item.value === null) return "not measured";
  if (item.unreliable !== null) return `unreliable: ${item.unreliable}`;
  if (Date.parse(now) - Date.parse(item.measuredAt) > coverage.maxAgeDays * DAY)
    return `older than ${coverage.maxAgeDays} days`;
  if (item.samples < coverage.minSamples)
    return `${item.samples} samples, needs ${coverage.minSamples}`;
  const missing = coverage.conditions.filter((condition) => !item.conditions.includes(condition));
  return missing.length > 0 ? `not measured on ${missing.join(", ")}` : null;
};

/** What the report says of the whole inventory, and of what it saw outside it. */
const assess = (definition: Definition, report: Report, now: string) => {
  const { inventory, score } = definition;
  const measured = new Map(report.items.map((item) => [item.name, item]));
  const known = new Set(inventory.map(({ name }) => name));
  const heaviest = Math.max(...inventory.map(({ weight }) => weight));
  const items = [
    ...inventory.map((entry) => {
      const item = measured.get(entry.name);
      return { ...entry, value: item?.value ?? 0, why: whyUncovered(definition, item, now) };
    }),
    ...report.items
      .filter(({ name }) => !known.has(name))
      .map(({ name, weight }) => ({
        name,
        weight: weight ?? heaviest,
        justified: null,
        value: 0,
        why: "seen in use but missing from the inventory",
      })),
  ];
  const total = items.reduce((sum, { weight }) => sum + weight, 0);
  const covered = items.filter(({ why }) => why === null);
  const coveredWeight = covered.reduce((sum, { weight }) => sum + weight, 0);
  const gaps = items
    .flatMap(({ name, weight, justified, why }) =>
      why === null ? [] : [{ name, share: weight / total, why, justified }],
    )
    .sort((a, b) => b.share - a.share);
  const problems = covered
    .map(({ name, value, weight }) => {
      const gap = score.better === "lower" ? value - score.target : score.target - value;
      // How far off the target, from 0 to 1, so it can be weighed against a blind spot.
      const relative = Math.min(1, gap / Math.max(Math.abs(value), Math.abs(score.target), 1e-9));
      return { name, value, gap, weightedGap: (relative * weight) / total };
    })
    .filter(({ gap }) => gap > 0)
    .sort((a, b) => b.weightedGap - a.weightedGap);
  return {
    score:
      coveredWeight === 0
        ? null
        : covered.reduce((sum, { value, weight }) => sum + value * weight, 0) / coveredWeight,
    coverage: coveredWeight / total,
    gaps,
    problems,
  };
};

/** Each earlier night's last round, oldest first: a loop has one round a night. */
const earlierNights = (history: readonly HistoryLine[], now: string): Round[] => {
  const nights = new Map<string, Round>();
  for (const line of history.toSorted(byTime))
    if (!("resumed" in line)) nights.set(line.at.slice(0, 10), line);
  nights.delete(now.slice(0, 10));
  return [...nights.values()];
};

/** Quiet nights and failed attempts since the last gain, or since the owner resumed the loop. */
const roundsWithoutGain = (
  nights: readonly Round[],
  history: readonly HistoryLine[],
  attempts: readonly Attempt[],
): number => {
  const gains = [
    ...attempts.filter(({ result }) => result === "accepted" || result === "corrected"),
    ...history.filter((line) => "resumed" in line),
  ].map(({ at }) => Date.parse(at));
  const since = Math.max(-Infinity, ...gains);
  const wasted = [
    ...nights.filter(({ quiet }) => quiet),
    ...attempts.filter(({ result }) => ["rejected", "discarded", "reverted"].includes(result)),
  ];
  return wasted.filter(({ at }) => Date.parse(at) > since).length;
};

/** What this round does, and why. An invalid [report] is a failed measurement. */
export const decideRound = ({
  definition,
  report: given,
  history,
  attempts,
  stopped,
  now,
}: {
  readonly definition: Definition;
  readonly report: unknown;
  readonly history: readonly HistoryLine[];
  readonly attempts: readonly Attempt[];
  /** Whether the switch that stops every loop is on. */
  readonly stopped: boolean;
  readonly now: string;
}): Round => {
  const report = readReport(given);
  const { score, coverage, gaps, problems } = assess(definition, report, now);
  const nights = earlierNights(history, now);
  const comparable = nights.filter(({ measured }) => measured);
  const withoutGain = roundsWithoutGain(nights, history, attempts);
  const open = openPrs(attempts);
  const { metrics } = report;
  const limitsReached = definition.hardLimits.flatMap(({ metric, above }) => {
    const value = metrics[metric];
    return value !== undefined && value > above ? [`${metric} is ${value}, above ${above}`] : [];
  });
  const unread = definition.hardLimits.find(({ metric }) => metrics[metric] === undefined);
  const unusable =
    report.failed ??
    (report.versions.length > 1
      ? `The window mixes versions ${report.versions.join(", ")}`
      : unread && `The report has no "${unread.metric}", which has a hard limit`) ??
    null;

  type Choice = Pick<Round, "action" | "reason"> & { item?: string; quiet?: boolean };
  const choose = (): Choice => {
    if (stopped) return { action: "nothing", reason: "The stop switch is on" };
    const pauseAfter = definition.limits.roundsWithoutGain;
    if (pauseAfter !== null && withoutGain >= pauseAfter)
      return {
        action: "nothing",
        reason: `The loop is paused after ${withoutGain} rounds without a gain, until the owner resumes it`,
      };
    if (limitsReached.length > 0)
      return { action: "fix-now", reason: `Hard limit reached: ${limitsReached.join("; ")}` };
    if (open.length > 0)
      return {
        action: "nothing",
        reason: `A loop PR is open: ${open.map((pr) => `#${pr}`).join(", ")}`,
      };
    if (unusable !== null)
      return { action: "nothing", reason: `No usable measurement. ${unusable}` };

    const coverable = gaps.filter(({ justified }) => justified === null);
    const last = comparable.at(-1);
    if (last !== undefined && coverage < last.coverage - 1e-9) {
      const before = new Set(last.uncovered.map(({ name }) => name));
      const gap = coverable.find(({ name }) => !before.has(name)) ?? coverable[0];
      if (gap !== undefined)
        return {
          action: "cover",
          item: gap.name,
          reason: `Coverage fell from ${percent(last.coverage)} to ${percent(coverage)}; ${gap.name}: ${gap.why}`,
        };
    }
    const blind = coverable.reduce((sum, { share }) => sum + share, 0);
    const worst = problems[0]?.weightedGap ?? 0;
    const largest = coverable[0];
    if (largest !== undefined && blind > worst)
      return {
        action: "cover",
        item: largest.name,
        reason: `${percent(blind)} is uncovered, more than the worst problem's weighted gap of ${percent(worst)}; ${largest.name}: ${largest.why}`,
      };
    const recent = comparable.slice(1 - ROUNDS_TO_REPEAT);
    const repeated = (name: string) =>
      recent.length === ROUNDS_TO_REPEAT - 1 &&
      recent.every((round) => round.problems.some((problem) => problem.name === name));
    const { target, noise } = definition.score;
    const problem = problems.find(({ name, gap }) => gap > noise || repeated(name));
    if (problem !== undefined)
      return {
        action: "improve",
        item: problem.name,
        reason: `${problem.name} is at ${problem.value}, target ${target}, ${
          problem.gap > noise ? "outside the noise" : `for ${ROUNDS_TO_REPEAT} rounds in a row`
        }`,
      };
    return { action: "nothing", reason: "Nothing to cover or improve", quiet: true };
  };

  const { action, reason, item = null, quiet = false } = choose();
  return {
    at: now,
    action,
    reason,
    item,
    score,
    coverage,
    uncovered: gaps.map(({ name, share, why, justified }) => ({
      name,
      share,
      why: justified === null ? why : `${why}; justified: ${justified}`,
    })),
    problems: problems.map(({ name, value, weightedGap }) => ({ name, value, weightedGap })),
    limitsReached,
    emergency: action === "fix-now" ? definition.emergency : null,
    guards: Object.fromEntries(
      definition.guardMetrics.map(({ metric }) => [metric, metrics[metric] ?? null]),
    ),
    openPrs: open,
    tried: attempts.filter((attempt) => attempt.item === item),
    autonomy: autonomyOf(definition, attempts),
    withoutGain: withoutGain + (quiet ? 1 : 0),
    hours: definition.limits.hours,
    measured: unusable === null,
    quiet,
  };
};
