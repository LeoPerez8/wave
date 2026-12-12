// The genre pilot's file handling, shared by baseline.ts and fill.ts. See README.md.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { genrePilotCopies, type PilotCopy } from "../../packages/core/src/index.ts";

/** The authorized Library aggregate: read only, never written. */
export const LIBRARY = "library.json";
/** The sample baseline.ts freezes from it, which every later step reads. */
export const FROZEN = "frozen-sample.json";

/** The pilot directory: `WAVE_GENRE_PILOT_DIR`, default `~/.wave/genre-pilot`. */
export const pilotDir = (): string =>
  process.env.WAVE_GENRE_PILOT_DIR ?? join(homedir(), ".wave", "genre-pilot");

export const fail = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

export const percent = (part: number, whole: number): string =>
  whole === 0 ? "n/a" : `${((part / whole) * 100).toFixed(1)}%`;

export const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** [path]'s SHA-256, or null when there is no such file. */
export const fileSha256 = (path: string): string | null =>
  existsSync(path) ? sha256(readFileSync(path)) : null;

/** The frozen sample in [dir]: its copies and the file's SHA-256. Exits if it is missing or damaged. */
export const readFrozenSample = (dir: string): { copies: PilotCopy[]; sha256: string } => {
  const path = join(dir, FROZEN);
  if (!existsSync(path)) return fail(`No ${FROZEN} in ${dir}: run baseline.ts first.`);
  const bytes = readFileSync(path);
  const frozen = JSON.parse(bytes.toString("utf8")) as { rows?: unknown };
  const read = genrePilotCopies(frozen.rows);
  if (read === null || read.skipped > 0) return fail(`${FROZEN} is damaged: freeze it again.`);
  return { copies: read.copies, sha256: sha256(bytes) };
};
