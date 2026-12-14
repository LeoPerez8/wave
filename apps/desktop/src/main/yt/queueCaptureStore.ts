import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseQueueCaptures, sampledSeedKeys, type QueueCapture } from "@wave/client";

const captureFile = (userData: string) => join(userData, "queue-captures", "sessions.jsonl");

/** Appends private capture rows inside Electron's user data directory, never the repository. */
export const desktopQueueCapture =
  (userData: string) =>
  (capture: QueueCapture): void => {
    if (process.env["WAVE_QUEUE_CAPTURE"] !== "1") return;
    mkdirSync(join(userData, "queue-captures"), { recursive: true });
    appendFileSync(captureFile(userData), `${JSON.stringify(capture)}\n`, "utf8");
  };

/** The seeds of every sampled session captured so far, so none is drawn twice. */
export const desktopSampledSeeds = (userData: string): ReadonlySet<string> => {
  const used = new Set<string>();
  for (const file of [captureFile(userData), developmentFile(userData)]) {
    if (!existsSync(file)) continue;
    for (const row of parseQueueCaptures(readFileSync(file, "utf8")).captures)
      if (row.kind === "sampled-library-seed")
        for (const key of sampledSeedKeys(row)) used.add(key);
  }
  return used;
};

export const developmentFile = (userData: string) =>
  join(userData, "queue-captures", "development.jsonl");

export interface SampledCaptureRun {
  readonly cohort: NonNullable<QueueCapture["cohort"]>;
  readonly count: number;
}

/**
 * `WAVE_QUEUE_CAPTURE_SAMPLE=development|evaluation[:count]`, with capture on, starts [count]
 * sampled sessions at launch (#2153); anything else starts none.
 */
export const sampledCaptureRun = (
  env: Readonly<Record<string, string | undefined>>,
): SampledCaptureRun | null => {
  if (env["WAVE_QUEUE_CAPTURE"] !== "1") return null;
  const match = /^(development|evaluation)(?::([1-9]\d{0,3}))?$/u.exec(
    env["WAVE_QUEUE_CAPTURE_SAMPLE"] ?? "",
  );
  if (match === null) return null;
  return {
    cohort: match[1] as SampledCaptureRun["cohort"],
    count: match[2] === undefined ? 1 : Number(match[2]),
  };
};
