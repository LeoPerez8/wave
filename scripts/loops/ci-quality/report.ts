// Turns what the rounds found into the shared report (docs/agents/loops.md).
import { ideaOf, KINDS, type Bug, type Kind } from "./bugs.ts";
import { whyOutOfReach } from "./history.ts";
import type { Tried } from "./memory.ts";

/** What this and earlier rounds found in one file. */
export type FileResult = {
  readonly file: string;
  readonly place: string;
  /** When the oldest of it was found. */
  readonly at: string;
  /** How many test files can reach it. */
  readonly tests: number;
  /** How many merged fixes changed it. */
  readonly fixes: number;
  readonly bugs: readonly Tried[];
};

export type Findings = {
  readonly commit: string;
  readonly seed: string;
  /** Every bug that could go in each place the loop can measure. */
  readonly possible: ReadonlyMap<string, readonly Bug[]>;
  readonly results: readonly FileResult[];
  /** The places of the files that had a result when the round started, whether it still counts. */
  readonly before: readonly string[];
  /** Files with a new result, and those whose kept result no longer counts. */
  readonly measured: number;
  readonly outdated: number;
  /** For each bug that counts neither way, why. */
  readonly uncounted: readonly string[];
  /** Fixes that touched each place. */
  readonly escaped: ReadonlyMap<string, number>;
  readonly falseFailures: { readonly names: readonly string[]; readonly unread: number } | null;
  readonly ciMinutes: number | null;
  readonly notes: readonly string[];
};

/** A place with fewer files is one item: its kinds of bug would each get too few samples. */
const FILES_FOR_KINDS = 50;
/** The most misses the notes hold. The weekly reader needs the worst, not hundreds. */
const MAX_MISSED = 20;
/** The samples an item needs, as `coverage` in definition.json has it. */
const SAMPLES = 20;

export const filesOf = (bugs: readonly { readonly file: string }[]): Set<string> =>
  new Set(bugs.map(({ file }) => file));

type Item = { readonly name: string; readonly place: string; readonly kind: Kind | null };

/** The items a place is measured as: one for each kind of bug, or itself when it is small. */
export const itemsOf = (place: string, bugs: readonly Bug[]): readonly Item[] =>
  filesOf(bugs).size < FILES_FOR_KINDS
    ? [{ name: place, place, kind: null }]
    : KINDS.map((kind) => ({ name: `${place}: ${kind}`, place, kind }));

const ofKind = (kind: Kind | null) => (bug: Bug) => kind === null || bug.kind === kind;

/**
 * The inventory these findings ask for. A place weighs as many as the fixes that touched it, and
 * one that is split by kind of bug shares that by how often its code could have each.
 */
export const inventoryOf = ({ possible, escaped }: Pick<Findings, "possible" | "escaped">) => [
  ...[...possible].flatMap(([place, bugs]) =>
    itemsOf(place, bugs).map(({ name, kind }) => {
      const some = bugs.filter(ofKind(kind)).length;
      const weight = Math.round((((escaped.get(place) ?? 0) * some) / bugs.length) * 10) / 10;
      const minSamples = Math.ceil(some / 2);
      return {
        name,
        weight: Math.max(1, weight),
        justified: null,
        ...(minSamples < SAMPLES && { minSamples: Math.max(1, minSamples) }),
      };
    }),
  ),
  ...[...escaped]
    .filter(([place]) => !possible.has(place))
    .map(([name, weight]) => ({ name, weight, justified: whyOutOfReach(name) }))
    .toSorted((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : 1)),
];

const counted = (names: readonly string[]): string[] =>
  [...Map.groupBy(names, (name) => name)]
    .toSorted(([a, x], [b, y]) => y.length - x.length || (a < b ? -1 : 1))
    .map(([name, same]) => `${same.length} × ${name}`);

const percent = (share: number): string => `${Math.round(share * 1000) / 10}%`;

/** How far the files with a result reach, weighted by the fixes, and what that says of the rest. */
const progressOf = ({ possible, results, before, escaped, measured, outdated }: Findings) => {
  const places = [...possible].map(([place, bugs]) => ({
    weight: escaped.get(place) ?? 0,
    files: filesOf(bugs).size,
    now: results.filter((one) => one.place === place).length,
    before: before.filter((one) => one === place).length,
  }));
  const all = [...escaped.values()].reduce((sum, weight) => sum + weight, 0);
  const share = (of: (place: (typeof places)[number]) => number): number =>
    all === 0 ? 0 : places.reduce((sum, one) => sum + (one.weight * of(one)) / one.files, 0) / all;
  const [was, is, most] = [share((p) => p.before), share((p) => p.now), share((p) => p.files)];
  const left = places.reduce((sum, { files, now }) => sum + files - now, 0);
  const more = results.length - before.length;
  const nights = Math.ceil(left / more);
  const estimate =
    left === 0
      ? "Every file that can be measured has a result"
      : more > 0
        ? `Files left: ${left}. Nights left at this pace: about ${nights}`
        : `Files left: ${left}. Nights left: no estimate, since results went out of date as fast as new ones came`;
  return {
    left,
    notes: [
      `Places with a result, weighted by fixes: ${percent(was)} before, ${percent(is)} now, ${percent(most)} at most`,
      `Files with a result: ${results.length} of ${results.length + left}, ${measured} measured tonight; ${outdated} kept results no longer counted`,
      estimate,
    ],
  };
};

