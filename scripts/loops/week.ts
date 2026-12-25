// A loop's last seven nights and today, for the owner's weekly summary (docs/agents/loops.md).
import { roundsWithoutGain } from "./decide.ts";
import type { Attempt, Definition, HistoryLine, Readable, Round } from "./format.ts";

const DAY = 86_400_000;
const NIGHTS = 7;

type Mark = { readonly night: string; readonly score: number | null; readonly coverage: number };

export type Week = {
  readonly loop: string;
  readonly observing: boolean;
  readonly score: Pick<Definition["score"], "name" | "better" | "target">;
  /** The newest good measurement of the week, or null when it had none. */
  readonly now: Mark | null;
  /** What `now` is compared with: the last good one by the last summary's day, else the first. */
  readonly before: Mark | null;
  readonly nights: {
    /** Of the seven before today. */
    readonly ran: number;
    /** The nights since the loop's first round that left no record. Today may still come. */
    readonly missing: readonly string[];
    readonly failed: readonly { readonly night: string; readonly why: string }[];
  };
  /** Where the attempts are, with the reasons; null when they stay on this machine. */
  readonly trackingIssue: number | null;
  /** False when an attempt couldn't be read: what shipped or was given up may be missing below. */
  readonly attemptsKnown: boolean;
  /** What each attempt came to this week, the newest event of each PR or idea. */
  readonly shipped: readonly Attempt[];
  readonly givenUp: readonly Attempt[];
  readonly needsOwner: readonly string[];
};

const nightOf = (at: string): string => at.slice(0, 10);

/** The latest event of each PR, or of each idea that never had one. */
const latest = (attempts: readonly Attempt[]): Attempt[] => {
  const byAttempt = new Map<string, Attempt>();
  for (const attempt of attempts.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)))
    byAttempt.set(attempt.pr === null ? attempt.idea : `#${attempt.pr}`, attempt);
  return [...byAttempt.values()];
};

export const weekOf = ({
  definition,
  history,
  attempts,
  merged,
  now,
}: {
  readonly definition: Definition;
  readonly history: Readable<HistoryLine>;
  readonly attempts: Readable<Attempt>;
  /** The merged PRs with the `loop` label, as GitHub has them. */
  readonly merged: ReadonlySet<number>;
  readonly now: string;
}): Week => {
  const rounds = new Map<string, Round>();
  const lines = history.read.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const line of lines) if (!("resumed" in line)) rounds.set(nightOf(line.at), line);
  const all = [...rounds];
  const first = all[0]?.[0];
  // From the last summary's day, whose round and results may have come after it, to today.
  const week = Array.from({ length: NIGHTS + 1 }, (_, day) =>
    nightOf(new Date(Date.parse(now) - (NIGHTS - day) * DAY).toISOString()),
  );
  const good = all.flatMap(([night, { measured, score, coverage }]): Mark[] =>
    measured ? [{ night, score, coverage }] : [],
  );
  const current = good.findLast(({ night }) => night >= week[0]!) ?? null;
  const earlier =
    good.findLast(({ night }) => night <= week[0]! && night !== current?.night) ??
    good.find(({ night }) => night !== current?.night) ??
    null;

  const states = latest(attempts.read);
  const recent = states.filter(({ at }) => Date.parse(at) > Date.parse(now) - NIGHTS * DAY);
  const [last, newest] = all.at(-1) ?? [];
  // Without every attempt, a night that did ship something would look like one without a gain.
  const known = attempts.damaged.length === 0;
  const withoutGain = known ? roundsWithoutGain(history.read, attempts.read, merged, now) : 0;
  return {
    loop: definition.name,
    observing: definition.observing,
    score: {
      name: definition.score.name,
      better: definition.score.better,
      target: definition.score.target,
    },
    now: current,
    before: current === null ? null : earlier,
    nights: {
      ran: week.slice(0, -1).filter((night) => rounds.has(night)).length,
      missing: week
        .slice(0, -1)
        .filter((night) => first === undefined || (night > first && !rounds.has(night))),
      failed: week.flatMap((night) => {
        const round = rounds.get(night);
        return round === undefined || round.measured ? [] : [{ night, why: round.reason }];
      }),
    },
    trackingIssue: definition.trackingIssue,
    attemptsKnown: known,
    shipped: recent.filter(({ result }) => result === "accepted" || result === "corrected"),
    givenUp: recent.filter(({ result }) => ["rejected", "discarded", "reverted"].includes(result)),
    needsOwner: [
      ...states.flatMap(({ result, pr, idea }) =>
        result === "open" ? [`PR #${pr} is open: ${idea}`] : [],
      ),
      ...(withoutGain >= definition.limits.roundsWithoutGain
        ? [
            `Paused after ${withoutGain} rounds without a gain: node scripts/loops/round.ts ${definition.name} --resume`,
          ]
        : []),
      ...(newest?.limitsReached ?? []).map((limit) => `Hard limit on ${last}: ${limit}`),
      ...(newest?.alarmsReached ?? []).map((alarm) => `Alarm on ${last}: ${alarm}`),
      ...(newest?.unread ?? []).map((metric) => `Nobody knew ${metric} on ${last}`),
      ...[...history.damaged, ...attempts.damaged].map((record) => `Unreadable: ${record}`),
    ],
  };
};
