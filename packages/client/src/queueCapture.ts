/** Local-only, opt-in records used to replay real Magic Queue sessions (#2153). */
import {
  completeMagicRadioBatch,
  parseMagicSession,
  sharedSoundDimensions,
  type MagicArtistKey,
  type MagicSession,
  type QueueState,
  type RankedRadioSong,
} from "@wave/core";

export interface QueueCaptureCandidate {
  readonly trackId: string;
  readonly recordingId: string | null;
  readonly rank: number;
  readonly score: number;
  readonly pool: "seed" | "liked" | "library";
  readonly priority: number;
  readonly features: QueueCaptureFeatures;
  /** Frozen Core-ranked row, sufficient for offline batch selection. */
  readonly snapshot: unknown;
}

/** Features keyed by dimension (energy, acousticness, valence…); a missing one stays absent or null. */
export type QueueCaptureFeatures = Readonly<Record<string, number | null>>;

/** Keep the original video identity even when Library files are replaced between runs. */
export function sampledSeedKeys(row: QueueCapture): string[] {
  const videos = (row.session as { seedVideoIds?: unknown } | null)?.seedVideoIds;
  const video = Array.isArray(videos) ? videos[0] : undefined;
  return typeof video === "string" && video ? [row.seed.id, "video:" + video] : [row.seed.id];
}

export interface QueueCapture {
  readonly version: 1;
  /** Ordinary use, or a session started from a randomly sampled Library seed with real radio. */
  readonly kind: "ordinary" | "sampled-library-seed";
  /** A sampled session's cohort: tuning (development) or fresh evaluation. Absent when ordinary. */
  readonly cohort?: "development" | "evaluation";
  readonly platform?: "desktop" | "mobile";
  readonly phase: "firstPlay" | "start" | "append" | "progress";
  readonly sessionId: string;
  readonly capturedAt: number;
  readonly elapsedMs: number | null;
  readonly seed: {
    readonly id: string;
    readonly title: string;
    readonly artists: readonly string[];
  };
  /** Frozen Core MagicSession immediately before this batch was completed. */
  readonly session: unknown;
  readonly settings: Readonly<Record<string, string | number | boolean | null>>;
  readonly candidates: readonly QueueCaptureCandidate[];
  readonly accepted: readonly string[];
  readonly playableTail: string | null;
  readonly tailArtists?: readonly MagicArtistKey[];
  readonly tailComplete: boolean;
  /** The playable tail's cached features, so the first transition and seams have both sides. */
  readonly tailFeatures?: QueueCaptureFeatures;
  /** Cached original song at this batch, even after a queue edit. */
  readonly seedFeatures?: QueueCaptureFeatures;
  /** Device-wide profile request attempts observed during this batch. */
  readonly soundRequests?: number;
  /** Observed current entries, in order. A jump skips the intervening songs. */
  readonly reached?: readonly string[];
}

/** Record only an observed change of current entry within this session. */
export const captureQueueProgress = (
  append: (row: QueueCapture) => void,
  tags: Pick<QueueCapture, "platform" | "kind" | "cohort">,
  session: MagicSession,
  before: QueueState,
  after: QueueState,
  capturedAt: number,
): void => {
  const from = before.entries[before.index];
  const to = after.entries[after.index];
  if (
    before.context?.kind !== "magic" ||
    before.context.id !== session.id ||
    !from ||
    !to ||
    from.key === to.key
  )
    return;
  append({
    ...tags,
    version: 1,
    phase: "progress",
    sessionId: session.id,
    capturedAt,
    elapsedMs: null,
    seed: { id: session.seed.id, title: session.seed.title, artists: session.radioArtists },
    session: null,
    settings: {},
    candidates: [],
    accepted: [],
    playableTail: null,
    tailComplete: false,
    reached: [from.trackId, to.trackId],
  });
};

export interface QueueCaptureStore {
  readonly enabled: () => boolean;
  readonly append: (capture: QueueCapture) => void;
}

/** Capture is deliberately a no-op unless the platform has explicitly opted in. */
export const recordQueueCapture = (store: QueueCaptureStore, capture: QueueCapture): void => {
  if (!store.enabled()) return;
  store.append(structuredClone(capture));
};

/**
 * A capture is useful for replay only when it contains the true accepted order and tail. Missing
 * tail metadata remains partial; callers must not substitute the seed or the final candidate.
 */
