/**
 * The app log's line for a JS block over 50 ms while a screen is shown
 * (#1350, #1359), naming the work that held the thread: the slice the block
 * ran in, else the named work still running then (begun and not ended, or
 * a free turn's work shortly after its turn), else "startup" before the
 * first screen settled, with the startup step under way (#1434), else none. A screen or section rendering in the
 * block (#1423) names it as "rendering <name>" when it held more of the
 * block than any slice did, and beats running work; a frozen screen shown again without a render
 * (#1490) names it the same way, as "showing <name> again". A block that spans Wave
 * leaving the screen (#1446) is the phone pausing the process, not work: it is
 * written apart, as "JS paused", so no total of blocks counts it. So is the part of a block in which
 * Android suspended the process with the screen still Wave's (#2735); the rest of it is a block. A block is named when it's
 * judged, so a render whose commit is reported after the long task still names it (#1449).
 * Each block is told once (#1432), in a line from `JS_BLOCK_DETAIL_MS` up and in a count below it
 * (#3390), a suspension in it aside: a slice that wrote its own keeps its long task from adding
 * another, however much background work ran before that task was reported or judged. A startup
 * start is "startup <name>" only during startup; one that waited minutes is just <name>.
 * A block none of these names says which kind of work held it (#1531): React rendering or running
 * a render's effects, a timer, a native event or a setImmediate callback (whichever held most of it), a
 * touch, or else work nothing saw (a native module's answer, or garbage collection).
 */
import { timingDuration } from "./timing.ts";

/** A block longer than this, with a screen shown, is a bug to file. */
export const JS_BLOCK_MS = 50;

/**
 * How long slices, works, renders and trips off screen are kept to match a long task against: a
 * long task is reported after its own task, and judged a moment later, while background work
 * keeps running slices meanwhile, so a count of recent spans could lose the one it ran in.
 */
const KEPT_MS = 10_000;

/** At least this many recent spans stay, however old, for a long task as long as a pause. */
const KEPT = 32;

/** At most this many spans stay, however recent. */
const KEPT_MAX = 4096;

/** A block this long gets a line of its own; a shorter one is only counted (`tally`, #3390). */
export const JS_BLOCK_DETAIL_MS = 100;

/** A block that began this soon after a touch was probably felt. */
const NEAR_TOUCH_MS = 1000;
/** A touch JS hears this soon after a block came during it, and waited. */
const TOUCH_HEARD_MS = 50;

/**
 * How long after the first screen settled a startup start's turn still counts as startup's: one
 * that waited longer for quiet frames (the owner kept using Wave) runs as ordinary work.
 */
export const STARTUP_WORK_MS = 60_000;

/**
 * How long after its free turn a work counts as still running when it never says it ended: its
 * awaited reads answer within this, and a later block is no longer its.
 */
export const TURN_WORK_MS = 1000;

/**
 * How long after a block ended JS may still hear that Wave left the screen during it: the app
 * state change waits behind the block, so a block is judged only this long after it's reported.
 */
export const PAUSE_HEARD_MS = 250;

/**
 * A shorter pause isn't one: the watchdog that hears Android suspend the process proves none under
 * this (`FreezeWatchdog.LATE_MS`), and less is the edge of one outside the block.
 */
export const SUSPENSION_HEARD_MS = 2000;

/**
 * How much of the [durationMs] from [from] Android had the process suspended (its app freezer, or
 * the phone asleep), by [pausedMs] (#2735). The rest is JS at work, and stays a block.
 */
export const suspendedMs = (
  from: number,
  durationMs: number,
  pausedMs: JsBlockLogPorts["pausedMs"],
): number => {
  if (durationMs < SUSPENSION_HEARD_MS) return 0;
  const paused = Math.min(durationMs, pausedMs?.(from, from + durationMs) ?? 0);
  return paused < SUSPENSION_HEARD_MS ? 0 : paused;
};

export interface JsBlockLogPorts {
  readonly write: (line: string) => void;
  /** The screen shown, or null while none is (Wave in the background). */
  readonly screen: () => string | null;
  /**
   * Runs [run] [ms] from now. Without it a block is judged as it's reported, so a pause heard
   * after its long task is missed.
   */
  readonly later?: (ms: number, run: () => void) => void;
  /** How long no thread of the process ran between two moments, asked for long blocks alone. */
  readonly pausedMs?: (from: number, to: number) => number;
  /** Counts a block under `JS_BLOCK_DETAIL_MS` instead of a line for it. Without it each writes one. */
  readonly tally?: (block: CountedBlock) => void;
  /** What the owner was doing as the block was reported ("a push", "scroll"), when Wave knows. */
  readonly doing?: () => string | null;
  /** The components that rendered in the last commit of React's [root], or null when it can't say. */
  readonly rendered?: (root: unknown) => string | null;
  /** The screen's pattern, which a counted block is counted under; `screen`'s path without it. */
  readonly place?: () => string;
}

