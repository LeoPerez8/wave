/**
 * Where each Magic Queue play came from, and how often those plays were skipped early
 * (#2115). A batch notes each song's slot and what it was ranked with; the song's play, when it
 * ends, becomes a record kept on the device; the report groups the records by Popularity step
 * and popularity band, with no song in it, for the app log.
 */
import { MAGIC_QUEUE_CONTEXT, magicPlaySignal, type MagicSession } from "./magicQueue.ts";
import type { MixSliderStep } from "./mixSliders.ts";
import type { PlayEvent } from "./playEvents.ts";
import type { RankedRadioSong } from "./radioRanking.ts";

/** Where a song a batch queued came from, kept in its session until its play ends. */
export interface MagicPlayOrigin {
  readonly trackId: string;
  /** The session's batch that queued it, from 1. */
  readonly batch: number;
  /** Its place in that batch, from 0. */
  readonly slot: number;
  readonly popularityStep: MixSliderStep;
  readonly faithfulnessStep: MixSliderStep;
  /** The popularity value its ranking read, 0 to 1; null when none was read. */
  readonly popularity: number | null;
  readonly playCountKnown: boolean;
}

/** One Magic Queue play, as the device keeps it: no song, only where it came from and how it ended. */
export interface MagicPlayRecord extends Omit<MagicPlayOrigin, "trackId"> {
  readonly session: string;
  /** Wall-clock time (ms) the play started. */
  readonly startedAt: number;
  /** Skipped with Next within 30 s (`MAGIC_SKIP_MS`, `magicPlaySignal`). */
  readonly earlySkip: boolean;
}

/** The origins a session keeps: a few batches' worth, the oldest dropped first. */
const ORIGINS_KEPT = 60;

/** [songs], batch [batch] of a session, as origins in their order. */
export const magicBatchOrigins = (
  batch: number,
  songs: readonly Pick<RankedRadioSong, "trackId" | "popularity">[],
): MagicPlayOrigin[] =>
  songs.map((song, slot) => ({
    trackId: song.trackId,
    batch,
    slot,
    popularityStep: song.popularity?.step ?? 3,
    faithfulnessStep: song.popularity?.faithfulness ?? 3,
    popularity: song.popularity?.value ?? null,
    playCountKnown: song.popularity?.playCountKnown ?? false,
  }));

/** [kept] origins with [added] after them, at most `ORIGINS_KEPT`; a song's newer origin wins. */
export const withMagicOrigins = (
  kept: readonly MagicPlayOrigin[] | undefined,
  added: readonly MagicPlayOrigin[],
): readonly MagicPlayOrigin[] => {
  const ids = new Set(added.map((origin) => origin.trackId));
  return [...(kept ?? []).filter((origin) => !ids.has(origin.trackId)), ...added].slice(
    -ORIGINS_KEPT,
  );
};

const STEPS: ReadonlySet<unknown> = new Set([1, 2, 3, 4, 5]);
const isStep = (value: unknown): value is MixSliderStep => STEPS.has(value);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;
const isPopularity = (value: unknown): value is number | null =>
  value === null || (typeof value === "number" && value >= 0 && value <= 1);

/** A saved session's origins; those that don't read are left out. */
export const parseMagicOrigins = (value: unknown): readonly MagicPlayOrigin[] =>
  Array.isArray(value)
    ? value.filter(
        (origin): origin is MagicPlayOrigin =>
          isRecord(origin) &&
          typeof origin["trackId"] === "string" &&
          isCount(origin["batch"]) &&
          isCount(origin["slot"]) &&
          isStep(origin["popularityStep"]) &&
          isStep(origin["faithfulnessStep"]) &&
          isPopularity(origin["popularity"]) &&
          typeof origin["playCountKnown"] === "boolean",
      )
    : [];

/** A play's end, as a Magic Queue reads it (Core's `PlayEnd`). */
export interface MagicPlayEnd {
  readonly play: Pick<PlayEvent, "trackId" | "context" | "startedAt" | "endReason" | "listenedMs">;
  /** Ended with Next, moving on to the following entry. */
  readonly byNext: boolean;
}

/**
 * A play's end in [session]'s queue: the record of it, when a batch of the session brought its
 * song, and the session without that song's origin, so a replay isn't recorded again.
 */