export const queueCaptureCompleteness = (capture: QueueCapture): "complete" | "partial" =>
  capture.tailComplete && capture.playableTail !== null ? "complete" : "partial";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCapture = (value: unknown): value is QueueCapture =>
  isRecord(value) &&
  value["version"] === 1 &&
  value["synthetic"] === undefined &&
  (value["kind"] === "ordinary" || value["kind"] === "sampled-library-seed") &&
  (value["phase"] === "progress" ||
    value["phase"] === "firstPlay" ||
    value["phase"] === "start" ||
    value["phase"] === "append") &&
  typeof value["sessionId"] === "string" &&
  typeof value["capturedAt"] === "number" &&
  Array.isArray(value["candidates"]) &&
  Array.isArray(value["accepted"]) &&
  typeof value["tailComplete"] === "boolean";

/**
 * Reads exported captures: the desktop's JSON lines, or the phone's key-value value, one JSON
 * array. Rows that aren't a version 1 capture, synthetic fixtures among them, are refused.
 */
export const parseQueueCaptures = (
  text: string,
): { readonly captures: QueueCapture[]; readonly rejected: number } => {
  const body = text.replace(/^\uFEFF/u, "").trim();
  const rows: unknown[] = body.startsWith("[")
    ? (JSON.parse(body) as unknown[])
    : body
        .split(/\r?\n/u)
        .filter((line) => line.trim() !== "")
        .map((line) => JSON.parse(line) as unknown);
  const captures = rows.filter(isCapture);
  return { captures, rejected: rows.length - captures.length };
};

/** A Library song for a sampled session, uniformly among those never sampled before. */
export const sampleCaptureSeed = (
  trackIds: readonly string[],
  used: ReadonlySet<string>,
  random: () => number,
): string | null => {
  const fresh = trackIds.filter((id) => !used.has(id));
  if (fresh.length === 0) return null;
  return fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))]!;
};

/** Core's batch selection again over a capture's frozen session and ranked rows. */
const replayQueueCapture = (
  capture: QueueCapture,
  transitions = false,
  seedSound?: QueueCaptureFeatures | null,
): readonly string[] | null => {
  const session = parseMagicSession(capture.session);
  if (session === null) return null;
  const pools = () => ({ seed: [] as RankedRadioSong[], liked: [] as RankedRadioSong[] });
  const primary = pools();
  const fallback = pools();
  for (const candidate of capture.candidates) {
    const tier = candidate.priority === 0 ? primary : fallback;
    tier[candidate.pool === "liked" ? "liked" : "seed"].push(candidate.snapshot as RankedRadioSong);
  }
  const tail = capture.playableTail;
  const artists = capture.tailArtists;
  const faithfulness = capture.settings["faithfulness"];
  const features = new Map(capture.candidates.map((row) => [row.trackId, row.features]));
  const context =
    transitions &&
    session.id === capture.sessionId &&
    capture.tailComplete &&
    tail &&
    artists?.length &&
    capture.settings["shuffle"] === false &&
    typeof faithfulness === "number" &&
    capture.candidates.every((row) => {
      const song = row.snapshot as RankedRadioSong;
      return song.trackId === row.trackId && song.score === row.score && Number.isFinite(row.score);
    })
      ? {
          ...(seedSound !== undefined
            ? { seedSound: session.seed.kind === "track" ? seedSound : null }
            : {}),
          preceding: { trackId: tail, artists, genre: null, style: null },
          shuffle: false,
          faithfulness,
          featureOf: (id: string) => (id === tail ? capture.tailFeatures : features.get(id)),
        }
      : null;
  return completeMagicRadioBatch(
    session,
    primary.seed,
    primary.liked,
    fallback.seed.length || fallback.liked.length ? () => fallback : undefined,
    undefined,
    context ? () => context : undefined,
  ).trackIds;
};

/** Offline only. A stale selection cannot supply an alternative listening order. */
export const queueCaptureTransitionOrder = (
  capture: QueueCapture,
  seedSound?: QueueCaptureFeatures | null,
): readonly string[] =>
  JSON.stringify(replayQueueCapture(capture)) === JSON.stringify(capture.accepted)
    ? (replayQueueCapture(capture, true, seedSound) ?? capture.accepted)
    : capture.accepted;

export interface QueueCaptureTiming {
  readonly count: number;
  readonly medianMs: number | null;
  readonly maxMs: number | null;
}