/** A block too short for its own line: only its numbers, its screen and its work are kept. */
export interface CountedBlock {
  readonly durationMs: number;
  readonly screen: string;
  readonly work: string;
  /** It began within a second of a touch, or held one up. */
  readonly nearTouch: boolean;
}

export interface JsBlockLog {
  /** A background slice ran: whose, when it began and how long it held the thread. */
  readonly sliceRan: (name: string, startedAt: number, durationMs: number) => void;
  /**
   * The scheduler gave [name] a free turn at [at]: what runs on it, and its awaited
   * continuations, count as [name]'s work for [forMs] (`TURN_WORK_MS`), or until its next turn.
   * Work that names its continuations itself (as slices) passes 0: only the turn's own task is
   * its, and a render or anything else that follows is not put down to it (#1449).
   */
  readonly turnTaken: (name: string, at: number, forMs?: number) => void;
  /** [name]'s work began at [at]; the returned call says when it ended. */
  readonly workBegan: (name: string, at: number) => (endedAt: number) => void;
  /**
   * A screen or section named [name] rendered from [startedAt] until its commit's layout
   * effects, [durationMs] later (`useRenderCost` in the app). It writes nothing by itself: a
   * span may cover a yield, so only a long task the runtime reports says the thread was held.
   */
  readonly renderRan: (name: string, startedAt: number, durationMs: number) => void;
  /**
   * A frozen or hidden screen named [name] showed again without rendering (#1490): React re-ran
   * its layout effects and the views came back, from [startedAt] for [durationMs]. It names a
   * block as "showing <name> again", weighed as a render is.
   */
  readonly shownAgain: (name: string, startedAt: number, durationMs: number) => void;
  /**
   * Startup reached [name] at [at] (#1434): a block before the first screen settles with no named
   * work says the latest step begun before it ended, as "startup (<name>)".
   */
  readonly startupStep: (name: string, at: number) => void;
  /** The first screen settled at [at]: blocks before it with no named work are startup's. */
  readonly firstSettled: (at: number) => void;
  /** JS heard at [at] that Wave left the screen (the app is no longer active). */
  readonly left: (at: number) => void;
  /** JS heard at [at] that Wave is on screen again. */
  readonly returned: (at: number) => void;
  /** The runtime reported a long task (`PerformanceObserver`'s "longtask"), on the same clock. */
  readonly longTask: (startTime: number, durationMs: number) => void;
  /**
   * The name of the work a startup start ([name]) does when it gets its turn at [at]: "startup
   * <name>" before the first screen settled or within `STARTUP_WORK_MS` after, else [name].
   */
  readonly startupWork: (name: string, at: number) => string;
  /**
   * React committed a render at [at] (its layout effects had run), whatever rendered (#1531). A
   * block nothing named says it rendered: "rendering untimed components", with the components
   * that did when [root]'s last commit is still the block's as the block is reported.
   */
  readonly committed: (at: number, root?: unknown) => void;
  /** React finished running a render's passive effects at [at] (#1531). */
  readonly effectsRan: (at: number) => void;
  /**
   * JS that Wave's named work didn't start ran from [startedAt] for [durationMs] (#1531): a
   * timer's callback, a native event's listeners or an Effect run, named by its kind ("running a
   * timer"). A block nothing named says it, weighed against React's renders and effects.
   */
  readonly entryRan: (name: string, startedAt: number, durationMs: number) => void;
  /** The root view heard a touch begin or end at [at]: its handlers run on the thread (#1531). */
  readonly touched: (at: number) => void;
}

/** A block React committed in, with no timed screen or section rendering, says so (#1531). */
export const UNTIMED_RENDER = "rendering untimed components";
/** A block React ran a render's passive effects in, after the render, says so (#1531). */
export const RENDER_EFFECTS = "running effects after a render";
/** A block a touch began or ended in, with nothing else seen, says so (#1531). */
export const TOUCH = "handling a touch";
/**
 * A block with nothing seen in it at all (#1531): a native module's callback or promise answer
 * that no timer, event or render followed, or the runtime's own garbage collection.
 */
export const UNSEEN_WORK = "unseen work (a native callback or GC)";

/** What a block is put down to with no named work, before the first screen settled. */
const STARTUP = "startup";

