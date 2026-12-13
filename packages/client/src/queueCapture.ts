/** Local-only, opt-in records used to replay real Magic Queue sessions (#2153). */

export interface QueueCaptureCandidate {
  readonly trackId: string;
  readonly recordingId: string | null;
  readonly rank: number;
  readonly score: number;
  readonly pool: "seed" | "liked" | "library";
  readonly priority: number;
  readonly features: Readonly<Record<string, number | null>>;
  /** Frozen Core-ranked row, sufficient for offline batch selection. */
  readonly snapshot: unknown;
}

export interface QueueCapture {
  readonly version: 1;
  readonly kind: "ordinary" | "sampled-library-seed";
  readonly phase: "firstPlay" | "start" | "append";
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
  readonly tailComplete: boolean;
}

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