export const magicPlayEnded = (
  session: MagicSession,
  end: MagicPlayEnd,
): { readonly session: MagicSession; readonly record: MagicPlayRecord | null } => {
  const { play } = end;
  const origins = session.playOrigins ?? [];
  const at = origins.findIndex((origin) => origin.trackId === play.trackId);
  if (play.context?.kind !== MAGIC_QUEUE_CONTEXT || play.context.id !== session.id || at < 0)
    return { session, record: null };
  const { trackId: _trackId, ...origin } = origins[at]!;
  return {
    session: { ...session, playOrigins: origins.filter((_, index) => index !== at) },
    record: {
      ...origin,
      session: session.id,
      startedAt: play.startedAt,
      earlySkip: magicPlaySignal(end) === "skip",
    },
  };
};

/** How many Magic Queue plays a device keeps for the report: the newest. */
export const MAGIC_PLAYS_KEPT = 2000;

/** [kept] with [record] after it, the oldest dropped past `MAGIC_PLAYS_KEPT`. */
export const keptMagicPlays = (
  kept: readonly MagicPlayRecord[],
  record: MagicPlayRecord,
): readonly MagicPlayRecord[] => [...kept, record].slice(-MAGIC_PLAYS_KEPT);

/** A record's fields in storage, in this order: compact, as two thousand are kept. */
type StoredRecord = [
  session: string,
  batch: number,
  slot: number,
  startedAt: number,
  popularityStep: MixSliderStep,
  faithfulnessStep: MixSliderStep,
  popularity: number | null,
  playCountKnown: 0 | 1,
  earlySkip: 0 | 1,
];

/** [records] as stored on the device. */
export const storedMagicPlays = (records: readonly MagicPlayRecord[]): string =>
  JSON.stringify(
    records.map((record): StoredRecord => [
      record.session,
      record.batch,
      record.slot,
      record.startedAt,
      record.popularityStep,
      record.faithfulnessStep,
      record.popularity === null ? null : Math.round(record.popularity * 1000) / 1000,
      record.playCountKnown ? 1 : 0,
      record.earlySkip ? 1 : 0,
    ]),
  );

/** The records `storedMagicPlays` wrote, or none when [stored] doesn't read; bad rows are left out. */
export const readMagicPlays = (stored: string | null): MagicPlayRecord[] => {
  if (stored === null) return [];
  let rows: unknown;
  try {
    rows = JSON.parse(stored);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row): MagicPlayRecord[] => {
    if (!Array.isArray(row) || row.length !== 9) return [];
    const [
      session,
      batch,
      slot,
      startedAt,
      popularityStep,
      faithfulnessStep,
      popularity,
      known,
      skip,
    ] = row as unknown[];
    if (
      typeof session !== "string" ||
      !isCount(batch) ||
      !isCount(slot) ||
      typeof startedAt !== "number" ||
      !isStep(popularityStep) ||
      !isStep(faithfulnessStep) ||
      !isPopularity(popularity)
    )
      return [];
    return [
      {
        session,
        batch,
        slot,
        startedAt,
        popularityStep,
        faithfulnessStep,
        popularity,
        playCountKnown: known === 1,
        earlySkip: skip === 1,
      },
    ];
  });
};

/** A popularity band, 1 (least popular) to 5 (most), each a fifth of the value's range. */
export type PopularityBand = 1 | 2 | 3 | 4 | 5;

/** [value]'s band: 0 to 0.2 is band 1, …, 0.8 to 1 band 5. */
export const popularityBand = (value: number): PopularityBand =>
  Math.min(5, Math.max(1, Math.floor(value * 5) + 1)) as PopularityBand;

/** The plays of one Popularity step and band (null: no popularity value read). */
export interface EarlySkipGroup {
  readonly step: MixSliderStep;
  readonly band: PopularityBand | null;
  readonly plays: number;
  readonly earlySkips: number;
  /** earlySkips / plays. */
  readonly rate: number;
}

export interface EarlySkipReport {
  readonly plays: number;
  readonly earlySkips: number;
  /** earlySkips / plays; null with no play. */
  readonly rate: number | null;
  /** The plays whose popularity came from a known play count. */
  readonly withPlayCount: number;
  /** By step, then band from 1 to 5, plays with no value last; only groups with plays. */
  readonly groups: readonly EarlySkipGroup[];
}

