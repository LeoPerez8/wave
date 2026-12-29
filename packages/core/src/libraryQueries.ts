/**
 * Shared Library queries: what changed in the Library, which queries that
 * reaches, and one registry that reads each query once for every screen
 * showing it, pauses the ones only hidden screens show, and keeps a bounded
 * number of results nobody shows for a quick return.
 */

import { keepSame } from "./keepSame.ts";

/** The kinds of Library data a change can touch, and a query can read. */
export type LibraryDataKind =
  /** Tracks, and what's derived from them: albums, artists, genres, counts, missing songs. */
  | "tracks"
  /** Sound profiles shared by Library recordings and streamed videos. */
  | "sound"
  /** Music folders and excluded folders. */
  | "folders"
  /** Stars. */
  | "favorites"
  /** Playlists and their entries. */
  | "playlists"
  /** The play history. */
  | "plays"
  /** When songs without a file came out: the dates the owner types and the lookup's answers. */
  | "releaseDates"
  /** The YT Music songs streamed (not play history: Home's mixes read them). */
  | "streamed";

/**
 * What changed in the Library. Every write that other screens should see
 * announces one (the app's `publishLibraryChange`).
 */
export interface LibraryChange {
  readonly kind: LibraryDataKind;
  /**
   * The items changed, when the writer knows them: track ids for `tracks`,
   * `favorites` and `plays`, playlist ids for `playlists`. Absent: any of them.
   */
  readonly ids?: readonly number[];
  /**
   * One of a stream of changes that only add to or update what screens show
   * (scan batches, an import filling a playlist, plays): screens in sight
   * take several at once, at most one read per `throttleMs`, and hidden ones
   * wait until they're shown again.
   *
   * Absent: an edit that may remove or alter items (deleted songs, a tag
   * edit, a scan's end dropping gone files, a star, a playlist edit). Every
   * screen showing a query it reaches re-reads at once, hidden ones too, so
   * none shows a removed item when it comes back.
   */
  readonly burst?: boolean;
  /**
   * A scan's batch: it saves the tracks [ids] and moves no playlist entry onto
   * them, so a query that says which tracks it holds (`holdsTrack`) can stay
   * as it is when it holds none of them. A download landing isn't one: a
   * song it lands can take over entries.
   */
  readonly scanned?: boolean;
  /**
   * `plays` written of streamed songs only (#1588): no Library song's plays, so what sums
   * those (their totals, recording keys and credits) stays as it is.
   */
  readonly streamedOnly?: boolean;
  /**
   * `plays` that left Listening History or came back to it (#2673): what was learned from the
   * history is out of date. Removed or undone here, it says which, and a list of plays takes out
   * or puts back these alone; `any` when the Wave account brought them. Absent: none did.
   */
  readonly edited?: PlaysEdit | "any";
}

/** Plays that left the history (`removed`) or came back to it, by their ids in it. */
export interface PlaysEdit {
  readonly removed: boolean;
  readonly plays: readonly number[];
}

/**
 * What a query reads, per kind: `true` for any item of that kind, or the ids
 * it reads (a playlist screen reads its playlist). Kinds left out don't
 * concern it.
 */
export type LibraryReads = { readonly [K in LibraryDataKind]?: true | readonly number[] };

/** Whether [change] can change what a query reading [reads] returns. */
export const libraryChangeAffects = (reads: LibraryReads, change: LibraryChange): boolean => {
  const read = reads[change.kind];
  if (read === undefined) return false;
  if (read === true || change.ids === undefined) return true;
  return change.ids.some((id) => read.includes(id));
};

/**
 * Whether a kept query no screen in sight shows lets [change] wait (#1489):
 * a play's burst moves a total by one play, and reading the totals again
 * while the owner looks at another screen (the playlist they started it
 * from) costs that screen's JS turns several times per song. The query
 * catches up at once when a screen showing it comes into sight, or at the
 * kept pace once Wave leaves the screen (`away`). Edits never wait. So does a
 * release date the lookup finds, one of thousands in a row.
 */
