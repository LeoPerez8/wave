// One perf measurement at a time on the PC (#2258), as scripts/gate.sh queues gates: a second
// measurement waits its turn, since two at once (or one beside a build or a gate) move each
// other's numbers. Running the same measurement again waits for the one already queued, or shows
// the result of one finished in the last two hours, instead of measuring again; --again measures
// anew. Tickets and results live in WAVE_PERF_QUEUE (default ~/.wave-perf-queue), shared by
// every lane.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Ticket {
  readonly id: string;
  /** What is measured: the same key is the same measurement. */
  readonly key: string;
  readonly pid: number;
  readonly at: number;
  /** The command line, for the waiting message. */
  readonly what: string;
}

export interface Done {
  readonly key: string;
  readonly at: number;
  /** The run's results (a file or folder) and the report it printed. */
  readonly out: string;
  readonly report: string;
}

/** How long a finished measurement's result stands for a rerun, in minutes. */
export const REUSE_MINUTES = 120;

export type QueueStep =
  | { readonly kind: "run" }
  | { readonly kind: "reuse"; readonly done: Done }
  | { readonly kind: "wait same"; readonly ahead: Ticket }
  | { readonly kind: "wait"; readonly ahead: readonly Ticket[] };

/**
 * What ticket [me] does next, among the live [tickets] (dead ones already dropped): reuse a recent
 * result of the same measurement, wait for the same measurement queued before it, wait for the
 * ones ahead, or run.
 */
export const nextStep = (
  tickets: readonly Ticket[],
  me: Ticket,
  done: Done | undefined,
  now: number,
  again: boolean,
): QueueStep => {
  if (!again && done !== undefined && now - done.at <= REUSE_MINUTES * 60_000)
    return { kind: "reuse", done };
  const ahead = tickets
    .filter((t) => t.id !== me.id && (t.at < me.at || (t.at === me.at && t.id < me.id)))
    .toSorted((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const same = again ? undefined : ahead.find((t) => t.key === me.key);
  if (same !== undefined) return { kind: "wait same", ahead: same };
  return ahead.length === 0 ? { kind: "run" } : { kind: "wait", ahead };
};

/** The measurement's key: its command line and the contents of the files it names. */
export const measurementKey = (args: readonly string[], files: readonly string[]): string => {
  const hash = createHash("sha256").update(JSON.stringify(args));
  for (const file of files) hash.update(readFileSync(file));
  return hash.digest("hex").slice(0, 16);
};

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

const readJson = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
};

/**
 * Runs [measure] when its turn comes, or shows the result that stands for it. [log] gets the
 * waiting and reuse lines; the result is the run's own or the reused one.
 */
export const queued = async (
  options: {
    readonly key: string;
    readonly what: string;
    readonly again: boolean;
    readonly dir?: string;
    readonly pollMs?: number;
    readonly log: (line: string) => void;
  },
  measure: () => Promise<{ out: string; report: string }>,
): Promise<Done & { reused: boolean }> => {
  const dir = options.dir ?? process.env.WAVE_PERF_QUEUE ?? join(homedir(), ".wave-perf-queue");
  const tickets = join(dir, "tickets");
  const results = join(dir, "done");
  mkdirSync(tickets, { recursive: true });
  mkdirSync(results, { recursive: true });
  const me: Ticket = {
    id: `${Date.now()}-${process.pid}`,
    key: options.key,
    pid: process.pid,
    at: Date.now(),
    what: options.what,
  };
  const mine = join(tickets, `${me.id}.json`);
  writeFileSync(mine, JSON.stringify(me));
  const leave = () => rmSync(mine, { force: true });
  process.once("exit", leave);
  let said = "";
  try {
    for (;;) {
      const live = readdirSync(tickets).flatMap((name) => {
        const file = join(tickets, name);
        const ticket = readJson<Ticket>(file);
        if (ticket === undefined || !alive(ticket.pid)) {
          rmSync(file, { force: true });
          return [];
        }
        return [ticket];
      });
      const doneFile = join(results, `${options.key}.json`);
      const done = existsSync(doneFile) ? readJson<Done>(doneFile) : undefined;
      const step = nextStep(live, me, done, Date.now(), options.again);
      if (step.kind === "reuse") {
        options.log(
          `perf queue: the same measurement finished ${Math.round((Date.now() - step.done.at) / 60_000)} min ago; ` +
            `showing its result (--again measures anew). Results: ${step.done.out}`,
        );
        return { ...step.done, reused: true };
      }
      if (step.kind === "run") {
        const result = await measure();
        const record: Done = { key: options.key, at: Date.now(), ...result };
        writeFileSync(doneFile, JSON.stringify(record));
        return { ...record, reused: false };
      }
      const line =
        step.kind === "wait same"
          ? `perf queue: the same measurement is already queued (pid ${step.ahead.pid}); waiting for its result`
          : `perf queue: ${step.ahead.length} measurement(s) ahead, first: ${step.ahead[0]?.what ?? "?"} (pid ${step.ahead[0]?.pid ?? "?"})`;
      if (line !== said) options.log(line);
      said = line;
      await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 5_000));
    }
  } finally {
    leave();
    process.removeListener("exit", leave);
  }
};