// not UI text: the app log's line
export const jsBlockLine = (block: {
  readonly durationMs: number;
  readonly screen: string;
  readonly work: string | null;
  /** How long after the last touch it began, below 0 for one it held up; null with none near. */
  readonly sinceTouchMs?: number | null;
  readonly doing?: string | null;
}): string =>
  `JS blocked ${timingDuration(block.durationMs)} on ${block.screen} by ${block.work ?? UNSEEN_WORK}${
    block.sinceTouchMs == null || block.work === TOUCH
      ? ""
      : block.sinceTouchMs < 0
        ? "; a touch waited for it"
        : `; ${timingDuration(block.sinceTouchMs)} after a touch`
  }${block.doing == null ? "" : `; during ${block.doing}`}`;

// not UI text: the app log's line
export const jsPausedLine = (block: {
  readonly durationMs: number;
  readonly screen: string;
}): string =>
  `JS paused ${timingDuration(block.durationMs)} on ${block.screen} (Wave left the screen meanwhile); not a block`;

// not UI text: the app log's line
const jsSuspendedLine = (block: {
  readonly durationMs: number;
  readonly screen: string;
  readonly work: string | null;
}): string =>
  `JS paused ${timingDuration(block.durationMs)} on ${block.screen} during ${block.work ?? UNSEEN_WORK} (Android suspended Wave meanwhile); not a block`;

interface Span {
  name: string;
  from: number;
  to: number;
  logged: boolean;
}

/**
 * Recent spans in slots that are written over (#3390): noting one costs a few assignments, where a
 * list that drops its oldest moves all the others. A slot is reused once its span ended
 * `KEPT_MS` before the new one began; while it's younger the slots double, to `KEPT_MAX`.
 */
const createSpans = () => {
  const empty = (): Span => ({ name: "", from: 0, to: Number.NEGATIVE_INFINITY, logged: false });
  let slots = Array.from({ length: KEPT }, empty);
  /** The oldest span's slot, which the next one takes. */
  let next = 0;
  return {
    add: (name: string, from: number, to: number, logged = false): Span => {
      if (slots[next]!.to >= from - KEPT_MS && slots.length < KEPT_MAX) {
        const grown = Array.from({ length: slots.length }, empty);
        slots = [...grown, ...slots.slice(next), ...slots.slice(0, next)];
        next = 0;
      }
      const slot = slots[next]!;
      next = (next + 1) % slots.length;
      slot.name = name;
      slot.from = from;
      slot.to = to;
      slot.logged = logged;
      return slot;
    },
    /** The spans that touch [from, to], oldest first. */
    within: (from: number, to: number): Span[] =>
      [...slots.slice(next), ...slots.slice(0, next)].filter((span) => within(span, from, to)),
  };
};

/**
 * Whether [span] touches the block [from, to], ends included, so a slice too short for the clock
 * to time still counts. Every match below uses this one rule.
 */
const within = (span: Span, from: number, to: number): boolean =>
  span.from <= to && span.to >= from;

/** The part of [span] inside [from, to]. */
const overlap = (span: Span, from: number, to: number): number =>
  Math.max(0, Math.min(span.to, to) - Math.max(span.from, from));

/** The latest-begun span of [list] within [from, to]. */
const latestWithin = (list: readonly Span[], from: number, to: number): Span | undefined => {
  let found: Span | undefined;
  for (const span of list)
    if (within(span, from, to) && (found === undefined || span.from >= found.from)) found = span;
  return found;
};

/** The span of [list] that held most of [from, to]; of equal ones, the latest begun. */
const mostWithin = (list: readonly Span[], from: number, to: number): Span | undefined => {
  let found: Span | undefined;
  for (const span of list) {
    if (!within(span, from, to)) continue;
    const part = overlap(span, from, to);
    const best = found === undefined ? -1 : overlap(found, from, to);
    if (part > best || (part === best && span.from >= found!.from)) found = span;
  }
  return found;
};

/**
 * Of the render spans within [from, to], the one to name and how much of the block the renders
 * held: the span that held most of it, or the innermost span inside that one holding at least
 * half as much, so a section that took most of its screen's render names it, a screen spread
 * over its sections names the screen, and a sibling never names it for its smaller share.
 */
const renderWithin = (
  renders: readonly Span[],
  from: number,
  to: number,
): { readonly name: string; readonly held: number } | undefined => {
  const most = mostWithin(renders, from, to);
  if (most === undefined) return undefined;
  const held = overlap(most, from, to);
  let named = most;
  for (const span of renders) {
    if (span === most || !within(span, from, to)) continue;
    if (span.from < most.from || span.to > most.to) continue;
    const part = overlap(span, from, to);
    if (part * 2 >= held && part <= overlap(named, from, to)) named = span;
  }
  return { name: named.name, held };
};

