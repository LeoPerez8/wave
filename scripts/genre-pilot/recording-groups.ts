import {
  type SoundProfile,
  genrePilotBaseline,
  strictRecordingIdentity,
} from "../../packages/core/src/index.ts";
import { PROFILE_FIELDS, type LibraryCopy } from "./library-baseline.ts";

export const hasTriple = (p: SoundProfile | undefined) =>
  p?.energy !== undefined && p.valence !== undefined && p.acousticness !== undefined;
export const hasTen = (p: SoundProfile) => PROFILE_FIELDS.every((key) => p[key] !== undefined);

export function recordingGroups(copies: LibraryCopy[]) {
  const groups = [];
  let unresolvedCopies = 0;
  for (const group of genrePilotBaseline(copies, strictRecordingIdentity).recordings) {
    if (group.status !== "identified") {
      unresolvedCopies += group.copies.length;
      continue;
    }
    const origin = [...new Set(group.copies.map((i) => copies[i]!.source))].sort().join("+");

    groups.push({ indices: group.copies, origin });
  }
  return { groups, unresolvedCopies };
}
