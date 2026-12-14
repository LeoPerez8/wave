/**
 * Offline replay for local Magic Queue captures (#2153). It reads and writes only the private
 * directory. Inputs: the desktop's `sessions.jsonl`, and from the phone either its key-value
 * database (`WaveQueueCaptures`) or the value of `research.queueCaptures.v1` saved as a JSON file.
 *   node scripts/queue-capture/replay.ts [capture files...]
 */
import { calibrate } from "./calibration.ts";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  parseQueueCaptures,
  queueCaptureReport,
  type QueueCapture,
} from "../../packages/client/src/queueCapture.ts";

const PHONE_KEY = "research.queueCaptures.v1";
const directory =
  process.env["WAVE_QUEUE_CAPTURE_DIR"] ?? join(homedir(), ".wave", "queue-captures");

/** The capture files named, else every capture file in the private directory. */
const inputs =
  process.argv.length > 2
    ? process.argv.slice(2)
    : existsSync(directory)
      ? readdirSync(directory)
          .filter(
            (name) =>
              name.endsWith(".jsonl") ||
              name === "WaveQueueCaptures" ||
              name === "ExpoSQLiteStorage" ||
              (name.endsWith(".json") && name !== "replay-report.json"),
          )
          .map((name) => join(directory, name))
      : [];
if (inputs.length === 0) throw new Error(`No local capture in ${directory}`);

/** A file's capture text: the phone's database gives its key's value, others are read whole. */
const captureText = (file: string): string => {
  const head = readFileSync(file).subarray(0, 16).toString("latin1");
  if (!head.startsWith("SQLite format 3")) return readFileSync(file, "utf8");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'captures'").get())
      return db
        .prepare("SELECT value FROM captures ORDER BY rowid")
        .all()
        .map((row) => row["value"])
        .join("\n");
    const row = db.prepare("SELECT value FROM storage WHERE key = ?").get(PHONE_KEY) as
      { value: string | null } | undefined;
    return row?.value ?? "[]";
  } finally {
    db.close();
  }
};

const captures: QueueCapture[] = [];
const files: { file: string; captures: number; rejected: number }[] = [];
for (const file of inputs) {
  const read = parseQueueCaptures(captureText(file));
  captures.push(...read.captures);
  files.push({ file: basename(file), captures: read.captures.length, rejected: read.rejected });
}

const clipFile = process.env["WAVE_AUTHORIZED_CLIPS"];
const clips = new Map(
  Object.entries(
    clipFile ? (JSON.parse(readFileSync(clipFile, "utf8")) as Record<string, string>) : {},
  ),
);
const calibration = calibrate(captures, undefined, clips);
const report = { files, ...queueCaptureReport(captures), calibration };
const summary = {
  status: "seed-aware-v2-pending-listening",
  clients: calibration.clients,
  tailOnly: calibration.tailOnly,
  shortlisted: calibration.shortlist.length,
  changedShare: Object.fromEntries(
    Object.entries(calibration.cohorts).map(([name, { edges }]) => [
      name,
      edges.total ? edges.changed / edges.total : null,
    ]),
  ),
  metrics: calibration.metrics,
};
const out = join(process.argv.length > 2 ? dirname(inputs[0]!) : directory, "replay-report.json");
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
const { ordinary, development, evaluation } = report.cohorts;
const line = (cohort: typeof ordinary) => ({
  sessions: cohort.sessions,
  sessionsWithoutChange: cohort.sessionsWithoutChange,
  reproduced: cohort.reproduced,
  mismatched: cohort.mismatched,
  edges: cohort.edges,
  timings: cohort.timings,
});
process.stdout.write(
  `${JSON.stringify({
    captures: report.captures,
    calibration: summary,
    duplicates: report.duplicates,
    superseded: report.superseded,
    rejected: files.reduce((n, file) => n + file.rejected, 0),
    excludedEvaluationSessions: report.excludedEvaluationSessions,
    ordinary: line(ordinary),
    development: line(development),
    evaluation: line(evaluation),
  })}\n`,
);
if (ordinary.mismatched + development.mismatched + evaluation.mismatched > 0) process.exitCode = 1;