/** The early-skip report of [records]. */
export const magicEarlySkipReport = (records: Iterable<MagicPlayRecord>): EarlySkipReport => {
  const counts = new Map<
    string,
    { step: MixSliderStep; band: PopularityBand | null; plays: number; earlySkips: number }
  >();
  let plays = 0;
  let earlySkips = 0;
  let withPlayCount = 0;
  for (const record of records) {
    const band = record.popularity === null ? null : popularityBand(record.popularity);
    const key = `${record.popularityStep}:${band}`;
    const group = counts.get(key) ?? { step: record.popularityStep, band, plays: 0, earlySkips: 0 };
    group.plays += 1;
    plays += 1;
    if (record.earlySkip) {
      group.earlySkips += 1;
      earlySkips += 1;
    }
    if (record.playCountKnown) withPlayCount += 1;
    counts.set(key, group);
  }
  const groups = [...counts.values()]
    // A fresh array: Hermes has no toSorted.
    .sort((a, b) => a.step - b.step || (a.band ?? 6) - (b.band ?? 6))
    .map((group) => ({ ...group, rate: group.earlySkips / group.plays }));
  return {
    plays,
    earlySkips,
    rate: plays === 0 ? null : earlySkips / plays,
    withPlayCount,
    groups,
  };
};

const percent = (rate: number): string => `${Math.round(rate * 100)}%`;

/**
 * The app log's line for [report]: counts and rates only, never a song. "Magic Queue early
 * skips: 3 plays, 1 skipped within 30 s (33%), 0 with a play count; Popularity 3: band 1 1 of 2
 * (50%); …"
 */
export const magicEarlySkipLine = (report: EarlySkipReport): string => {
  if (report.plays === 0) return "Magic Queue early skips: no plays yet";
  const steps: string[] = [];
  for (const step of [1, 2, 3, 4, 5] as const) {
    const groups = report.groups.filter((group) => group.step === step);
    if (groups.length === 0) continue;
    const bands = groups.map(
      (group) =>
        `${group.band === null ? "no value" : `band ${group.band}`} ${group.earlySkips} of ${group.plays} (${percent(group.rate)})`,
    );
    steps.push(`Popularity ${step}: ${bands.join(", ")}`);
  }
  return (
    `Magic Queue early skips: ${report.plays} plays, ${report.earlySkips} skipped within 30 s ` +
    `(${percent(report.rate!)}), ${report.withPlayCount} with a play count; ${steps.join("; ")}`
  );
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Whether the weekly report is due at [now], last written at [lastAt] (null: never). */
export const magicEarlySkipReportDue = (lastAt: number | null, now: number): boolean =>
  lastAt === null || now - lastAt >= WEEK_MS || now < lastAt;

/** Where a device keeps its Magic Queue plays and writes their report. */
export interface MagicPlayLogDeps {
  readonly load: () => readonly MagicPlayRecord[];
  readonly save: (records: readonly MagicPlayRecord[]) => void;
  /** When the weekly report was last written; null when never. */
  readonly reportedAt: () => number | null;
  readonly setReportedAt: (at: number) => void;
  /** Writes a line to the app log. */
  readonly log: (line: string) => void;
  readonly now: () => number;
}

export interface MagicPlayLog {
  /**
   * A play ended in [session]'s queue: kept when one of its batches brought the song, and the
   * weekly report written if due. The session to save, or null when it didn't change.
   */
  readonly playEnded: (session: MagicSession, end: MagicPlayEnd) => MagicSession | null;
  /** Writes the report now (asked for: an exported log). */
  readonly report: () => void;
  /** Writes the report if a week went by since the last one. */
  readonly reportIfDue: () => void;
}

/** A device's Magic Queue plays and their report, over [deps]. */
export const createMagicPlayLog = (deps: MagicPlayLogDeps): MagicPlayLog => {
  const report = (): void => deps.log(magicEarlySkipLine(magicEarlySkipReport(deps.load())));
  const reportIfDue = (): void => {
    const now = deps.now();
    if (!magicEarlySkipReportDue(deps.reportedAt(), now)) return;
    deps.setReportedAt(now);
    report();
  };
  return {
    playEnded: (session, end) => {
      const { session: next, record } = magicPlayEnded(session, end);
      if (record === null) return null;
      deps.save(keptMagicPlays(deps.load(), record));
      reportIfDue();
      return next;
    },
    report,
    reportIfDue,
  };
};
