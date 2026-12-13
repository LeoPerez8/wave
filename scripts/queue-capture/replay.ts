/** Offline replay for local Magic Queue captures (#2153). It reads and writes only the private directory. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  completeMagicRadioBatch,
  parseMagicSession,
  type RankedRadioSong,
} from "../../packages/core/src/index.ts";
import type { QueueCapture } from "../../packages/client/src/queueCapture.ts";

const directory =
  process.env["WAVE_QUEUE_CAPTURE_DIR"] ?? join(homedir(), ".wave", "queue-captures");
const input = join(directory, "sessions.jsonl");
if (!existsSync(input)) throw new Error(`No local capture at ${input}`);

const captures = readFileSync(input, "utf8")
  .split(/\r?\n/u)
  .filter(Boolean)
  .map((line) => JSON.parse(line) as QueueCapture);
const sessions = new Map<string, QueueCapture[]>();
for (const capture of captures) {
  const rows = sessions.get(capture.sessionId) ?? [];
  rows.push(capture);
  sessions.set(capture.sessionId, rows);
}

let reproduced = 0;
let mismatched = 0;
let partial = 0;
let eligibleEdges = 0;
let completeEdges = 0;
let changedEdges = 0;
const details = [...sessions].map(([id, rows]) => {
  const batches = rows.filter((row) => row.phase !== "firstPlay");
  const baselineOrders: string[][] = [];
  let replayedBatches = 0;
  for (const capture of batches) {
    const parsed = parseMagicSession(capture.session);
    if (!parsed) {
      mismatched++;
      continue;
    }
    const seed: RankedRadioSong[] = [];
    const liked: RankedRadioSong[] = [];
    for (const candidate of capture.candidates) {
      const row = candidate.snapshot as RankedRadioSong;
      (candidate.pool === "liked" ? liked : seed).push(row);
    }
    const replayed = completeMagicRadioBatch(parsed, seed, liked).trackIds;
    const same = JSON.stringify(replayed) === JSON.stringify(capture.accepted);
    if (same) reproduced++;
    else mismatched++;
    if (same) replayedBatches++;
    baselineOrders.push([...capture.accepted]);
    eligibleEdges += capture.accepted.length;
    completeEdges +=
      capture.tailComplete && capture.playableTail !== null
        ? capture.accepted.length
        : Math.max(0, capture.accepted.length - 1);
    changedEdges += capture.accepted.reduce(
      (n, trackId, at) => n + Number(replayed[at] !== trackId),
      0,
    );
    if (capture.playableTail === null || !capture.tailComplete) partial++;
  }
  return {
    id,
    kind: rows[0]?.kind ?? "ordinary",
    batches: batches.length,
    reproduced: replayedBatches,
    baselineOrders,
    phases: rows.map((row) => row.phase),
  };
});
const report = {
  version: 1,
  captures: captures.length,
  sessions: sessions.size,
  reproduced,
  mismatched,
  eligibleEdges,
  completeEdges,
  partialSessions: partial,
  changedEdges,
  details,
};
writeFileSync(
  join(directory, "replay-report.json"),
  `${JSON.stringify(report, null, 2)}\n`,
  "utf8",
);
process.stdout.write(
  `${JSON.stringify({ captures: captures.length, sessions: sessions.size, reproduced, mismatched, eligibleEdges, completeEdges, partialSessions: partial, changedEdges })}\n`,
);
if (mismatched > 0) process.exitCode = 1;