export const waitsForSight = (change: LibraryChange): boolean =>
  change.burst === true && (change.kind === "plays" || change.kind === "releaseDates");

/** How the registry paces reads and how much it keeps that nobody shows. */
export interface LibraryQueryLimits {
  /** A query re-reads for `burst` changes at most this often. */
  readonly throttleMs: number;
  /** A result nobody shows is kept this long for a screen that comes back to it. */
  readonly retainMs: number;
  /** At most this many results nobody shows are kept; the least recently shown go first. */
  readonly maxRetained: number;
  /**
   * A kept query (`keep`) no screen in sight shows re-reads for bursts at most
   * this often, so the next screen to open it draws data at most this old.
   * Plays are the exception (`waitsForSight`).
   */
  readonly keptThrottleMs: number;
}

export const LIBRARY_QUERY_LIMITS: LibraryQueryLimits = {
  throttleMs: 1500,
  retainMs: 30_000,
  maxRetained: 8,
  keptThrottleMs: 10_000,
};

/** The wait per row of `longListBurstPace` (ms): a chosen figure, no phone run has measured it. */
const BURST_PACE_MS_PER_ROW = 4;

/**
 * How long bursts leave a list of [rows] entries alone after a read (ms): showing
 * it again costs per row, and a phone showing thousands of rows takes longer
 * than `throttleMs` to, so reads would follow each other with nothing in between.
 */
export const longListBurstPace = (rows: number): number => rows * BURST_PACE_MS_PER_ROW;

/** What a query says about its own results, so changes can cost it less. */
export interface LibraryQueryTraits<V> {
  /** Whether this query's [value] holds the track [trackId], for a scan's batch (`scanned`). */
  holdsTrack?(value: V, trackId: number): boolean;
  /**
   * How long bursts leave the query alone after a read gave [value] (ms): a long
   * result costs far more to show than `throttleMs` leaves between reads. Below
   * `throttleMs` it changes nothing. Edits don't wait for it.
   */
  burstPace?(value: V): number;
  /**
   * A short result of plain data (Home's lists): a read that finds the same keeps the last result,
   * so nothing showing it renders again, and one that finds a change keeps what didn't
   * (`keepSame`). A play going on announces itself every few seconds and rarely changes a list.
   */
  readonly keepsSame?: boolean;
}

/** How a read ended: its result, or a failure (the last result stands). */
export type LibraryQueryOutcome<V> =
  { readonly ok: true; readonly value: V } | { readonly ok: false };

/** A query's result, boxed so a result that is itself `undefined` still reads as one. */
export interface LibraryQueryResult<V> {
  readonly value: V;
}

/** First-read feedback. A last good result stays ready during refresh or failure. */
export type LibraryQueryState = "loading" | "error" | "ready";

/** One screen (or component) showing a query. */
export interface LibraryQueryConsumer {
  /** The screen came into sight: a result it missed while hidden reaches it now. */
  readonly show: () => void;
  /** The screen went out of sight (another tab, a pushed screen, Now Playing over it). */
  readonly hide: () => void;
  /** The screen no longer shows the query. Call once. */
  readonly detach: () => void;
}

/** What the registry did so far, for the perf build's flushes. */
export interface LibraryQueryStats {
  /** Queries with a consumer or a kept result. */
  readonly entries: number;
  /** Of those, kept results nobody shows. */
  readonly retained: number;
  readonly consumers: number;
  /** Reads started. */
  readonly reads: number;
  /** Consumers that started from a current result, or joined a read under way, instead of reading. */
  readonly shared: number;
  /** Changes that reached a query only hidden screens show, which waited for one to come back. */
  readonly paused: number;
  /** Results dropped because an edit landed while they were read. */
  readonly discarded: number;
  /** Kept results dropped: changed, too old, or over `maxRetained`. */
  readonly evicted: number;
  /** Queries held ready for screens (`keep`), shown or not. */
  readonly kept: number;
}

