import {
  type SoundProfile,
  genrePilotBaseline,
  strictRecordingIdentity,
} from "../../packages/core/src/index.ts";
import { PROFILE_FIELDS, type LibraryCopy } from "./library-baseline.ts";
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
export function candidateReach(
  copies: LibraryCopy[],
  ids: (string | undefined)[],
  logs: Lookup[],
  retries: { id: string; matched: number; codes: string[] }[],
  profiles: ReadonlyMap<string, SoundProfile> = new Map(),
) {
  const initial = Map.groupBy(logs, (r) => r.id);
  const next = Map.groupBy(retries, (r) => r.id);
  const all = counts();
  const sources: Record<string, ReturnType<typeof counts>> = {};
  let unresolvedCopies = 0;
  for (const group of genrePilotBaseline(copies, strictRecordingIdentity).recordings) {
    if (group.status !== "identified") {
      unresolvedCopies += group.copies.length;
      continue;
    }
    const origin = [...new Set(group.copies.map((i) => copies[i]!.source))].sort().join("+");
    let before = false,
      after = false,
      retried = false;
    const codes = new Set<string>();
    for (const i of group.copies) {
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
    const found = [...codes].flatMap((c) => profiles.get(c) ?? []);
    const ten = found.some((profile) => PROFILE_FIELDS.every((key) => profile[key] !== undefined));
    const triple = found.some(
      (p) => p.energy !== undefined && p.valence !== undefined && p.acousticness !== undefined,
    );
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
