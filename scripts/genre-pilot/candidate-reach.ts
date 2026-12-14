import type { SoundProfile } from "../../packages/core/src/index.ts";
import { hasTriple, hasTen, recordingGroups } from "./recording-groups.ts";
import type { LibraryCopy } from "./library-baseline.ts";
import { validAuditCode, type Lookup } from "./profile-coverage.ts";

const counts = () => ({
  total: 0,
  initial: 0,
  retried: 0,
  combined: 0,
  oneCode: 0,
  anyTen: 0,
  singleTriple: 0,
  singleTen: 0,
});
/** A hit is a candidate, never a verified profile. Keep conflicting codes visible. */
export function candidateGroups(
  copies: LibraryCopy[],
  ids: (string | undefined)[],
  logs: Lookup[],
  retries: { id: string; matched: number; codes: string[] }[],
) {
  const initial = Map.groupBy(logs, (r) => r.id);
  const next = Map.groupBy(retries, (r) => r.id);
  const { groups, unresolvedCopies } = recordingGroups(copies);
  const candidates = groups.map(({ indices, origin }) => {
    let before = false,
      after = false,
      retried = false;
    const codes = new Set<string>();
    for (const i of indices) {
      const id = ids[i];
      if (!id) continue;
      const first = initial.get(id);
      if (first?.length !== 1) continue;
      if (first[0]!.matchedRows > 0) {
        before = true;
        for (const c of first[0]!.isrcs) codes.add(c.toUpperCase());
      } else {
        const retry = next.get(id);
        if (retry?.length !== 1) continue;
        retried = true;
        if (retry[0]!.matched > 0) {
          after = true;
          for (const c of retry[0]!.codes) codes.add(c.toUpperCase());
        }
      }
    }
    return { indices, origin, codes, before, after, retried };
  });
  return { candidates, unresolvedCopies };
}

export function candidateReach(
  copies: LibraryCopy[],
  ids: (string | undefined)[],
  logs: Lookup[],
  retries: { id: string; matched: number; codes: string[] }[],
  profiles: ReadonlyMap<string, SoundProfile> = new Map(),
) {
  const all = counts();
  const sources: Record<string, ReturnType<typeof counts>> = {};
  const { candidates, unresolvedCopies } = candidateGroups(copies, ids, logs, retries);
  for (const { codes, origin, before, after, retried } of candidates) {
    const found = [...codes].flatMap((c) => profiles.get(c) ?? []);
    const ten = found.some(hasTen);
    const triple = found.some(hasTriple);
    for (const tally of [all, (sources[origin] ??= counts())]) {
      tally.total++;
      if (before) tally.initial++;
      if (retried) tally.retried++;
      if (before || after) tally.combined++;
      if (ten) tally.anyTen++;
      if (codes.size === 1 && validAuditCode([...codes][0]!)) {
        tally.oneCode++;
        if (triple) tally.singleTriple++;
        if (ten) tally.singleTen++;
      }
    }
  }
  return { all, sources, unresolvedCopies };
}
