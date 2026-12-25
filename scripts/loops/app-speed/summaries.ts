// Reads the "Speed since" summaries (docs/spec/app-log.md) out of the logs phones uploaded.

/** A group of timings in one summary, which gives only their median and p90, in ms. */
export type Timing = {
  readonly name: string;
  readonly count: number;
  readonly median: number;
  readonly p90: number;
};

export type Summary = {
  /** The account and the model, so one person's two phones are two. Never published. */
  readonly phone: string;
  readonly model: string;
  readonly at: string;
  readonly version: string;
  readonly kinds: readonly Timing[];
  /** By the route in the log; a summary doesn't say how many openings are behind each. */
  readonly screens: readonly Timing[];
  /** Every interaction, timed or only counted, or null from a Wave that didn't count them all. */
  readonly uses:
    | readonly {
        readonly kind: string;
        readonly screen: string;
        readonly count: number;
      }[]
    | null;
};

export type Upload = { readonly account: string; readonly text: string };

const LINE = /^(\S+Z) [IWEF] WaveTiming: Speed since \d\d:\d\d \(Wave ([\d.]+)\S* @ \w+\): (.*)$/;
const DURATION = "([\\d.]+) (ms|s)";
const DISTRIBUTION = `median ${DURATION} p90 ${DURATION}`;
const KIND = new RegExp(`^([A-Za-z][A-Za-z -]*?) (\\d+) (.*)$`);
/** The frame on screen; "JS first frame" is another number. A choice card has only a response. */
const FIRST_FRAME = new RegExp(`(?:^|, )first frame(?: \\(([^)]*)\\))? ${DISTRIBUTION}`);
const RESPONSE = new RegExp(`(?:^|, )response(?: \\(([^)]*)\\))? ${DISTRIBUTION}`);
const ONLY_RESPONSE = "choice card";
const SCREEN = new RegExp(`^screen (\\S+) content ${DISTRIBUTION}`);

const timing = (name: string, count: number, found: RegExpExecArray, from: number): Timing => {
  const ms = (at: number) => Number(found[at]) * (found[at + 1] === "s" ? 1000 : 1);
  return { name, count, median: ms(from), p90: ms(from + 2) };
};

const usesIn = (list: string): NonNullable<Summary["uses"]> =>
  list.split(", ").flatMap((entry) => {
    const [, kind, screen, count] = /^(.+?) on (.+) (\d+)$/.exec(entry) ?? [];
    return kind === undefined || screen === undefined
      ? []
      : [{ kind, screen, count: Number(count) }];
  });

const summaryOf = (line: string, phone: string, model: string): Summary | null => {
  const [, at, version, body] = LINE.exec(line) ?? [];
  if (at === undefined || version === undefined || body === undefined) return null;
  const kinds: Timing[] = [];
  const screens: Timing[] = [];
  let uses: Summary["uses"] = null;
  for (const part of body.split("; ")) {
    const interactions = /^(?:timed \d+ of|counted only) \d+(?: interactions)?(?:: (.*))?$/.exec(
      part,
    );
    if (interactions !== null) {
      uses = [...(uses ?? []), ...usesIn(interactions[1] ?? "")];
      continue;
    }
    const screen = SCREEN.exec(part);
    if (screen !== null) {
      screens.push(timing(screen[1]!, 1, screen, 2));
      continue;
    }
    const [, name, count, rest] = KIND.exec(part) ?? [];
    const found = (name === ONLY_RESPONSE ? RESPONSE : FIRST_FRAME).exec(rest ?? "");
    if (name === undefined || found === null) continue;
    // "tab 3 first frame (2 measured)": a tap replaced by the next has no first frame.
    const known = /(\d+) measured/.exec(found[1] ?? "")?.[1] ?? count;
    kinds.push(timing(name, Number(known), found, 2));
  }
  return { phone, model, at, version, kinds, screens, uses };
};

/**
 * Every summary in [uploads] written [since] then, once: two uploads of a phone may hold the same
 * line, and a phone that was signed out sends months of them together.
 */
export const summariesIn = (uploads: readonly Upload[], since = 0): Summary[] => {
  const seen = new Set<string>();
  return uploads.flatMap(({ account, text }) => {
    const model = /^Phone: (.*?)\r?$/m.exec(text)?.[1] ?? "unknown";
    const phone = `${account} ${model}`;
    return text.split(/\r?\n/).flatMap((line) => {
      const key = `${phone} ${line}`;
      if (seen.has(key)) return [];
      const summary = summaryOf(line, phone, model);
      if (summary === null || Date.parse(summary.at) < since) return [];
      seen.add(key);
      return [summary];
    });
  });
};
