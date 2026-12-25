// The shapes every loop shares (docs/agents/loops.md), and the checks that refuse a bad one.

/** Which way a number gets better. */
type Better = "lower" | "higher";

/** What a loop measures and may do: scripts/loops/<loop>/definition.json. */
export type Definition = {
  readonly name: string;
  /** The issue whose comments record the attempts; null keeps them on this machine (security). */
  readonly trackingIssue: number | null;
  /** Each item's value against one target. A difference up to `noise` may be chance. */
  readonly score: {
    readonly name: string;
    readonly better: Better;
    readonly target: number;
    readonly noise: number;
  };
  /** What a measurement needs before its item counts as covered. */
  readonly coverage: {
    readonly minSamples: number;
    readonly maxAgeDays: number;
    readonly conditions: readonly string[];
  };
  readonly inventory: readonly InventoryItem[];
  /** Reached when the report's metric is at the number or over it. */
  readonly hardLimits: readonly { readonly metric: string; readonly atLeast: number }[];
  /** What to do at a hard limit. */
  readonly emergency: string | null;
  /** Reached when the report's metric is over the number: work starts the same day. */
  readonly alarms: readonly { readonly metric: string; readonly above: number }[];
  /** The bar for a hard limit's or an alarm's work, copied word for word into its ticket. */
  readonly acceptance: string | null;
  /** The rounds only say what they would do. */
  readonly observing: boolean;
  /** What a change may not make worse by more than its noise. */
  readonly guardMetrics: readonly {
    readonly metric: string;
    readonly better: Better;
    readonly noise: number;
  }[];
  /** What the loop may change: a folder ends in "/", anything else is one file. */
  readonly paths: readonly string[];
  /** `owner`: never merges on its own. `earned`: may, for what `mergeOnly` says, once trusted. */
  readonly autonomy:
    { readonly level: "owner" } | { readonly level: "earned"; readonly mergeOnly: string };
  readonly limits: {
    readonly hours: number;
    readonly roundsWithoutGain: number;
    /** The CPU seconds the tests a PR adds may take together, for a loop that adds tests. */
    readonly testSeconds: number | null;
  };
};

type InventoryItem = {
  readonly name: string;
  readonly weight: number;
  /** Why the item stays uncovered. It still lowers coverage, but takes no round. */
  readonly justified: string | null;
  /** The samples this item needs, in place of `coverage.minSamples`. */
  readonly minSamples: number | null;
  /** The rounds in a row that must show its problem before one acts on it, whatever the noise. */
  readonly rounds: number | null;
};

/** What a loop's measure.ts prints. */
export type Report = {
  /** Why the measurement failed, or null. */
  readonly failed: string | null;
  /** Every version the window holds; more than one can't be compared. */
  readonly versions: readonly string[];
  readonly items: readonly ReportItem[];
  readonly metrics: Readonly<Record<string, number>>;
  /**
   * Why a hard limit's or an alarm's metric can't be judged yet. An alarm then waits. A hard limit
   * doesn't: it judges any value `metrics` has.
   */
  readonly unjudged: Readonly<Record<string, string>>;
  /** What stands behind the numbers, and what the measurement had no time for. */
  readonly notes: readonly string[];
};

export type ReportItem = {
  readonly name: string;
  /** Its use in the inventory's units, read only when the inventory doesn't have the item. */
  readonly weight: number | null;
  /** Why the uncovered part needs no work: the loop's own later measurements reach it. */
  readonly later: string | null;
} & (
  | {
      readonly value: number;
      readonly samples: number;
      readonly measuredAt: string;
      readonly conditions: readonly string[];
      /** Why the number can't be trusted, or null. */
      readonly unreliable: string | null;
      /** How much of the item the measurement reached, up to 1. The rest is uncovered. */
      readonly share: number;
      /** What is wrong in the item, the most important first, when the report can name it. */
      readonly cases: readonly Case[] | null;
    }
  /** Seen in use or in the code, without a measurement. */
  | { readonly value: null }
);

/** One thing to improve. An attempt on it has [idea] in its own, so no round names it again. */
export type Case = { readonly idea: string; readonly line: number };

