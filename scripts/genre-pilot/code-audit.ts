import {
  genrePilotBaseline,
  strictRecordingIdentity,
  recordingVersionMarkers,
  resolveRecordingCandidate,
} from "../../packages/core/src/index.ts";
import {
  COMPLETE_SINGLETON,
  validAuditCode,
  lookupLevel,
  type Lookup,
} from "./profile-coverage.ts";
import type { LibraryCopy } from "./library-baseline.ts";

type Metadata = { title: string; credit: string; album: string | null; durationMs: number | null };
export type Track = Metadata & { code: string | null };
const fold = (s: string) => s.trim().toLowerCase().replace(/\s+/gu, " ");
const key = (x: Metadata) => JSON.stringify([fold(x.title), fold(x.credit)]);
const blind = (x: Metadata, id: string) => ({
  id,
  title: x.title,
  credit: x.credit,
  album: x.album,
  durationMs: x.durationMs ?? 0,
  source: "audit",
  isrc: null,
  videoId: null,
  musicBrainzRecordingId: null,
});
function pick(query: Metadata, rows: Track[]) {
  const eligible = rows.filter(
    (x) => key(x) === key(query) && Math.abs((x.durationMs ?? 0) - (query.durationMs ?? 0)) <= 1000,
  );
  const result = resolveRecordingCandidate(
    blind(query, "query"),
    eligible.map((x, i) => blind(x, String(i))),
  );
  return result.verdict === "matched" ? eligible[Number(result.candidateId)] : undefined;
}
const counts = () => ({
  queries: 0,
  withTitleAndCredit: 0,
  accepted: 0,
  correct: 0,
  missing: 0,
  negatives: 0,
  falseAccepts: 0,
});
export function auditCodes(queries: Track[], catalog: Track[]) {
  const index = Map.groupBy(catalog, key);
  const groups = { all: counts(), marked: counts(), plain: counts() };
  const seen = new Set<string>();
  for (const q of queries) {
    if (!q.code || seen.has(q.code)) continue;
    seen.add(q.code);
    const rows = index.get(key(q)) ?? [];
    const winner = pick(q, rows);
    const negatives = rows.filter((x) => x.code !== q.code);
    const falseAccept = negatives.length > 0 && pick(q, negatives) !== undefined;
    const marked =
      recordingVersionMarkers(q.title, q.album).length > 0 || /\bedit\b/iu.test(q.title);
    for (const g of [groups.all, marked ? groups.marked : groups.plain]) {
      g.queries++;
      if (rows.length) g.withTitleAndCredit++;
      if (winner) {
        g.accepted++;
        if (!winner.code) g.missing++;
        else if (winner.code === q.code) g.correct++;
      }
      if (negatives.length) {
        g.negatives++;
        if (falseAccept) g.falseAccepts++;
      }
    }
  }
  return { all: score(groups.all), marked: score(groups.marked), plain: score(groups.plain) };
}

function score(g: ReturnType<typeof counts>) {
  const n = g.accepted,
    z = 1.96,
    p = g.correct / n;
  const lower95 = n
    ? Math.max(
        0,
        (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) /
          (1 + (z * z) / n),
      )
    : null;
  return {
    ...g,
    lower95,
    passesScreen: n >= 100 && g.negatives >= 30 && !g.falseAccepts && (lower95 ?? 0) >= 0.95,
  };
}
export type Reference = Track & { rid: number; source: string; code: string };
export function uniqueReferences(rows: Reference[]) {
  const byCode = Map.groupBy(rows, (x) => x.code);
  const result: Reference[] = [];
  for (const group of Map.groupBy(rows, (x) => x.rid).values()) {
    const first = group[0]!;
    if (
      validAuditCode(first.code) &&
      group.every((x) => x.code === first.code) &&
      byCode.get(first.code)!.every((x) => x.rid === first.rid)
    )
      result.push(first);
  }
  return result;
}
export function desktopSupport(
  copies: LibraryCopy[],
  ids: (string | undefined)[],
  rows: Lookup[],
  references: Track[],
) {
  const codes = new Map(references.map((x) => [x.code, x]));
  const hits = Map.groupBy(rows, (x) => x.id);
  const result = { recordings: 0, singletons: 0, knownCode: 0, compatible: 0 };
  for (const group of genrePilotBaseline(copies, strictRecordingIdentity).recordings) {
    if (group.status !== "identified") continue;
    result.recordings++;
    const matches = group.copies.flatMap((i) => {
      const log = hits.get(ids[i] ?? "");
      if (log?.length !== 1 || lookupLevel(log[0]!) !== COMPLETE_SINGLETON) return [];
      return [{ copy: copies[i]!, reference: codes.get(log[0]!.isrcs[0]!) }];
    });
    if (matches.length) result.singletons++;
    if (matches.some((x) => x.reference)) result.knownCode++;
    if (matches.some((x) => x.reference && pick(x.copy, [x.reference]))) result.compatible++;
  }
  return result;
}