export interface QueueCaptureCohort {
  readonly sessions: number;
  readonly sessionsWithoutChange: number;
  readonly batches: { readonly start: number; readonly append: number };
  readonly partialBatches: number;
  readonly reproduced: number;
  readonly mismatched: number;
  readonly edges: {
    readonly total: number;
    /** The seed (or playable tail) into the session's first recommendation. */
    readonly first: number;
    /** The playable tail into an appended batch's first recommendation. */
    readonly seam: number;
    readonly within: number;
    readonly tailUnknown: number;
    /** All three sound dimensions on both sides. */
    readonly complete: number;
    /** One or two in common: never counted as complete. */
    readonly partial: number;
    readonly missing: number;
    /** Two or three dimensions in common. */
    readonly eligible: number;
    readonly changed: number;
    readonly played: number;
  };
  readonly timings: {
    readonly firstPlay: QueueCaptureTiming;
    readonly start: QueueCaptureTiming;
    readonly append: QueueCaptureTiming;
  };
}

export interface QueueCaptureReport {
  readonly version: 2;
  readonly captures: number;
  readonly duplicates: number;
  /** Batches captured but never appended (a re-pick for the same batch followed). */
  readonly superseded: number;
  readonly excludedEvaluationSessions: number;
  readonly cohorts: {
    readonly ordinary: QueueCaptureCohort;
    readonly development: QueueCaptureCohort;
    readonly evaluation: QueueCaptureCohort;
  };
  readonly sessions: readonly {
    readonly id: string;
    readonly cohort: "ordinary" | "development" | "evaluation" | "excluded";
    readonly seed: string;
    readonly batches: number;
    readonly reproduced: number;
    /** Each recommended edge once, `from>to`; a `?` stands for an unknown tail. */
    readonly edges: readonly string[];
    readonly changed: number;
  }[];
}

const timing = (values: readonly number[]): QueueCaptureTiming => {
  const sorted = values.toSorted((a, b) => a - b);
  return {
    count: sorted.length,
    medianMs: sorted.length === 0 ? null : sorted[(sorted.length - 1) >> 1]!,
    maxMs: sorted.at(-1) ?? null,
  };
};

const batchIndex = (capture: QueueCapture, fallback: number): number => {
  const batches = isRecord(capture.session) ? capture.session["batches"] : undefined;
  return typeof batches === "number" ? batches : fallback;
};

type Cohort = "ordinary" | "development" | "evaluation";

/** A cohort's running counts, with its raw timings. */
const emptyTally = () => ({
  sessions: 0,
  sessionsWithoutChange: 0,
  batches: { start: 0, append: 0 },
  partialBatches: 0,
  reproduced: 0,
  mismatched: 0,
  edges: {
    total: 0,
    first: 0,
    seam: 0,
    within: 0,
    tailUnknown: 0,
    complete: 0,
    partial: 0,
    missing: 0,
    eligible: 0,
    changed: 0,
    played: 0,
  },
  times: { firstPlay: [] as number[], start: [] as number[], append: [] as number[] },
});

/**
 * Counts captured Magic Queue sessions for replay (#2153). Each session's batches are taken once,
 * the last capture of each batch winning (an earlier one was stale and never appended). Every
 * recommended edge counts once: the playable tail into a batch's first recommendation (the
 * seed's first transition, or a batch seam) and each pair inside a batch. Sessions and batches
 * that changed nothing, or recommended nothing, stay in the counts. [replay] reproduces a batch
 * from its frozen inputs (Core's by default); [reorder] gives a candidate order to compare.
 */
