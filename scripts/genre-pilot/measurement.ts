/** Pure metrics for measuring usable evidence in replayed radio queues (#2143). */

export interface SoundFeatures {
  readonly energy: number;
  readonly valence: number;
  readonly acousticness: number;
  readonly mode: 0 | 1;
}

export interface QueueEvidence {
  readonly origin: string;
  readonly family?: string;
  readonly style?: string;
  readonly provisional?: boolean;
}

export interface QueueSong {
  /** A local recording key; never included in the aggregate report. */
  readonly recording: string;
  readonly evidence: readonly QueueEvidence[];
  readonly features?: Readonly<Record<string, SoundFeatures | null>>;
}

export interface QueueBatch {
  readonly id: string;
  readonly songs: readonly QueueSong[];
}

export interface QueueSession {
  readonly id: string;
  readonly batches: readonly QueueBatch[];
}

export interface OriginCoverage {
  readonly recordings: number;
  readonly families: number;
  readonly styles: number;
  readonly provisionalHints: number;
  readonly soundFeatures: number;
}

export interface QueueSummary {
  readonly sessions: number;
  readonly batches: number;
  readonly queueEntries: number;
  readonly recordings: number;
  readonly adjacentPairs: number;
  readonly comparablePairs: {
    readonly family: number;
    readonly style: number;
    readonly provisionalHint: number;
    readonly soundFeatures: number;
  };
  readonly byOrigin: Readonly<Record<string, OriginCoverage>>;
  /** Session and batch order, kept local beside the per-recording source data. */
  readonly orders: readonly {
    readonly session: string;
    readonly batches: readonly { readonly batch: string; readonly recordings: readonly string[] }[];
  }[];
}

const hasFeature = (features: SoundFeatures | null | undefined): boolean =>
  features !== null &&
  features !== undefined &&
  Number.isFinite(features.energy) &&
  Number.isFinite(features.valence) &&
  Number.isFinite(features.acousticness) &&
  (features.mode === 0 || features.mode === 1);

/**
 * Counts evidence coverage by origin and comparable adjacent edges. Batches are flattened only
 * within a session, so an append boundary is measured while separate sessions stay independent.
 */
export const summarizeQueues = (sessions: readonly QueueSession[]): QueueSummary => {
  const byOrigin = new Map<
    string,
    {
      recordings: Set<string>;
      families: Set<string>;
      styles: Set<string>;
      provisionalHints: Set<string>;
      soundFeatures: Set<string>;
    }
  >();
  const edges: [QueueSong, QueueSong][] = [];
  let batches = 0;
  let queueEntries = 0;
  const uniqueRecordings = new Set<string>();

  const note = (song: QueueSong) => {
    queueEntries++;
    uniqueRecordings.add(song.recording);
    const evidenceByOrigin = new Map<string, QueueEvidence[]>();
    for (const evidence of song.evidence) {
      const rows = evidenceByOrigin.get(evidence.origin) ?? [];
      rows.push(evidence);
      evidenceByOrigin.set(evidence.origin, rows);
    }
    const featureOrigins = Object.entries(song.features ?? {})
      .filter(([, feature]) => hasFeature(feature))
      .map(([origin]) => origin);
    for (const origin of new Set([...evidenceByOrigin.keys(), ...featureOrigins])) {
      const rows = evidenceByOrigin.get(origin) ?? [];
      const counts = byOrigin.get(origin) ?? {
        recordings: new Set<string>(),
        families: new Set<string>(),
        styles: new Set<string>(),
        provisionalHints: new Set<string>(),
        soundFeatures: new Set<string>(),
      };
      counts.recordings.add(song.recording);
      if (rows.some((row) => row.family !== undefined)) counts.families.add(song.recording);
      if (rows.some((row) => row.style !== undefined)) counts.styles.add(song.recording);
      if (rows.some((row) => row.provisional === true)) counts.provisionalHints.add(song.recording);
      if (featureOrigins.includes(origin)) counts.soundFeatures.add(song.recording);
      byOrigin.set(origin, counts);
    }
  };

  const orders = sessions.map((session) => {
    const flattened: QueueSong[] = [];
    const sessionBatches = session.batches.map((batch) => {
      batches++;
      flattened.push(...batch.songs);
      for (const song of batch.songs) note(song);
      return { batch: batch.id, recordings: batch.songs.map((song) => song.recording) };
    });
    for (let at = 1; at < flattened.length; at++) edges.push([flattened[at - 1]!, flattened[at]!]);
    return { session: session.id, batches: sessionBatches };
  });

  const comparablePairs = { family: 0, style: 0, provisionalHint: 0, soundFeatures: 0 };
  for (const [left, right] of edges) {
    const sharedOrigins = new Set(left.evidence.map(({ origin }) => origin));
    const rightByOrigin = new Map<string, QueueEvidence[]>();
    for (const evidence of right.evidence) {
      const rows = rightByOrigin.get(evidence.origin) ?? [];
      rows.push(evidence);
      rightByOrigin.set(evidence.origin, rows);
    }
    let familyComparable = false;
    let styleComparable = false;
    let hintComparable = false;
    for (const origin of sharedOrigins) {
      const a = left.evidence.filter((item) => item.origin === origin);
      const b = rightByOrigin.get(origin) ?? [];
      if (
        a.some((item) => item.family !== undefined) &&
        b.some((item) => item.family !== undefined)
      )
        familyComparable = true;
      if (a.some((item) => item.style !== undefined) && b.some((item) => item.style !== undefined))
        styleComparable = true;
      if (
        a.some((item) => item.provisional === true) &&
        b.some((item) => item.provisional === true)
      )
        hintComparable = true;
    }
    if (familyComparable) comparablePairs.family++;
    if (styleComparable) comparablePairs.style++;
    if (hintComparable) comparablePairs.provisionalHint++;
    let featuresComparable = false;
    for (const [origin, feature] of Object.entries(left.features ?? {}))
      if (hasFeature(feature) && hasFeature(right.features?.[origin])) featuresComparable = true;
    if (featuresComparable) comparablePairs.soundFeatures++;
  }

  return {
    sessions: sessions.length,
    batches,
    queueEntries,
    recordings: uniqueRecordings.size,
    adjacentPairs: edges.length,
    comparablePairs,
    byOrigin: Object.fromEntries(
      [...byOrigin]
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([origin, counts]) => [
          origin,
          {
            recordings: counts.recordings.size,
            families: counts.families.size,
            styles: counts.styles.size,
            provisionalHints: counts.provisionalHints.size,
            soundFeatures: counts.soundFeatures.size,
          },
        ]),
    ),
    orders,
  };
};

/** Deterministic JSON for reproducing totals and baseline orders. */
export const canonicalJson = (value: unknown): string => JSON.stringify(value);
