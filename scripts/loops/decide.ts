// What a loop's round does: the decision table of #2778, in its order. The rules around it are in
// docs/agents/loops.md, and round.ts is the command.
import {
  parseReport,
  readableMetrics,
  type Attempt,
  type Case,
  type Definition,
  type HistoryLine,
  type Readable,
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
    /account|session|sign(?:ed)?[-_]?(?:in|out)|auth(?!or)|cookie|credential|secret|keystore|potoken|updatePass|waveSpotify|SpotifyClient|^apps\/(?:sync|updates)\/src\/(?:google|service|worker)\.ts$/i,
  ],
  [
    "data migrations",
    /migrat|schema|(?:^|\/)database\.ts$|^apps\/sync\/src\/tables\.ts$|\/(?:playlistItemSongs|songListRevision|releaseAnswerStore)\.ts$/i,
  ],
  [
    "native dependencies",
    /(?:^|\/)(?:package\.json|pnpm-(?:lock|workspace)\.yaml|app\.config\.ts|expo-module\.config\.json|AndroidManifest\.xml|Cargo\.(?:toml|lock))$|^patches\/|^apps\/mobile\/plugins\/|^apps\/desktop\/scripts\/build-|gradle|proguard/i,
  ],
  [
    "signing and release",
    /signing|signature|sign-|authenticode|(?:^|\/)(?:certs\/|wrangler\.toml$|setup\.sh$)|^apps\/updates\/(?:scripts\/|src\/.*(?:publi|promote|release|evidence))|^apps\/[^/]+\/scripts\/.*release|^apps\/desktop\/electron\.vite/i,
  ],
  // Every dot file and folder at the root, .github and .claude among them, and the root's scripts.
  ["CI and the repo's tooling", /^\.|^scripts\/(?:ci\/|[^/]+$)/],
  ["the loops' own files", /^scripts\/loops\/|^docs\/agents\/|(?:^|\/)(?:AGENTS|CLAUDE)\.md$/],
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

/** Trust: ten PRs accepted in a row earn it, a revert takes it away. A PR counts once, ever. */
const autonomyOf = (
  { autonomy }: Definition,
  attempts: Readable<Attempt>,
  merged: ReadonlySet<number>,
): Round["autonomy"] => {
  const settled = new Set<number>();
  let acceptedInARow = 0;
  let earned = false;
  for (const { result, pr } of attempts.read.toSorted(byTime)) {
    if (pr === null || result === "open" || result === "discarded") continue;
    if (result !== "accepted") acceptedInARow = 0;
    else if (merged.has(pr) && !settled.has(pr)) acceptedInARow += 1;
    settled.add(pr);
    if (acceptedInARow >= ACCEPTED_TO_MERGE) earned = true;
    if (result === "reverted") earned = false;
  }
  if (autonomy.level === "owner") return { merge: "owner", acceptedInARow, mergeOnly: null };
  const merge = earned && attempts.damaged.length === 0 ? "loop" : "owner";
  return { merge, acceptedInARow, mergeOnly: autonomy.mergeOnly };
};

const unreadAttempts = ({ damaged }: Readable<Attempt>): string =>
  `Not every attempt could be read. ${damaged.join("; ")}`;

/** Who merges a loop's PR that changes [paths]. */
export const whoMerges = ({
  definition,
  attempts,
  merged,
  paths,
  stopped,
}: {
  readonly definition: Definition;
  readonly attempts: Readable<Attempt>;
  /** The merged PRs with the `loop` label, as GitHub has them: no other acceptance counts. */
  readonly merged: ReadonlySet<number>;
  readonly paths: readonly string[];
  readonly stopped: boolean;
}): { readonly merge: "owner" | "loop"; readonly reason: string } => {
  const owner = (reason: string) => ({ merge: "owner", reason }) as const;
  if (stopped) return owner("The stop switch is on");
  if (definition.observing) return owner("The loop only observes");
  if (attempts.damaged.length > 0) return owner(unreadAttempts(attempts));
  if (paths.length === 0) return owner("No changed path was given");
  for (const path of paths) {
    const area = PROTECTED.find(([, pattern]) => pattern.test(path));
    if (area !== undefined) return owner(`${path} is protected: ${area[0]}`);
    const allowed = definition.paths.some((entry) =>
      entry.endsWith("/") ? path.startsWith(entry) : path === entry,
    );
    if (!allowed) return owner(`${path} is outside the loop's paths`);
  }
  const { merge, acceptedInARow, mergeOnly } = autonomyOf(definition, attempts, merged);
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
    return {
      failed,
      versions: [],
      items: [],
      ...readableMetrics(report),
      notes: [],
    };
  }
};