export const queueCaptureReport = (
  captures: readonly QueueCapture[],
  options: {
    readonly replay?: (capture: QueueCapture) => readonly string[] | null;
    readonly reorder?: (capture: QueueCapture) => readonly string[];
  } = {},
): QueueCaptureReport => {
  const replay = options.replay ?? replayQueueCapture;
  const reorder =
    options.reorder ??
    ((capture: QueueCapture) => replayQueueCapture(capture, true) ?? capture.accepted);
  const seen = new Set<string>();
  let duplicates = 0;
  let superseded = 0;
  const bySession = new Map<string, QueueCapture[]>();
  for (const capture of captures) {
    const text = JSON.stringify(capture);
    if (seen.has(text)) {
      duplicates++;
      continue;
    }
    seen.add(text);
    const key = `${capture.platform ?? ""}:${capture.sessionId}`;
    const rows = bySession.get(key) ?? [];
    rows.push(capture);
    bySession.set(key, rows);
  }

  const cohortOf = (rows: readonly QueueCapture[]): Cohort => {
    const sampled = rows.find((row) => row.kind === "sampled-library-seed");
    return sampled === undefined ? "ordinary" : (sampled.cohort ?? "development");
  };
  const developmentSeeds = new Set(
    [...bySession.values()]
      .filter((rows) => cohortOf(rows) === "development")
      .flatMap((rows) => rows.flatMap(sampledSeedKeys)),
  );

  const tallies = { ordinary: emptyTally(), development: emptyTally(), evaluation: emptyTally() };
  let excludedEvaluationSessions = 0;
  const sessions: QueueCaptureReport["sessions"][number][] = [];

  for (const [key, rows] of bySession) {
    const ordered = rows.toSorted((a, b) => a.capturedAt - b.capturedAt);
    let cohort: Cohort | "excluded" = cohortOf(ordered);
    const seedId = ordered[0]!.seed.id;
    if (
      cohort === "evaluation" &&
      ordered.some((row) => sampledSeedKeys(row).some((key) => developmentSeeds.has(key)))
    ) {
      cohort = "excluded";
      excludedEvaluationSessions++;
    }
    const batches = new Map<number, QueueCapture>();
    ordered
      .filter((row) => row.phase === "start" || row.phase === "append")
      .forEach((row, at) => {
        const index = batchIndex(row, at);
        if (batches.has(index)) superseded++;
        batches.set(index, row);
      });
    const heard = new Set<string>();
    for (const { reached = [] } of ordered)
      for (let i = 1; i < reached.length; i++) heard.add(`${reached[i - 1]}>${reached[i]}`);

    const edges: string[] = [];
    let reproduced = 0;
    let changed = 0;
    const tally = cohort === "excluded" ? null : tallies[cohort];
    if (tally !== null)
      for (const row of ordered)
        if (row.phase === "firstPlay" && row.elapsedMs !== null)
          tally.times.firstPlay.push(row.elapsedMs);
    for (const row of [...batches.entries()].toSorted((a, b) => a[0] - b[0]).map(([, r]) => r)) {
      const features = new Map(row.candidates.map((song) => [song.trackId, song.features]));
      const replayed = replay(row);
      const same = replayed !== null && JSON.stringify(replayed) === JSON.stringify(row.accepted);
      if (same) reproduced++;
      const tail = row.tailComplete ? row.playableTail : null;
      const path = [tail ?? "?", ...row.accepted];
      const proposed = [tail ?? "?", ...(same ? reorder(row) : row.accepted)];
      const proposedEdges = new Set(proposed.slice(1).map((to, at) => `${proposed[at]}>${to}`));
      const batchEdges = row.accepted.map((to, at) => `${path[at]}>${to}`);
      const batchChanged = batchEdges.filter((edge) => !proposedEdges.has(edge)).length;
      changed += batchChanged;
      edges.push(...batchEdges);
      if (tally === null) continue;
      tally.batches[row.phase === "append" ? "append" : "start"]++;
      if (row.elapsedMs !== null)
        tally.times[row.phase === "append" ? "append" : "start"].push(row.elapsedMs);
      if (same) tally.reproduced++;
      else tally.mismatched++;
      if (tail === null) tally.partialBatches++;
      tally.edges.changed += batchChanged;
      row.accepted.forEach((to, at) => {
        const from = path[at]!;
        tally.edges.total++;
        if (at > 0) tally.edges.within++;
        else if (row.phase === "append") tally.edges.seam++;
        else tally.edges.first++;
        if (from === "?") tally.edges.tailUnknown++;
        const a =
          (at === 0 ? (tail === null ? undefined : row.tailFeatures) : features.get(from)) ?? {};
        const b = features.get(to) ?? {};
        const common = sharedSoundDimensions([a, b]).length;
        if (common === 3) tally.edges.complete++;
        else if (common > 0) tally.edges.partial++;
        else tally.edges.missing++;
        if (common >= 2) tally.edges.eligible++;
        if (heard.has(`${from}>${to}`)) tally.edges.played++;
      });
    }
    if (tally !== null) {
      tally.sessions++;
      if (changed === 0) tally.sessionsWithoutChange++;
    }
    sessions.push({
      id: key,
      cohort,
      seed: seedId,
      batches: batches.size,
      reproduced,
      edges,
      changed,
    });
  }

  const finish = ({ times, ...tally }: ReturnType<typeof emptyTally>): QueueCaptureCohort => ({
    ...tally,
    timings: {
      firstPlay: timing(times.firstPlay),
      start: timing(times.start),
      append: timing(times.append),
    },
  });
  return {
    version: 2,
    captures: captures.length,
    duplicates,
    superseded,
    excludedEvaluationSessions,
    cohorts: {
      ordinary: finish(tallies.ordinary),
      development: finish(tallies.development),
      evaluation: finish(tallies.evaluation),
    },
    sessions,
  };
};