/** The bugs no test caught, those in the files the most fixes changed first. */
const missedIn = (results: readonly FileResult[]) =>
  results
    .flatMap(({ bugs, fixes, tests }) =>
      bugs.flatMap(({ bug, by }) => (by === null ? [{ bug, fixes, tests }] : [])),
    )
    .toSorted(
      (a, b) =>
        b.fixes - a.fixes ||
        // A test that ran and didn't notice says more than a file no test reaches.
        Number(a.tests === 0) - Number(b.tests === 0) ||
        a.bug.file.localeCompare(b.bug.file, "en") ||
        a.bug.start - b.bug.start ||
        a.bug.kind.localeCompare(b.bug.kind, "en"),
    );

export const buildReport = (
  findings: Findings,
): { readonly notes: readonly string[]; readonly [key: string]: unknown } => {
  const { commit, seed, possible, results, escaped, falseFailures, ciMinutes } = findings;
  const progress = progressOf(findings);
  const missed = missedIn(results);
  // Nothing new tonight is a problem of its own, so somebody has to look at what stops it.
  const later =
    progress.left > 0 && findings.measured > 0 ? "a later night reaches the rest by itself" : null;
  const measured = [...possible].flatMap(([place, bugs]) => {
    const here = results.filter((one) => one.place === place);
    return itemsOf(place, bugs).map(({ name, kind }) => {
      const isHere = ofKind(kind);
      const found = here.filter((one) => one.bugs.some(({ bug }) => isHere(bug)));
      const samples = found.flatMap((one) => one.bugs.filter(({ bug }) => isHere(bug)));
      if (samples.length === 0) return { name, value: null, later };
      const caught = samples.filter(({ by }) => by !== null).length;
      return {
        name,
        value: Math.round((caught / samples.length) * 1000) / 10,
        samples: samples.length,
        measuredAt: found.map(({ at }) => at).toSorted()[0],
        conditions: [],
        // A file no bug was put in isn't covered, so it can't count as passed.
        share: here.length / filesOf(bugs).size,
        later,
        cases: missed
          .filter(({ bug }) => isHere(bug) && here.some(({ file }) => file === bug.file))
          .map(({ bug }) => ({ idea: ideaOf(bug), line: bug.line })),
      };
    });
  });
  const outOfReach = [...escaped]
    .filter(([place]) => !possible.has(place))
    .map(([name, weight]) => ({ name, value: null, weight }));
  const bugs = results.flatMap((one) => one.bugs);
  const inPlace = [...possible].map(([place, all]) => {
    const here = results.filter((one) => one.place === place);
    const tried = here.flatMap((one) => one.bugs);
    return `${place}: ${tried.filter(({ by }) => by !== null).length} of ${tried.length} bugs caught, in ${here.length} of ${filesOf(all).size} files`;
  });
  return {
    versions: [commit],
    items: [...measured, ...outOfReach],
    metrics: {
      bugsTried: bugs.length,
      bugsCaught: bugs.length - missed.length,
      // A count of only some commits would look like an improvement.
      ...(falseFailures?.unread === 0 && { falseFailures: falseFailures.names.length }),
      ...(ciMinutes !== null && { ciMinutes }),
    },
    notes: [
      `Seed ${seed}`,
      ...progress.notes,
      ...inPlace,
      ...counted(findings.uncounted).map((why) => `Bugs not counted: ${why}`),
      ...findings.notes,
      ...counted(falseFailures?.names ?? []).map((name) => `Failed, then passed: ${name}`),
      ...(falseFailures && falseFailures.unread > 0
        ? [`${falseFailures.unread} commits that failed and then passed weren't read`]
        : []),
      ...missed
        .slice(0, MAX_MISSED)
        .map(
          ({ bug, tests }) =>
            `Missed: ${bug.file}:${bug.line}, ${bug.kind}: ${bug.before} → ${bug.after}${tests === 0 ? " (no test reaches the file)" : ""}`,
        ),
      ...(missed.length > MAX_MISSED
        ? [
            `${missed.length - MAX_MISSED} more missed bugs are in results.jsonl, next to the history`,
          ]
        : []),
    ],
  };
};