export const createJsBlockLog = ({
  write,
  screen,
  later,
  pausedMs,
  tally,
  doing,
  rendered,
  place,
}: JsBlockLogPorts): JsBlockLog => {
  const slices = createSpans();
  /** Renders by their screen's or section's bare name, and those shown again without one. */
  const renders = createSpans();
  const shown = createSpans();
  const turns = createSpans();
  /** Each work's latest turn, which its next one ends. Its slot may hold another's span by then. */
  const lastTurn = new Map<string, Span>();
  /** Work that says when it ends. */
  const works: Span[] = [];
  const steps: { readonly name: string; readonly at: number }[] = [];
  /** React's commits and effect runs, as points: each held the thread since the work before it. */
  const reactMarks = createSpans();
  const entries = createSpans();
  const touches = createSpans();
  let lastCommit: { at: number; root: unknown } | null = null;
  /** The times Wave was off screen, as JS heard them; the last one open while it still is. */
  const away: Span[] = [];
  let settledAt: number | null = null;
  /**
   * Writes the block [from, from + durationMs] on the screen shown now, once a pause during it
   * would have been heard. Whether a screen was shown is known at once; the work that held it
   * ([work], or no line when it says false) is asked then too, so what JS heard meanwhile, a
   * render's commit or a slice, counts.
   */
  const log = (from: number, durationMs: number, work: () => string | null | false): boolean => {
    const on = screen();
    if (on === null) return false;
    const during = doing?.() ?? null;
    const counted = tally === undefined ? on : (place?.() ?? on);
    const judge = () => {
      const named = work();
      if (named === false) return;
      const to = from + durationMs;
      const pausedMeanwhile = away.some((span) => within(span, from, to + PAUSE_HEARD_MS));
      if (pausedMeanwhile) {
        write(jsPausedLine({ durationMs, screen: on }));
        return;
      }
      const suspended = suspendedMs(from, durationMs, pausedMs);
      const block = { screen: on, work: named };
      if (suspended > 0) write(jsSuspendedLine({ ...block, durationMs: suspended }));
      const worked = durationMs - suspended;
      if (worked <= JS_BLOCK_MS) return;
      const touchedAt = touches.within(from - NEAR_TOUCH_MS, to + TOUCH_HEARD_MS).at(-1)?.from;
      const sinceTouchMs = touchedAt === undefined ? null : from - touchedAt;
      if (tally !== undefined && worked < JS_BLOCK_DETAIL_MS)
        tally({
          durationMs: worked,
          screen: counted,
          work: named ?? UNSEEN_WORK,
          nearTouch: sinceTouchMs !== null,
        });
      else write(jsBlockLine({ ...block, durationMs: worked, sinceTouchMs, doing: during }));
    };
    if (later === undefined) judge();
    else later(PAUSE_HEARD_MS, judge);
    return true;
  };
  /**
   * Adds [span], dropping the spans that ended `KEPT_MS` before it began beyond the `KEPT` latest.
   * They go from the front as they age; a work still running there holds the rest back until the
   * list is full, when stale spans go from anywhere, and then the oldest.
   */
  const keep = (list: Span[], span: Span): void => {
    list.push(span);
    const stale = (old: Span) => old.to < span.from - KEPT_MS;
    let drop = 0;
    while (list.length - drop > KEPT && stale(list[drop]!)) drop++;
    if (drop > 0) list.splice(0, drop);
    if (list.length <= KEPT_MAX) return;
    let excess = list.length - KEPT;
    let at = 0;
    for (const old of list) {
      if (excess > 0 && stale(old)) excess--;
      else list[at++] = old;
    }
    list.length = at;
    if (list.length > KEPT_MAX) list.splice(0, list.length - KEPT_MAX);
  };
  /** Startup's name for a block ending at [end]: with the latest step begun before it. */
  const startup = (end: number): string => {
    let step: string | undefined;
    for (const { name, at } of steps) if (at < end) step = name;
    return step === undefined ? STARTUP : `${STARTUP} (${step})`;
  };
  /**
   * What kind of work held [from, to] when nothing named did (#1531). React says only when a
   * commit or an effect run ended, so each holds the block from the latest such end before it
   * (or the block's start) until its own.
   */
  const kindWithin = (from: number, to: number): string => {
    const marks = reactMarks.within(from, to).sort((a, b) => a.from - b.from);
    const entered = entries.within(from, to);
    const spans: Span[] = [...entered];
    let since = from;
    for (const mark of marks) {
      const at = mark.from;
      // A render committed inside an entry's own call (a `flushSync`) is that entry's work.
      if (!entered.some((entry) => entry.from < at && at < entry.to)) {
        for (const entry of entered) if (entry.to <= at && entry.to > since) since = entry.to;
        spans.push({ name: mark.name, from: since, to: at, logged: false });
      }
      since = Math.max(since, at);
    }
    return (
      mostWithin(spans, from, to)?.name ??
      (touches.within(from, to).length > 0 ? TOUCH : UNSEEN_WORK)
    );
  };
  return {
    sliceRan: (name, startedAt, durationMs) => {
      const logged = durationMs > JS_BLOCK_MS && log(startedAt, durationMs, () => name);
      slices.add(name, startedAt, startedAt + durationMs, logged);
    },
    turnTaken: (name, at, forMs = TURN_WORK_MS) => {
      // The same work's previous turn ended where this one begins.
      const last = lastTurn.get(name);
      if (last !== undefined && last.name === name && last.to > at) last.to = at;
      for (const work of works) if (work.name === name && work.to > at) work.to = at;
      lastTurn.set(name, turns.add(name, at, at + forMs));
    },
    workBegan: (name, at) => {
      const work: Span = { name, from: at, to: Number.POSITIVE_INFINITY, logged: false };
      keep(works, work);
      return (endedAt) => {
        work.to = endedAt;
      };
    },
    renderRan: (name, startedAt, durationMs) => {
      renders.add(name, startedAt, startedAt + durationMs);
    },
    shownAgain: (name, startedAt, durationMs) => {
      shown.add(name, startedAt, startedAt + durationMs);
    },
    startupStep: (name, at) => {
      if (settledAt === null && steps.length < KEPT) steps.push({ name, at });
    },
    firstSettled: (at) => {
      settledAt ??= at;
    },
    left: (at) => {
      if (away.at(-1)?.to !== Number.POSITIVE_INFINITY)
        keep(away, { name: "away", from: at, to: Number.POSITIVE_INFINITY, logged: false });
    },
    returned: (at) => {
      const last = away.at(-1);
      if (last?.to === Number.POSITIVE_INFINITY) last.to = at;
    },
    committed: (at, root) => {
      reactMarks.add(UNTIMED_RENDER, at, at);
      if (root === undefined) return;
      lastCommit ??= { at, root };
      lastCommit.at = at;
      lastCommit.root = root;
    },
    entryRan: (name, startedAt, durationMs) => {
      entries.add(name, startedAt, startedAt + durationMs);
    },
    touched: (at) => {
      touches.add(TOUCH, at, at);
    },
    effectsRan: (at) => {
      reactMarks.add(RENDER_EFFECTS, at, at);
    },
    startupWork: (name, at) =>
      settledAt === null || at - settledAt <= STARTUP_WORK_MS ? `${STARTUP} ${name}` : name,
    longTask: (startTime, durationMs) => {
      if (durationMs <= JS_BLOCK_MS) return;
      const end = startTime + durationMs;
      // The tree still holds what the block's last commit rendered only until the next one.
      const components =
        durationMs >= JS_BLOCK_DETAIL_MS &&
        lastCommit !== null &&
        lastCommit.at >= startTime &&
        lastCommit.at <= end
          ? (rendered?.(lastCommit.root) ?? null)
          : null;
      log(startTime, durationMs, () => {
        // A slice inside the task beats the work running around it: the one that held most of it.
        const slice = mostWithin(slices.within(startTime, end), startTime, end);
        if (slice?.logged === true) return false;
        const render = renderWithin(
          [
            ...renders
              .within(startTime, end)
              .map((span) => ({ ...span, name: `rendering ${span.name}` })),
            ...shown
              .within(startTime, end)
              .map((span) => ({ ...span, name: `showing ${span.name} again` })),
          ],
          startTime,
          end,
        );
        const rendering =
          render !== undefined &&
          (slice === undefined || render.held > overlap(slice, startTime, end))
            ? render.name
            : undefined;
        const kind = (): string => {
          const held = kindWithin(startTime, end);
          return held === UNTIMED_RENDER && components !== null ? `${held}: ${components}` : held;
        };
        return (
          rendering ??
          slice?.name ??
          latestWithin([...turns.within(startTime, end), ...works], startTime, end)?.name ??
          (settledAt === null || startTime < settledAt ? startup(end) : null) ??
          kind()
        );
      });
    },
  };
};
