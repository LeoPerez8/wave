import {
  genrePilotBaseline,
  strictRecordingIdentity,
  recordingVersionMarkers,
  resolveRecordingCandidate,
  type RecordingCandidate,
} from "../../packages/core/src/index.ts";
import type { LibraryCopy } from "./library-baseline.ts";

export const validAuditCode = (value: string | null): value is string =>
  /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/u.test(value ?? "");
const counts = () => ({ correct: 0, wrong: 0, unknown: 0, abstained: 0, absent: 0, ties: 0 });

/** Leave the query release out. ISRC labels never reach the matcher, even on alternatives. */
export function auditAlternatives(pages: readonly RecordingCandidate[][], strict = false) {
  const groups = { all: counts(), live: counts(), remix: counts(), edit: counts() };
  const seen = new Set<string>();
  for (const page of pages) {
    const labels = new Map(page.map((row) => [row.id, row.isrc]));
    const blind = page.map((row) => ({
      ...row,
      isrc: null,
      musicBrainzRecordingId: null,
      videoId: null,
    }));
    for (const query of blind) {
      const truth = labels.get(query.id) ?? null;
      if (!validAuditCode(truth) || seen.has(truth)) continue;
      seen.add(truth);
      const alternatives = blind.filter((row) => row.id !== query.id);
      const result = resolveRecordingCandidate(query, alternatives);
      const winner =
        result.verdict === "matched"
          ? alternatives.find((row) => row.id === result.candidateId)
          : undefined;
      const reject =
        strict &&
        winner &&
        (winner.credit !== query.credit ||
          winner.title !== query.title ||
          winner.durationMs !== query.durationMs);
      const chosen = result.verdict === "matched" ? (labels.get(result.candidateId) ?? null) : null;
      const absent = !alternatives.some((row) => labels.get(row.id) === truth);
      const versions = recordingVersionMarkers(query.title, query.album);
      for (const key of ["all", "live", "remix", "edit"] as const) {
        if (
          key !== "all" &&
          !versions.includes(key) &&
          !(key === "edit" && /\bedit\b/iu.test(query.title))
        )
          continue;
        const group = groups[key];
        if (absent) group.absent++;
        if (result.verdict === "abstained") {
          group.abstained++;
          if (result.reason === "ambiguousCandidates") group.ties++;
        } else if (reject) group.abstained++;
        else if (!validAuditCode(chosen)) group.unknown++;
        else if (chosen === truth) group.correct++;
        else group.wrong++;
      }
    }
  }
  return groups;
}

export function independentPages(
  development: RecordingCandidate[][],
  verification: RecordingCandidate[][],
) {
  const rows = development.flat();
  const ids = new Set(rows.map((row) => row.id));
  const labels = new Set(rows.map((row) => row.isrc).filter(validAuditCode));
  return verification.filter((page) =>
    page.every((row) => !ids.has(row.id) && !(row.isrc && labels.has(row.isrc))),
  );
}

export interface Lookup {
  id: string;
  matchedRows: number;
  featureRows: number;
  references: Record<string, number>;
  isrcs: string[];
}

const inventory = () => ({ recordings: 0, logged: 0, complete: 0, singleton: 0 });
const edges = () => ({ pairs: 0, complete: 0, singleton: 0 });

/** Potential reach only. No rows or fields are written back to the Library. */
export function provisionalReach(
  copies: LibraryCopy[],
  ids: (string | undefined)[],
  rows: Lookup[],
  sessions: string[][][],
) {
  const all = inventory();
  const sources: Record<string, ReturnType<typeof inventory>> = {};
  const first = edges(),
    append = edges();
  const flags = new Map<string, number>();
  const byId = new Map<string, number>();
  for (const row of rows) {
    byId.set(row.id, byId.has(row.id) ? 1 : lookupLevel(row));
  }
  let unresolved = 0;
  for (const [index, group] of genrePilotBaseline(
    copies,
    strictRecordingIdentity,
  ).recordings.entries()) {
    if (group.status !== "identified") {
      unresolved += group.copies.length;
      continue;
    }
    const origin = [...new Set(group.copies.map((i) => copies[i]!.source))].sort().join("+");
    const level = Math.max(...group.copies.map((i) => byId.get(ids[i] ?? "") ?? 0));
    flags.set(String(index), level);
    for (const tally of [all, (sources[origin] ??= inventory())]) {
      tally.recordings++;
      if (level) tally.logged++;
      if (level >= 2) tally.complete++;
      if (level === COMPLETE_SINGLETON) tally.singleton++;
    }
  }
  for (const session of sessions) {
    let previous: number | undefined;
    for (const [page, batch] of session.entries()) {
      const tally = page === 0 ? first : append;
      for (const key of batch) {
        const level = flags.get(key) ?? 0;
        if (previous !== undefined) {
          tally.pairs++;
          if (Math.min(level, previous) >= 2) tally.complete++;
          if (Math.min(level, previous) === COMPLETE_SINGLETON) tally.singleton++;
        }
        previous = level;
      }
    }
  }
  return { all, sources, unresolved, first, append };
}
export const COMPLETE_SINGLETON = 3;
export function lookupLevel(row: Lookup) {
  const complete = ["energy", "acousticness", "valence"].every((field) => {
    const value = row.references[field];
    return value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1;
  });
  const singleton =
    row.matchedRows === 1 &&
    row.featureRows === 1 &&
    row.isrcs.length === 1 &&
    validAuditCode(row.isrcs[0] ?? null);
  return !complete ? 1 : singleton ? COMPLETE_SINGLETON : 2;
}