export interface LibraryQueries<V> {
  /**
   * Starts showing query [key], which reads [reads]. Queries are identified by
   * [key] alone: the same key must always read the same thing. [onChange] is
   * called when the result changes (while hidden, once it's shown again).
   */
  readonly attach: (
    key: string,
    reads: LibraryReads,
    options: LibraryQueryTraits<V> & {
      readonly visible: boolean;
      readonly onChange: () => void;
      readonly onStateChange?: () => void;
    },
  ) => LibraryQueryConsumer;
  /**
   * Holds query [key], which reads [reads], ready for the screens that will
   * show it (#1352): it is read now, kept however long nobody shows it, and
   * read again when a change reaches it (an edit at once, bursts at most every
   * `keptThrottleMs` while no screen in sight shows it), so a screen opening
   * it starts from a current result and reads nothing. A play's burst waits
   * for a screen in sight, which reads it at once, or for `away`
   * (`waitsForSight`). Returns the release:
   * once every keep is released it is retained as any result nobody shows.
   */
  readonly keep: (key: string, reads: LibraryReads, traits?: LibraryQueryTraits<V>) => () => void;
  /**
   * Wave left the screen ([away] true: the home screen, another app, the
   * screen off) or came back. On leaving, kept queries that are already stale
   * from changes waiting for sight (`waitsForSight`) catch up at most once;
   * further plays while Wave stays away wait until a screen showing them comes
   * into sight (or Wave leaves again).
   */
  readonly away: (away: boolean) => void;
  /** The query's current result, or undefined before its first read. The same box until it changes. */
  readonly current: (key: string) => LibraryQueryResult<V> | undefined;
  readonly state: (key: string) => LibraryQueryState;
  /** Whether a screen in sight shows [key]'s query right now. */
  readonly inSight: (key: string) => boolean;
  /** Retries only a failed first read, sharing an existing attempt and asking no other query. */
  readonly retry: (key: string) => void;
  /** Something in the Library changed: the queries it reaches re-read, now or when shown. */
  readonly change: (change: LibraryChange) => void;
  readonly stats: () => LibraryQueryStats;
}

interface ConsumerState {
  visible: boolean;
  /** The result this consumer was last told of. */
  seen: LibraryQueryResult<unknown> | undefined;
  readonly onChange: () => void;
  seenState: LibraryQueryState;
  readonly onStateChange: (() => void) | undefined;
}

interface Entry<V> {
  readonly key: string;
  readonly reads: LibraryReads;
  readonly traits: LibraryQueryTraits<V>;
  readonly consumers: Set<ConsumerState>;
  /** How many keeps hold it ready (`keep`). */
  keepers: number;
  result: LibraryQueryResult<V> | undefined;
  failed: boolean;
  /** A change reached the query since its last read started. */
  stale: boolean;
  /** Every change since its last read started waits for sight (`waitsForSight`). */
  waits: boolean;
  /** Allowed one catch-up read for waited-out plays after Wave left the screen (`away(true)`). */
  awayCatchUp: boolean;
  /** The pending re-read shouldn't wait for the throttle (an edit, a screen coming back). */
  urgent: boolean;
  /** The read under way (its number), or null. */
  reading: number | null;
  /** The read under way is for an edit (or a first read, or a return): hidden consumers hear of it. */
  forEdit: boolean;
  /** An edit landed while the read under way was reading: its result is out of date. */
  outdated: boolean;
  /** When the last read started. */
  readAt: number;
  /** When the last read ended; what its result sets for the next burst is counted from here. */
  settledAt: number;
  /** The throttle's wait, or null. */
  cancelWait: (() => void) | null;
  /** When the last consumer left (for retention). */
  releasedAt: number;
  /** The retention timer of a result nobody shows, or null. */
  cancelExpiry: (() => void) | null;
}