const RESULTS = ["open", "accepted", "corrected", "rejected", "discarded", "reverted"] as const;

/** Something that happened to one attempt. A PR's latest event is its state. */
export type Attempt = {
  readonly at: string;
  readonly item: string;
  readonly idea: string;
  readonly result: (typeof RESULTS)[number];
  /** Null for an idea discarded before it had a PR. */
  readonly pr: number | null;
};

const ACTIONS = ["nothing", "fix-now", "alarm", "cover", "improve"] as const;

/** What one round decided, printed and kept in the loop's history. */
export type Round = {
  readonly at: string;
  readonly action: (typeof ACTIONS)[number];
  readonly reason: string;
  readonly item: string | null;
  /** What in the item to work on, when the report names it. */
  readonly case: Case | null;
  /** The weighted mean of the covered items' values: it stands for `coverage` of the use. */
  readonly score: number | null;
  readonly coverage: number;
  readonly uncovered: readonly {
    readonly name: string;
    readonly share: number;
    readonly why: string;
  }[];
  /** Covered items worse than the target, the largest weighted gap first. */
  readonly problems: readonly {
    readonly name: string;
    readonly value: number;
    readonly weightedGap: number;
  }[];
  readonly limitsReached: readonly string[];
  /** Every alarm reached, but for a metric already at its hard limit. */
  readonly alarmsReached: readonly string[];
  /** The metrics of hard limits and alarms that the report says nothing of. */
  readonly unread: readonly string[];
  /** The report's own: the metrics that can't be judged yet, and why. */
  readonly unjudged: Report["unjudged"];
  readonly emergency: string | null;
  readonly acceptance: string | null;
  readonly guards: Readonly<Record<string, number | null>>;
  /** The report's metrics, so a later round can give the earlier nights' numbers. */
  readonly metrics: Report["metrics"];
  /** The report's own. */
  readonly notes: readonly string[];
  readonly openPrs: readonly number[];
  /** Earlier attempts on the chosen item. */
  readonly tried: readonly Attempt[];
  readonly autonomy: {
    readonly merge: "owner" | "loop";
    readonly acceptedInARow: number;
    readonly mergeOnly: string | null;
  };
  readonly withoutGain: number;
  readonly hours: number;
  /** Whether the loop only observes: nobody acts on this round. */
  readonly observing: boolean;
  /** Whether the measurement can be compared with other nights'. */
  readonly measured: boolean;
  /** The attempts and history lines that couldn't be read, and why. */
  readonly damaged: readonly string[];
};

/** A line of the loop's history.jsonl: a round, or the owner resuming a paused loop. */
export type HistoryLine = Round | { readonly at: string; readonly resumed: true };

/** The records that could be read, and where and why each other one couldn't. */
export type Readable<T> = { readonly read: readonly T[]; readonly damaged: readonly string[] };

type Fields = Record<string, unknown>;

const refuse = (where: string, needs: string): never => {
  throw new Error(`${where} ${needs}`);
};

const object = (value: unknown, where: string): Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Fields)
    : refuse(where, "must be an object");

/** [value] as an object with no key outside [keys], so a mistyped optional field is refused. */
const fields = (value: unknown, where: string, keys: readonly string[]): Fields => {
  const of = object(value, where);
  const unknown = Object.keys(of).find((key) => !keys.includes(key));
  return unknown === undefined ? of : refuse(where, `has an unknown field "${unknown}"`);
};

const text = (value: unknown, where: string): string =>
  typeof value === "string" && value.trim() !== "" ? value : refuse(where, "must be a text");

const number = (value: unknown, where: string, min = -Infinity): number =>
  typeof value === "number" && Number.isFinite(value) && value >= min
    ? value
    : refuse(where, min === -Infinity ? "must be a number" : `must be a number from ${min}`);

const positive = (value: unknown, where: string): number =>
  number(value, where, 0) > 0 ? (value as number) : refuse(where, "must be above 0");

const upToOne = (value: unknown, where: string): number =>
  positive(value, where) <= 1 ? (value as number) : refuse(where, "must be 1 at most");

