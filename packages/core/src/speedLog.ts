/**
 * What keeps the app log's speed lines cheap (#3390): numbers counted in memory and written as
 * one line per kind when Wave leaves the screen, and a budget of detail lines whose excess is
 * counted, never lost unseen. Times are ms; labels name work and screens, never music.
 */
import { timingDuration } from "./timing.ts";

/** How many labels a tally keeps apart; what comes past them counts together. */
const TALLY_LABELS = 64;
/** How many labels a tally's line names, those that took longest. */
const TALLY_NAMED = 12;
/** What a tally calls the labels it doesn't name. */
const OTHERS = "others";

interface Tallied {
  count: number;
  ms: number;
  longest: number;
  marked: number;
}

export interface Tally {
  /** One more [label], which took [ms]; [marked] counts it in the line's second number too. */
  readonly add: (label: string, ms: number, marked?: boolean) => void;
  /** The line for what was added since the last one, or null for nothing; starts over. */
  readonly take: (since: string) => string | null;
}

const tallied = (): Tallied => ({ count: 0, ms: 0, longest: 0, marked: 0 });
const addTo = (to: Tallied, from: Tallied): void => {
  to.count += from.count;
  to.ms += from.ms;
  to.longest = Math.max(to.longest, from.longest);
  to.marked += from.marked;
};

/**
 * Counts [title] by label in a bounded map. Its line: "Short JS blocks since 14:02: 41 in 2.9 s
 * (23 soon after a touch); rendering SongList on /songs 12 in 860 ms, longest 96 ms (7 soon after
 * a touch); …", longest in all first. [mark] is what a marked one is called.
 */
// not UI text: the app log's line
export const createTally = (title: string, mark = ""): Tally => {
  const labels = new Map<string, Tallied>();
  const numbers = ({ count, ms, marked }: Tallied): string =>
    `${count} in ${timingDuration(ms)}${marked > 0 ? ` (${marked} ${mark})` : ""}`;
  return {
    add: (label, ms, marked = false) => {
      let found = labels.get(label);
      if (found === undefined) {
        const name = labels.size < TALLY_LABELS ? label : OTHERS;
        found = labels.get(name);
        if (found === undefined) labels.set(name, (found = tallied()));
      }
      found.count++;
      found.ms += ms;
      if (ms > found.longest) found.longest = ms;
      if (marked) found.marked++;
    },
    take: (since) => {
      if (labels.size === 0) return null;
      const all = tallied();
      const rest = tallied();
      const overflow = labels.get(OTHERS);
      labels.delete(OTHERS);
      if (overflow !== undefined) addTo(rest, overflow);
      const sorted = [...labels].sort(([, a], [, b]) => b.ms - a.ms);
      labels.clear();
      for (const [, one] of sorted.slice(TALLY_NAMED)) addTo(rest, one);
      const named = sorted.slice(0, TALLY_NAMED);
      if (rest.count > 0) named.push([OTHERS, rest]);
      for (const [, one] of named) addTo(all, one);
      return [
        `${title} since ${since}: ${numbers(all)}`,
        ...named.map(([label, one]) => {
          const { count, ms, longest, marked } = one;
          return `${label} ${count} in ${timingDuration(ms)}${count > 1 ? `, longest ${timingDuration(longest)}` : ""}${marked > 0 ? ` (${marked} ${mark})` : ""}`;
        }),
      ].join("; ");
    },
  };
};

/** Detail lines a minute may hold, and at once after a quiet one. */
const SPEED_LINES_A_MINUTE = 20;

export interface LineBudget {
  /** Whether a line of [kind] may be written now; one that may not is counted. */
  readonly allows: (kind: string) => boolean;
  /** "Speed lines dropped since 14:02: 12 (JS block 9, library read 3)", or null; starts over. */
  readonly take: (since: string) => string | null;
}

/** A budget of [perMinute] lines, refilled evenly as [now] goes on. */
// not UI text: the app log's line
export const createLineBudget = (
  now: () => number,
  perMinute = SPEED_LINES_A_MINUTE,
): LineBudget => {
  let left = perMinute;
  let filledAt = now();
  const dropped = new Map<string, number>();
  return {
    allows: (kind) => {
      const at = now();
      left = Math.min(perMinute, left + (Math.max(0, at - filledAt) * perMinute) / 60_000);
      filledAt = at;
      if (left >= 1) {
        left--;
        return true;
      }
      dropped.set(kind, (dropped.get(kind) ?? 0) + 1);
      return false;
    },
    take: (since) => {
      if (dropped.size === 0) return null;
      const kinds = [...dropped].sort(([, a], [, b]) => b - a);
      dropped.clear();
      const total = kinds.reduce((sum, [, count]) => sum + count, 0);
      return `Speed lines dropped since ${since}: ${total} (${kinds.map(([kind, count]) => `${kind} ${count}`).join(", ")})`;
    },
  };
};

/** What the owner does to hear something else, or nothing. */
export type SoundAsk = "play" | "pause" | "skip" | "songTap";

