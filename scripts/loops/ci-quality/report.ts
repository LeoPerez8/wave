// Turns what a round found into the shared report (docs/agents/loops.md).
import { KINDS, type Bug } from "./bugs.ts";

/** The areas bugs can be put in. */
export const INJECTED = ["core", "scripts"] as const;
export type Injected = (typeof INJECTED)[number];

export type Tried = {
  readonly bug: Bug;
  readonly area: Injected;
  readonly caught: boolean;
  /** How many test files can reach the bug's file. */
  readonly tests: number;
};

export type Findings = {
  readonly commit: string;
  readonly seed: string;
  readonly now: string;
  /** Every bug that could be put in each area, whether or not its file can be tested in a copy. */
  readonly possible: Readonly<Record<Injected, readonly Bug[]>>;
  readonly tried: readonly Tried[];
  /** Bugs the round picked and had no time for. */
  readonly untried: number;
  /** For each bug whose failing test then failed without it too, that test. */
  readonly uncounted: readonly string[];
  /** Files no bug was put in because their tests can't tell, by reason. */
  readonly leftOut: ReadonlyMap<string, string>;
  /** Fixes that touched each area. */
  readonly escaped: ReadonlyMap<string, number>;
  readonly falseFailures: { readonly names: readonly string[]; readonly unread: number } | null;
  readonly ciMinutes: number | null;
  readonly notes: readonly string[];
};

const itemName = (area: string, kind: string): string => `${area}: ${kind}`;

const filesOf = (bugs: readonly { readonly file: string }[]): Set<string> =>
  new Set(bugs.map(({ file }) => file));

/**
 * The inventory these findings ask for. An area weighs as many as the fixes that touched it, and
 * an area bugs can be put in shares that among the kinds by how often its code could have each.
 */
export const inventoryOf = ({
  possible,
  escaped,
}: Pick<Findings, "possible" | "escaped">): { name: string; weight: number }[] => [
  ...INJECTED.flatMap((area) =>
    KINDS.map((kind) => {
      const share =
        possible[area].filter((bug) => bug.kind === kind).length / possible[area].length;
      const weight = Math.round((escaped.get(area) ?? 0) * share * 10) / 10;
      return { name: itemName(area, kind), weight: Math.max(1, weight) };
    }),
  ),
  ...[...escaped]
    .filter(([area]) => !INJECTED.some((injected) => injected === area))
    .map(([name, weight]) => ({ name, weight }))
    .toSorted((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : 1)),
];

const counted = (names: readonly string[]): string[] =>
  [...Map.groupBy(names, (name) => name)]
    .toSorted(([a, x], [b, y]) => y.length - x.length || (a < b ? -1 : 1))
    .map(([name, same]) => `${same.length} × ${name}`);

export const buildReport = (
  findings: Findings,
): { readonly notes: readonly string[]; readonly [key: string]: unknown } => {
  const { commit, seed, now, possible, tried, untried, leftOut, escaped } = findings;
  const areas = INJECTED.map((area) => {
    const here = tried.filter((one) => one.area === area);
    const all = filesOf(possible[area]).size;
    return { area, here, all, reached: filesOf(here.map(({ bug }) => bug)).size };
  });
  const measured = areas.flatMap(({ area, here, all, reached }) =>
    KINDS.map((kind) => {
      const name = itemName(area, kind);
      const samples = here.filter(({ bug }) => bug.kind === kind);
      if (samples.length === 0) return { name, value: null };
      const caught = samples.filter((one) => one.caught).length;
      return {
        name,
        value: Math.round((caught / samples.length) * 1000) / 10,
        samples: samples.length,
        measuredAt: now,
        conditions: [],
        // A file no bug was put in isn't covered, so it can't count as passed.
        share: reached / all,
      };
    }),
  );
  const uninjected = [...escaped]
    .filter(([area]) => !INJECTED.some((injected) => injected === area))
    .map(([name, weight]) => ({ name, value: null, weight }));
  const missed = tried
    .filter(({ caught }) => !caught)
    // A test that ran and didn't notice says more than a file no test reaches.
    .toSorted(
      (a, b) =>
        Number(a.tests === 0) - Number(b.tests === 0) ||
        a.bug.file.localeCompare(b.bug.file, "en") ||
        a.bug.start - b.bug.start ||
        a.bug.kind.localeCompare(b.bug.kind, "en"),
    );
  const { falseFailures, ciMinutes } = findings;
  return {
    versions: [commit],
    items: [...measured, ...uninjected],
    metrics: {
      bugsTried: tried.length,
      bugsCaught: tried.length - missed.length,
      // A count of only some commits would look like an improvement.
      ...(falseFailures?.unread === 0 && { falseFailures: falseFailures.names.length }),
      ...(ciMinutes !== null && { ciMinutes }),
    },
    notes: [
      `Seed ${seed}`,
      ...areas.map(
        ({ area, here, all, reached }) =>
          `${area}: ${here.filter(({ caught }) => caught).length} of ${here.length} bugs caught, in ${reached} of ${all} files`,
      ),
      ...(untried > 0 ? [`No time for ${untried} of the bugs picked`] : []),
      ...counted(findings.uncounted).map(
        (tests) => `Bugs not counted: ${tests} then failed without the bug too`,
      ),
      ...findings.notes,
      ...counted(falseFailures?.names ?? []).map((name) => `Failed, then passed: ${name}`),
      ...(falseFailures && falseFailures.unread > 0
        ? [`${falseFailures.unread} commits that failed and then passed weren't read`]
        : []),
      ...counted([...leftOut.values()]).map((why) => `Files left out: ${why}`),
      ...missed.map(
        ({ bug, tests }) =>
          `Missed: ${bug.file}:${bug.line}, ${bug.kind}: ${bug.before} → ${bug.after}${tests === 0 ? " (no test reaches the file)" : ""}`,
      ),
    ],
  };
};