const count = (value: unknown, where: string, min = 0): number =>
  Number.isInteger(number(value, where, min)) ? (value as number) : refuse(where, "must be whole");

const countFrom1 = (value: unknown, where: string): number => count(value, where, 1);

const date = (value: unknown, where: string): string =>
  Number.isNaN(Date.parse(text(value, where)))
    ? refuse(where, "must be a date")
    : (value as string);

const oneOf = <T extends string>(value: unknown, where: string, options: readonly T[]): T =>
  options.find((option) => option === value) ??
  refuse(where, `must be ${options.map((option) => `"${option}"`).join(" or ")}`);

const list = <T>(
  value: unknown,
  where: string,
  read: (entry: unknown, where: string) => T,
): readonly T[] =>
  Array.isArray(value)
    ? value.map((entry, index) => read(entry, `${where}[${index}]`))
    : refuse(where, "must be a list");

const optional = <T>(
  value: unknown,
  where: string,
  read: (value: unknown, where: string) => T,
): T | null => (value === undefined || value === null ? null : read(value, where));

const unique = <T extends { readonly name: string }>(items: readonly T[], where: string) => {
  const seen = new Set<string>();
  for (const { name } of items) {
    if (seen.has(name)) refuse(where, `has "${name}" twice`);
    seen.add(name);
  }
  return items;
};

const better = (value: unknown, where: string): Better => oneOf(value, where, ["lower", "higher"]);

const yesOrNo = (value: unknown, where: string): boolean =>
  typeof value === "boolean" ? value : refuse(where, "must be true or false");

/** The loops that never merge on their own (#2778). */
const ALWAYS_OWNER = ["ci-speed", "development-quality", "security"];

const autonomy = (value: unknown, loop: string): Definition["autonomy"] => {
  const of = fields(value, "autonomy", ["level", "mergeOnly"]);
  if (oneOf(of["level"], "autonomy.level", ["owner", "earned"]) === "owner")
    return { level: "owner" };
  if (ALWAYS_OWNER.includes(loop)) refuse("autonomy.level", `must be "owner" for ${loop}`);
  return { level: "earned", mergeOnly: text(of["mergeOnly"], "autonomy.mergeOnly") };
};