/**
 * The registry of shared Library queries. It keeps one entry per query key:
 * - consumers of a key share its result and its reads: one read at a time,
 *   later consumers start from the current result;
 * - a change re-reads only the queries whose reads it reaches; an edit at
 *   once, a burst (scan batches, plays) at most once per `throttleMs`;
 * - a query only hidden consumers show doesn't re-read for bursts, and its
 *   hidden consumers aren't told of burst results; it catches up once, at
 *   once, when one is shown again. Edits re-read it even hidden, so no screen
 *   comes back showing a removed item. A first read happens even hidden, so
 *   a warmed screen has its content. Queries in sight read first;
 * - a kept query (`keep`) re-reads for bursts even hidden, at the kept pace,
 *   except plays, which wait until a screen showing it is in sight or Wave
 *   is away (`waitsForSight`);
 * - a result an edit made out of date while it was read is dropped, and the
 *   query reads again;
 * - with no consumer left, a current result is kept for `retainMs`, at most
 *   `maxRetained` of them, and dropped as soon as a change reaches it.
 */
export const createLibraryQueries = <V>(options: {
  readonly now: () => number;
  /** Calls [run] in [ms]; returns how to cancel it. */
  readonly schedule: (ms: number, run: () => void) => () => void;
  /** Starts reading query [key]; [settle] must be called once with how it ended. */
  readonly read: (key: string, settle: (outcome: LibraryQueryOutcome<V>) => void) => void;
  /** Query [key] is gone (no consumer, no kept result): what the app holds for it can go. */
  readonly dropped?: (key: string) => void;
  readonly limits?: Partial<LibraryQueryLimits>;
}): LibraryQueries<V> => {
  const { now, schedule, read } = options;
  const limits: LibraryQueryLimits = { ...LIBRARY_QUERY_LIMITS, ...options.limits };
  const entries = new Map<string, Entry<V>>();
  let nextRead = 0;
  let isAway = false;
  const counts = { reads: 0, shared: 0, paused: 0, discarded: 0, evicted: 0 };

  const stateOf = (entry: Entry<V>): LibraryQueryState =>
    entry.result !== undefined ? "ready" : entry.failed ? "error" : "loading";

  const tellState = (entry: Entry<V>): void => {
    const state = stateOf(entry);
    for (const consumer of entry.consumers) {
      if (consumer.seenState === state) continue;
      consumer.seenState = state;
      consumer.onStateChange?.();
    }
  };

  /**
   * Tells [entry]'s consumers of its new result. A hidden one hears of its
   * first result (a warmed tab renders it ahead) and, with [everyone], of an
   * edit's; of a burst's only once it's shown again.
   */
  const tell = (entry: Entry<V>, everyone: boolean): void => {
    for (const consumer of entry.consumers) {
      if (consumer.seen === entry.result) continue;
      if (!consumer.visible && !everyone && consumer.seen !== undefined) continue;
      consumer.seen = entry.result;
      consumer.onChange();
    }
  };

  const inSight = (entry: Entry<V>): boolean => {
    for (const consumer of entry.consumers) if (consumer.visible) return true;
    return false;
  };

  const drop = (entry: Entry<V>): void => {
    entry.cancelWait?.();
    entry.cancelWait = null;
    entry.cancelExpiry?.();
    entry.cancelExpiry = null;
    entries.delete(entry.key);
    options.dropped?.(entry.key);
  };

  /** Drops kept results nobody shows past `maxRetained`, the least recently shown first. */
  const trimRetained = (): void => {
    const retained = [...entries.values()].filter(
      (entry) => entry.consumers.size === 0 && entry.keepers === 0,
    );
    retained.sort((a, b) => a.releasedAt - b.releasedAt);
    for (const entry of retained.slice(0, Math.max(0, retained.length - limits.maxRetained))) {
      drop(entry);
      counts.evicted++;
    }
  };

  /** [entry]'s last consumer left: keep its result a while if it is current, else drop it. */
  const release = (entry: Entry<V>): void => {
    if (entry.result === undefined || entry.stale || entry.reading !== null) {
      drop(entry);
      return;
    }
    entry.cancelWait?.();
    entry.cancelWait = null;
    entry.releasedAt = now();
    entry.cancelExpiry = schedule(limits.retainMs, () => {
      entry.cancelExpiry = null;
      if (entry.consumers.size > 0) return;
      drop(entry);
      counts.evicted++;
    });
    trimRetained();
  };

  /** A change reached [entry]: it re-reads, at once when [edit]; [waits] as `waitsForSight` says. */
  const invalidate = (entry: Entry<V>, edit: boolean, waits = false): void => {
    entry.waits = waits && (entry.waits || !entry.stale);
    entry.stale = true;
    if (edit) {
      entry.urgent = true;
      if (entry.reading !== null) entry.outdated = true;
    }
  };

  const startRead = (entry: Entry<V>): void => {
    const number = nextRead++;
    counts.reads++;
    entry.reading = number;
    entry.forEdit = entry.urgent;
    entry.outdated = false;
    entry.stale = false;
    entry.waits = false;
    entry.awayCatchUp = false;
    entry.urgent = false;
    entry.readAt = now();
    entry.failed = false;
    tellState(entry);
    read(entry.key, (outcome) => settle(entry, number, outcome));
  };

  const settle = (entry: Entry<V>, number: number, outcome: LibraryQueryOutcome<V>): void => {
    if (entry.reading !== number) return;
    entry.reading = null;
    entry.settledAt = now();
    if (entries.get(entry.key) !== entry) return;
    if (entry.outdated) counts.discarded++;
    else {
      entry.failed = !outcome.ok;
      if (outcome.ok) {
        const last = entry.result;
        const value =
          last !== undefined && entry.traits.keepsSame === true
            ? keepSame(last.value, outcome.value)
            : outcome.value;
        if (last === undefined || entry.traits.keepsSame !== true || value !== last.value)
          entry.result = { value };
        tell(entry, entry.forEdit);
      }
      tellState(entry);
    }
    plan(entry);
  };

  /** When bursts may next re-read [entry]. */
  const burstReadAt = (entry: Entry<V>): number => {
    const throttled = entry.readAt + (inSight(entry) ? limits.throttleMs : limits.keptThrottleMs);
    if (entry.traits.burstPace === undefined || entry.result === undefined) return throttled;
    return Math.max(throttled, entry.settledAt + entry.traits.burstPace(entry.result.value));
  };

  /** Whether [change] is a scan's batch of tracks [entry]'s current result doesn't hold. */
  const scanMissesResult = (entry: Entry<V>, change: LibraryChange): boolean => {
    const { traits, result } = entry;
    if (change.scanned !== true || change.ids === undefined) return false;
    if (traits.holdsTrack === undefined || result === undefined || entry.reading !== null) {
      return false;
    }
    return !change.ids.some((id) => traits.holdsTrack?.(result.value, id));
  };

  /** Starts, schedules or leaves the entry's next read, as its state asks. */
  const plan = (entry: Entry<V>): void => {
    if (entry.reading !== null) return;
    if (!entry.stale) return;
    // Paused: bursts wait while only hidden screens show it. Edits and its first read don't.
    // A kept one keeps reading, at the kept pace (`burstReadAt`), but plays wait for sight
    // (`waitsForSight`), catching up at most once when Wave leaves the screen (`awayCatchUp`).
    if (
      entry.result !== undefined &&
      !entry.urgent &&
      ((isAway && entry.waits) || !inSight(entry)) &&
      (entry.keepers === 0 || (entry.waits && !entry.awayCatchUp))
    )
      return;
    const wait = entry.urgent || entry.result === undefined ? 0 : burstReadAt(entry) - now();
    if (wait > 0) {
      entry.cancelWait ??= schedule(wait, () => {
        entry.cancelWait = null;
        plan(entry);
      });
      return;
    }
    entry.cancelWait?.();
    entry.cancelWait = null;
    startRead(entry);
  };

  const newEntry = (key: string, reads: LibraryReads, traits: LibraryQueryTraits<V>): Entry<V> => ({
    key,
    reads,
    traits,
    consumers: new Set(),
    keepers: 0,
    result: undefined,
    failed: false,
    stale: true,
    waits: false,
    awayCatchUp: false,
    urgent: true,
    reading: null,
    forEdit: false,
    outdated: false,
    readAt: 0,
    settledAt: 0,
    cancelWait: null,
    releasedAt: 0,
    cancelExpiry: null,
  });

  return {
    keep: (key, reads, traits = {}) => {
      let entry = entries.get(key);
      if (entry === undefined) {
        entry = newEntry(key, reads, traits);
        entries.set(key, entry);
      } else {
        entry.cancelExpiry?.();
        entry.cancelExpiry = null;
        // Its first read failed: keeping it tries again.
        if (entry.result === undefined && entry.reading === null) entry.stale = entry.urgent = true;
      }
      const owner = entry;
      owner.keepers++;
      plan(owner);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        owner.keepers--;
        if (owner.keepers === 0 && owner.consumers.size === 0 && entries.get(key) === owner)
          release(owner);
      };
    },
    attach: (key, reads, { visible, onChange, onStateChange, ...traits }) => {
      let entry = entries.get(key);
      if (entry === undefined) {
        entry = newEntry(key, reads, traits);
        entries.set(key, entry);
      } else {
        if (entry.result !== undefined || entry.reading !== null) counts.shared++;
        // Its first read failed: this screen tries again.
        else entry.stale = true;
        // Opening on stale data (a kept query a play reached): read it now, as `show` does.
        if (visible && entry.stale && entry.result !== undefined) entry.urgent = true;
        entry.cancelExpiry?.();
        entry.cancelExpiry = null;
      }
      const owner = entry;
      const consumer: ConsumerState = {
        visible,
        seen: owner.result,
        onChange,
        seenState: stateOf(owner),
        onStateChange,
      };
      owner.consumers.add(consumer);
      plan(owner);
      return {
        show: () => {
          if (consumer.visible) return;
          consumer.visible = true;
          // Coming back to stale data: read it now, not after a scan's throttle.
          if (owner.stale) owner.urgent = true;
          plan(owner);
          tell(owner, false);
        },
        hide: () => {
          consumer.visible = false;
        },
        detach: () => {
          if (!owner.consumers.delete(consumer)) return;
          if (owner.consumers.size === 0 && owner.keepers === 0 && entries.get(key) === owner)
            release(owner);
        },
      };
    },
    away: (away) => {
      if (isAway === away) return;
      isAway = away;
      if (away) {
        for (const entry of entries.values()) {
          if (entry.keepers > 0 && entry.stale && entry.waits) {
            entry.awayCatchUp = true;
            plan(entry);
          }
        }
      } else {
        for (const entry of entries.values()) {
          entry.awayCatchUp = false;
          if (entry.waits && inSight(entry)) {
            entry.urgent = true;
            plan(entry);
          } else if (entry.cancelWait !== null && entry.waits) {
            entry.cancelWait();
            entry.cancelWait = null;
          }
        }
      }
    },
    current: (key) => entries.get(key)?.result,
    state: (key) => {
      const entry = entries.get(key);
      return entry === undefined ? "loading" : stateOf(entry);
    },
    inSight: (key) => {
      const entry = entries.get(key);
      return entry !== undefined && inSight(entry);
    },
    retry: (key) => {
      const entry = entries.get(key);
      if (entry === undefined || !entry.failed || entry.result !== undefined) return;
      invalidate(entry, true);
      plan(entry);
    },
    change: (change) => {
      const edit = change.burst !== true;
      const hidden: Entry<V>[] = [];
      for (const entry of entries.values()) {
        if (!libraryChangeAffects(entry.reads, change) || scanMissesResult(entry, change)) continue;
        if (entry.consumers.size === 0 && entry.keepers === 0) {
          // Nobody shows it: drop it rather than read it for nobody.
          drop(entry);
          counts.evicted++;
          continue;
        }
        invalidate(entry, edit, waitsForSight(change));
        if (inSight(entry)) plan(entry);
        else hidden.push(entry);
      }
      // What's in sight reads first.
      for (const entry of hidden) {
        if (!edit && entry.result !== undefined) counts.paused++;
        plan(entry);
      }
    },
    stats: () => {
      let consumers = 0;
      let retained = 0;
      let kept = 0;
      for (const entry of entries.values()) {
        consumers += entry.consumers.size;
        if (entry.keepers > 0) kept++;
        else if (entry.consumers.size === 0) retained++;
      }
      return { entries: entries.size, retained, consumers, kept, ...counts };
    },
  };
};