/** Why [item]'s measurement doesn't count, or null when it does. */
const whyUncovered = (
  { coverage }: Definition,
  item: ReportItem | undefined,
  now: string,
  minSamples = coverage.minSamples,
): string | null => {
  if (item === undefined || item.value === null) return "not measured";
  if (item.unreliable !== null) return `unreliable: ${item.unreliable}`;
  const age = Date.parse(now) - Date.parse(item.measuredAt);
  if (age < 0) return "unreliable: dated in the future";
  if (age > coverage.maxAgeDays * DAY) return `older than ${coverage.maxAgeDays} days`;
  if (item.samples < minSamples) return `${item.samples} samples, needs ${minSamples}`;
  const missing = coverage.conditions.filter((condition) => !item.conditions.includes(condition));
  return missing.length > 0 ? `not measured on ${missing.join(", ")}` : null;
};

/** What [reported] says of the whole inventory, and of what it saw outside it. */
const assess = (definition: Definition, reported: readonly ReportItem[], now: string) => {
  const { inventory, score } = definition;
  const measured = new Map(reported.map((item) => [item.name, item]));
  const known = new Set(inventory.map(({ name }) => name));
  const heaviest = Math.max(...inventory.map(({ weight }) => weight));
  const items = [
    ...inventory.flatMap((entry) => {
      const item = measured.get(entry.name);
      const why = whyUncovered(definition, item, now, entry.minSamples ?? undefined);
      const whole = {
        ...entry,
        later: item?.later ?? null,
        cases: item === undefined || item.value === null ? null : item.cases,
        value: item?.value ?? 0,
        why,
      };
      const share = why === null && item !== undefined && item.value !== null ? item.share : 1;
      if (share === 1) return [whole];
      const rest = `the measurement reached ${percent(share)} of it`;
      return [
        { ...whole, weight: entry.weight * share },
        { ...whole, weight: entry.weight * (1 - share), why: rest },
      ];
    }),
    ...reported
      .filter(({ name }) => !known.has(name))
      .map(({ name, weight, later }) => ({
        name,
        weight: weight ?? heaviest,
        justified: null,
        later,
        cases: null,
        rounds: null,
        value: 0,
        why: "seen in use but missing from the inventory",
      })),
  ];
  const total = items.reduce((sum, { weight }) => sum + weight, 0);
  const covered = items.filter(({ why }) => why === null);
  const coveredWeight = covered.reduce((sum, { weight }) => sum + weight, 0);
  const gaps = items
    .flatMap(({ name, weight, justified, later, why }) =>
      why === null ? [] : [{ name, share: weight / total, why, justified, later }],
    )
    .sort((a, b) => b.share - a.share);
  const problems = covered
    .map(({ name, value, weight, rounds, cases }) => {
      const gap = score.better === "lower" ? value - score.target : score.target - value;
      // How far off the target, from 0 to 1, so it can be weighed against a blind spot.
      const relative = Math.min(1, gap / Math.max(Math.abs(value), Math.abs(score.target), 1e-9));
      return { name, value, gap, rounds, cases, weightedGap: (relative * weight) / total };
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

/**
 * The rounds that tried something without a gain since the last one, or since the owner resumed the
 * loop. A round's attempts are those up to the next; one that ended with none recorded counts too,
 * unless the loop was only observing.
 */
export const roundsWithoutGain = (
  history: readonly HistoryLine[],
  attempts: readonly Attempt[],
  merged: ReadonlySet<number>,
  now: string,
): number => {
  const gains = [
    ...attempts.filter(
      ({ result, pr }) =>
        (result === "accepted" || result === "corrected") && pr !== null && merged.has(pr),
    ),
    ...history.filter((line) => "resumed" in line),
  ].map(({ at }) => Date.parse(at));
  const since = Math.max(-Infinity, ...gains);
  const nights = new Map<string, number>();
  for (const line of history.toSorted(byTime)) {
    const night = line.at.slice(0, 10);
    const tried =
      "action" in line &&
      line.observing !== true &&
      (line.action === "cover" || line.action === "improve");
    if (tried && night !== now.slice(0, 10) && !nights.has(night))
      nights.set(night, Date.parse(line.at));
  }
  const rounds = [...nights.values()];
  const roundOf = ({ at }: Attempt): number =>
    rounds.findLast((round) => round <= Date.parse(at)) ?? Date.parse(at);
  const recorded = new Set(attempts.map(roundOf));
  const failed = attempts.filter(
    ({ at, result }) =>
      ["rejected", "discarded", "reverted"].includes(result) && Date.parse(at) > since,
  );
  return new Set([
    ...failed.map(roundOf),
    ...rounds.filter((round) => round > since && !recorded.has(round)),
  ]).size;
};

/** What this round does, and why. An invalid [report] is a failed measurement. */
export const decideRound = ({
  definition,
  report: given,
  history,
  attempts,
  merged,
  stopped,
  now,
}: {
  readonly definition: Definition;
  readonly report: unknown;
  readonly history: Readable<HistoryLine>;
  readonly attempts: Readable<Attempt>;
  /** The merged PRs with the `loop` label, as GitHub has them: no other acceptance counts. */
  readonly merged: ReadonlySet<number>;
  /** Whether the switch that stops every loop is on. */
  readonly stopped: boolean;
  readonly now: string;
}): Round => {
  const report = readReport(given);
  const comparable = earlierNights(history.read, now).filter(({ measured }) => measured);
  const withoutGain = roundsWithoutGain(history.read, attempts.read, merged, now);
  const open = openPrs(attempts.read);
  const { metrics, unjudged } = report;
  const limitsReached = definition.hardLimits.flatMap(({ metric, atLeast }) => {
    const value = metrics[metric];
    return value !== undefined && value >= atLeast
      ? [`${metric} is ${value}, at or over ${atLeast}`]
      : [];
  });
  const alarmsReached = definition.alarms.flatMap(({ metric, above }) => {
    const value = metrics[metric];
    const limited = definition.hardLimits.some(
      (limit) => limit.metric === metric && value !== undefined && value >= limit.atLeast,
    );
    return value !== undefined && value > above && unjudged[metric] === undefined && !limited
      ? [`${metric} is ${value}, over ${above}`]
      : [];
  });
  const watched = [...definition.hardLimits, ...definition.alarms].map(({ metric }) => metric);
  const unread = [...new Set(watched)].filter(
    (metric) => metrics[metric] === undefined && unjudged[metric] === undefined,
  );
  const unusable =
    report.failed ??
    (report.versions.length > 1
      ? `The window mixes versions ${report.versions.join(", ")}`
      : unread.length > 0
        ? "A number with a hard limit or an alarm is missing"
        : null);
  const { score, coverage, gaps, problems } = assess(
    definition,
    unusable === null ? report.items : [],
    now,
  );

  type Choice = Pick<Round, "action" | "reason"> & { item?: string; case?: Case | null };
  const choose = (): Choice => {
    if (stopped) return { action: "nothing", reason: "The stop switch is on" };
    const alarmed = `Alarm reached: ${alarmsReached.join("; ")}`;
    if (limitsReached.length > 0)
      return {
        action: "fix-now",
        reason: [
          `Hard limit reached: ${limitsReached.join("; ")}`,
          ...(alarmsReached.length > 0 ? [alarmed] : []),
        ].join(". "),
      };
    if (alarmsReached.length > 0) return { action: "alarm", reason: alarmed };
    if (attempts.damaged.length > 0) return { action: "nothing", reason: unreadAttempts(attempts) };
    if (withoutGain >= definition.limits.roundsWithoutGain)
      return {
        action: "nothing",
        reason: `The loop is paused after ${withoutGain} rounds without a gain, until the owner resumes it`,
      };
    if (open.length > 0)
      return {
        action: "nothing",
        reason: `A loop PR is open: ${open.map((pr) => `#${pr}`).join(", ")}`,
      };
    if (unusable !== null)
      return { action: "nothing", reason: `No usable measurement. ${unusable}` };

    const coverable = gaps.filter(({ justified, later }) => justified === null && later === null);
    const last = comparable.at(-1);
    if (last !== undefined && coverage < last.coverage - 1e-9) {
      const before = new Set(last.uncovered.map(({ name }) => name));
      const gap = coverable.find(({ name }) => !before.has(name));
      if (gap !== undefined)
        return {
          action: "cover",
          item: gap.name,
          reason: `Coverage fell from ${percent(last.coverage)} to ${percent(coverage)}; ${gap.name}: ${gap.why}`,
        };
    }
    const { target, noise } = definition.score;
    const repeated = (name: string, rounds: number) => {
      const showed = ({ problems: seen }: Round) => seen.some((problem) => problem.name === name);
      // A night that couldn't judge the item says nothing of it, so it doesn't break the row.
      const judged = comparable.filter(
        (round) => showed(round) || !round.uncovered.some((gap) => gap.name === name),
      );
      const recent = judged.slice(Math.max(0, judged.length - rounds + 1));
      return recent.length === rounds - 1 && recent.every(showed);
    };
    const roundsFor = ({ rounds, gap }: (typeof problems)[number]): number =>
      rounds ?? (gap > noise ? 1 : ROUNDS_TO_REPEAT);
    const attempted = ({ idea }: Case): boolean =>
      attempts.read.some((attempt) => attempt.idea.includes(idea));
    const problem = problems
      // Every case attempted leaves nothing new to try in the item.
      .filter(({ cases }) => cases === null || !cases.every(attempted))
      .find((each) => repeated(each.name, roundsFor(each)));
    const blind = coverable.reduce((sum, { share }) => sum + share, 0);
    const worst = problem?.weightedGap ?? 0;
    const largest = coverable[0];
    if (largest !== undefined && blind > worst)
      return {
        action: "cover",
        item: largest.name,
        reason: `${percent(blind)} is uncovered, more than the worst problem's weighted gap of ${percent(worst)}; ${largest.name}: ${largest.why}`,
      };
    if (problem !== undefined)
      return {
        action: "improve",
        item: problem.name,
        case: problem.cases?.find((one) => !attempted(one)) ?? null,
        reason: `${problem.name} is at ${problem.value}, target ${target}, ${
          roundsFor(problem) === 1
            ? "acted on at once"
            : `for ${roundsFor(problem)} rounds in a row`
        }`,
      };
    return { action: "nothing", reason: "Nothing to cover or improve" };
  };

  const { action, reason: chosen, item = null, case: named = null } = choose();
  const reason =
    stopped || unread.length === 0
      ? chosen
      : `Not read, so nobody knows if it is over: ${unread.join("; ")}. ${chosen}`;
  return {
    at: now,
    action,
    reason,
    item,
    case: named,
    score,
    coverage,
    uncovered: gaps.map(({ name, share, why, justified, later }) => ({
      name,
      share,
      why: [why, ...(justified === null ? [] : [`justified: ${justified}`]), later ?? []]
        .flat()
        .join("; "),
    })),
    problems: problems.map(({ name, value, weightedGap }) => ({ name, value, weightedGap })),
    limitsReached,
    alarmsReached,
    unread: stopped ? [] : unread,
    unjudged,
    emergency: action === "fix-now" ? definition.emergency : null,
    acceptance: action === "fix-now" || action === "alarm" ? definition.acceptance : null,
    guards: Object.fromEntries(
      definition.guardMetrics.map(({ metric }) => [metric, metrics[metric] ?? null]),
    ),
    metrics,
    notes: report.notes,
    openPrs: open,
    tried: attempts.read.filter((attempt) => attempt.item === item),
    autonomy: autonomyOf(definition, attempts, merged),
    withoutGain,
    hours: definition.limits.hours,
    observing: definition.observing,
    measured: unusable === null,
    damaged: [...attempts.damaged, ...history.damaged],
  };
};