/** A loop's definition, or an error that says what is wrong with it. */
export const parseDefinition = (value: unknown): Definition => {
  const of = fields(value, "The definition", [
    "name",
    "trackingIssue",
    "score",
    "coverage",
    "inventory",
    "hardLimits",
    "emergency",
    "alarms",
    "acceptance",
    "observing",
    "guardMetrics",
    "paths",
    "autonomy",
    "limits",
  ]);
  const name = text(of["name"], "name");
  if (!/^[a-z][a-z-]*$/.test(name)) refuse("name", "must be lowercase words joined by hyphens");
  const score = fields(of["score"], "score", ["name", "better", "target", "noise"]);
  const coverage = fields(of["coverage"], "coverage", ["minSamples", "maxAgeDays", "conditions"]);
  const limits = fields(of["limits"], "limits", ["hours", "roundsWithoutGain", "testSeconds"]);
  const inventory = list(of["inventory"], "inventory", (entry, where) => {
    const item = fields(entry, where, ["name", "weight", "justified", "minSamples", "rounds"]);
    return {
      name: text(item["name"], `${where}.name`),
      weight: positive(item["weight"], `${where}.weight`),
      justified: optional(item["justified"], `${where}.justified`, text),
      minSamples: optional(item["minSamples"], `${where}.minSamples`, countFrom1),
      rounds: optional(item["rounds"], `${where}.rounds`, countFrom1),
    };
  });
  if (inventory.length === 0) refuse("inventory", "must have an item");
  const hardLimits = list(of["hardLimits"], "hardLimits", (entry, where) => {
    const limit = fields(entry, where, ["metric", "atLeast"]);
    return {
      metric: text(limit["metric"], `${where}.metric`),
      atLeast: number(limit["atLeast"], `${where}.atLeast`),
    };
  });
  const emergency = optional(of["emergency"], "emergency", text);
  if (hardLimits.length > 0 && emergency === null)
    refuse("emergency", "must say what to do at a hard limit");
  const alarms =
    optional(of["alarms"], "alarms", (value, where) =>
      list(value, where, (entry, at) => {
        const alarm = fields(entry, at, ["metric", "above"]);
        return {
          metric: text(alarm["metric"], `${at}.metric`),
          above: number(alarm["above"], `${at}.above`),
        };
      }),
    ) ?? [];
  const acceptance = optional(of["acceptance"], "acceptance", text);
  if (hardLimits.length + alarms.length > 0 && acceptance === null)
    refuse("acceptance", "must give the bar for a hard limit's or an alarm's work");
  const hours = positive(limits["hours"], "limits.hours");
  if (hours > 2) refuse("limits.hours", "must be 2 at most");
  return {
    name,
    trackingIssue: optional(of["trackingIssue"], "trackingIssue", countFrom1),
    score: {
      name: text(score["name"], "score.name"),
      better: better(score["better"], "score.better"),
      target: number(score["target"], "score.target"),
      noise: number(score["noise"], "score.noise", 0),
    },
    coverage: {
      minSamples: count(coverage["minSamples"], "coverage.minSamples", 1),
      maxAgeDays: positive(coverage["maxAgeDays"], "coverage.maxAgeDays"),
      conditions: list(coverage["conditions"], "coverage.conditions", text),
    },
    inventory: unique(inventory, "inventory"),
    hardLimits,
    emergency,
    alarms,
    acceptance,
    observing: optional(of["observing"], "observing", yesOrNo) ?? false,
    guardMetrics: list(of["guardMetrics"], "guardMetrics", (entry, where) => {
      const guard = fields(entry, where, ["metric", "better", "noise"]);
      return {
        metric: text(guard["metric"], `${where}.metric`),
        better: better(guard["better"], `${where}.better`),
        noise: number(guard["noise"], `${where}.noise`, 0),
      };
    }),
    paths: list(of["paths"], "paths", text),
    autonomy: autonomy(of["autonomy"], name),
    limits: {
      hours,
      roundsWithoutGain: count(limits["roundsWithoutGain"], "limits.roundsWithoutGain", 1),
      testSeconds: optional(limits["testSeconds"], "limits.testSeconds", positive),
    },
  };
};

/** What a report that can't be read whole still says of the hard limits and the alarms. */
export const readableMetrics = (report: unknown): Pick<Report, "metrics" | "unjudged"> => {
  const { metrics, unjudged } = (report ?? {}) as Readonly<Record<string, unknown>>;
  return {
    metrics: Object.fromEntries(
      Object.entries(metrics ?? {}).filter(([, metric]) => Number.isFinite(metric)),
    ) as Report["metrics"],
    unjudged: Object.fromEntries(
      Object.entries(unjudged ?? {}).map(([name, why]) => [name, String(why)]),
    ),
  };
};