const ASK_NAMES: Readonly<Record<SoundAsk, string>> = {
  play: "play",
  pause: "pause",
  skip: "skip",
  songTap: "song tap",
};

/** Past this from the tap, sound that hadn't followed gets a line of its own. */
const SLOW_SOUND_MS = 1000;
/** A tap nothing answered by then is counted as unheard. */
const SOUND_WAIT_MS = 15_000;
/** How many waits of a kind are kept for its median and p90; later ones write over the oldest. */
const SOUND_SAMPLES = 64;

/** What the player reports that a wait needs. */
export interface SoundState {
  readonly isPlaying: boolean;
  readonly playWhenReady: boolean;
  readonly itemId: string | null;
  /** Whether that song streams, rather than plays from a file. */
  readonly streamed: () => boolean;
}

export interface SoundWaits {
  /** The owner asked for [ask] at [at]; a wait still open is replaced and not counted. */
  readonly asked: (ask: SoundAsk, at: number) => void;
  /** The player reported [state]. */
  readonly reported: (state: SoundState) => void;
  /**
   * "Tap to sound since 14:02: play from a file 9, median 80 ms p90 210 ms; …; unheard 1", or null.
   */
  readonly take: (since: string) => string | null;
}

/**
 * Times each play, pause, skip and song tap until the player reports what it asked for: playing
 * (another song, for a skip or a song tap) or paused. The player's word is the last thing Wave
 * hears before the phone's own audio delay. Asking and answering add numbers; only a slow one
 * makes a line.
 */
// not UI text: the app log's line
export const createSoundWaits = (ports: {
  readonly now: () => number;
  readonly write: (line: string) => void;
}): SoundWaits => {
  let current: SoundState = {
    isPlaying: false,
    playWhenReady: false,
    itemId: null,
    streamed: () => false,
  };
  let wait: { ask: SoundAsk; at: number; from: string | null } | null = null;
  const samples = new Map<string, { readonly ms: number[]; count: number }>();
  let unheard = 0;
  const expire = (): void => {
    if (wait === null || ports.now() - wait.at < SOUND_WAIT_MS) return;
    wait = null;
    unheard++;
  };
  return {
    asked: (ask, at) => {
      expire();
      wait = { ask, at, from: current.itemId };
    },
    reported: (state) => {
      current = state;
      expire();
      if (wait === null) return;
      const { ask, at, from } = wait;
      const moved = ask === "skip" || ask === "songTap";
      if (moved && state.itemId === from) return;
      // Skipping while paused changes the song and plays nothing: there's no sound to wait for.
      if (ask === "skip" && !state.playWhenReady) {
        wait = null;
        return;
      }
      if (ask === "pause" ? state.isPlaying : !state.isPlaying) return;
      wait = null;
      const ms = Math.max(0, ports.now() - at);
      const name = `${ASK_NAMES[ask]}${ask === "pause" ? "" : state.streamed() ? ", streamed" : ", from a file"}`;
      let kept = samples.get(name);
      if (kept === undefined) samples.set(name, (kept = { ms: [], count: 0 }));
      kept.ms[kept.count++ % SOUND_SAMPLES] = ms;
      if (ms > SLOW_SOUND_MS)
        ports.write(
          `Slow sound: ${name}, ${timingDuration(ms)} from the tap to ${ask === "pause" ? "silence" : "playing"}`,
        );
    },
    take: (since) => {
      expire();
      const parts = [...samples].map(([name, { ms, count }]) => {
        const sorted = [...ms].sort((a, b) => a - b);
        const at = (share: number) => sorted[Math.ceil(sorted.length * share) - 1]!;
        return `${name} ${count}: median ${timingDuration(at(0.5))} p90 ${timingDuration(at(0.9))}`;
      });
      if (unheard > 0) parts.push(`unheard ${unheard}`);
      samples.clear();
      unheard = 0;
      return parts.length === 0 ? null : `Tap to sound since ${since}: ${parts.join("; ")}`;
    },
  };
};

export interface BackgroundRuns {
  /** [name] ran once; [changed] says whether it changed anything Wave keeps. */
  readonly ran: (name: string, changed: boolean) => void;
  /** "Background jobs since 14:02: scan 12 runs, 1 changed something; …", or null; starts over. */
  readonly take: (since: string) => string | null;
}

/** Counts background jobs' runs, and those that changed something. */
// not UI text: the app log's line
export const createBackgroundRuns = (): BackgroundRuns => {
  const jobs = new Map<string, { runs: number; changed: number }>();
  return {
    ran: (name, changed) => {
      let job = jobs.get(name);
      if (job === undefined) jobs.set(name, (job = { runs: 0, changed: 0 }));
      job.runs++;
      if (changed) job.changed++;
    },
    take: (since) => {
      if (jobs.size === 0) return null;
      const parts = [...jobs]
        .sort(([, a], [, b]) => b.runs - a.runs)
        .map(
          ([name, { runs, changed }]) =>
            `${name} ${runs} ${runs === 1 ? "run" : "runs"}, ${changed} changed something`,
        );
      jobs.clear();
      return `Background jobs since ${since}: ${parts.join("; ")}`;
    },
  };
};