/** A measurement's report, or an error that says what is wrong with it. */
export const parseReport = (value: unknown): Report => {
  const of = fields(value, "The report", [
    "failed",
    "versions",
    "items",
    "metrics",
    "unjudged",
    "notes",
  ]);
  const failed = optional(of["failed"], "failed", text);
  // A measurement that failed may stop before it has the rest.
  const partial = (key: string, empty: unknown) =>
    failed !== null && of[key] === undefined ? empty : of[key];
  const versions = list(partial("versions", []), "versions", text);
  if (versions.length === 0 && failed === null) refuse("versions", "must name what was measured");
  const metrics = Object.entries((partial("metrics", {}) ?? {}) as Fields);
  const unjudged = Object.entries(object(of["unjudged"] ?? {}, "unjudged"));
  return {
    failed,
    versions,
    items: unique(
      list(partial("items", []), "items", (entry, where) => {
        const item = fields(entry, where, [
          "name",
          "value",
          "samples",
          "measuredAt",
          "conditions",
          "unreliable",
          "weight",
          "share",
          "later",
          "cases",
        ]);
        const seen = {
          name: text(item["name"], `${where}.name`),
          weight: optional(item["weight"], `${where}.weight`, positive),
          later: optional(item["later"], `${where}.later`, text),
        };
        if (item["value"] === null) return { ...seen, value: null };
        return {
          ...seen,
          value: number(item["value"], `${where}.value`),
          samples: count(item["samples"], `${where}.samples`),
          measuredAt: date(item["measuredAt"], `${where}.measuredAt`),
          conditions: list(item["conditions"], `${where}.conditions`, text),
          unreliable: optional(item["unreliable"], `${where}.unreliable`, text),
          share: optional(item["share"], `${where}.share`, upToOne) ?? 1,
          cases: optional(item["cases"], `${where}.cases`, (cases, at) =>
            list(cases, at, (entry, one) => {
              const of = fields(entry, one, ["idea", "line"]);
              return {
                idea: text(of["idea"], `${one}.idea`),
                line: countFrom1(of["line"], `${one}.line`),
              };
            }),
          ),
        };
      }),
      "items",
    ),
    metrics: Object.fromEntries(
      metrics.map(([name, metric]) => [name, number(metric, `metrics.${name}`)]),
    ),
    unjudged: Object.fromEntries(
      unjudged.map(([name, why]) => [name, text(why, `unjudged.${name}`)]),
    ),
    notes: optional(of["notes"], "notes", (notes, where) => list(notes, where, text)) ?? [],
  };
};

/** One attempt's event, or an error that says what is wrong with it. */
export const parseAttempt = (value: unknown): Attempt => {
  const of = fields(value, "The attempt", ["at", "item", "idea", "result", "pr"]);
  const result = oneOf(of["result"], "result", RESULTS);
  const pr = optional(of["pr"], "pr", countFrom1);
  if (pr === null && result !== "discarded") refuse("pr", `must be a number when ${result}`);
  return {
    at: date(of["at"], "at"),
    item: text(of["item"], "item"),
    idea: text(of["idea"], "idea"),
    result,
    pr,
  };
};

/** A line of a loop's history, or an error that says what is wrong with it. */
export const parseHistoryLine = (value: unknown): HistoryLine => {
  const of = object(value, "The line");
  date(of["at"], "at");
  if (of["resumed"] === true) return value as HistoryLine;
  oneOf(of["action"], "action", ACTIONS);
  number(of["coverage"], "coverage");
  yesOrNo(of["measured"], "measured");
  for (const key of ["uncovered", "problems"])
    list(of[key], key, (entry, where) => text(object(entry, where)["name"], `${where}.name`));
  return value as HistoryLine;
};

/** Reads each record on its own, so a damaged one doesn't take the others with it. */
export const readEach = <T>(
  records: readonly { readonly where: string; readonly json: string }[],
  parse: (value: unknown, index: number) => T,
): Readable<T> => {
  const read: T[] = [];
  const damaged: string[] = [];
  for (const [index, { where, json }] of records.entries())
    try {
      read.push(parse(JSON.parse(json), index));
    } catch (error) {
      damaged.push(`${where}: ${(error as Error).message}`);
    }
  return { read, damaged };
};

/**
 * The attempts recorded in a tracking issue's comments, as GitHub's API lists them. The repo is
 * public, so only a login that can write to it counts: anyone could comment a block that earns
 * autonomy.
 */
export const attemptsFromComments = (
  comments: readonly {
    readonly author_association: string;
    readonly body: string;
    readonly created_at: string;
    readonly html_url: string;
  }[],
): Readable<Attempt> => {
  const blocks = comments
    .filter((comment) => ["OWNER", "COLLABORATOR"].includes(comment.author_association))
    .flatMap(({ body, created_at: at, html_url: where }) =>
      // A block without its closing fence runs to the end, as GitHub shows it.
      [...body.matchAll(/^```loop-attempt[ \t]*\r?\n([\s\S]*?)(?:^```|$(?![\s\S]))/gm)].map(
        ([, json = ""]) => ({ at, where, json }),
      ),
    );
  return readEach(blocks, (value, index) =>
    parseAttempt({ ...object(value, "The attempt"), at: blocks[index]?.at }),
  );
};
