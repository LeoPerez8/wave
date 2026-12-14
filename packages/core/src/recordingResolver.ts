/** Conservative resolution of a recording to an existing DJ feature candidate. */
import { isSameRecording, type RecordingMatchSide } from "./recordingMatch.ts";

import { foldAccentsAndCase } from "./library.ts";

// The general genre matcher discards bracketed notes. For sound profiles a named
// remix, radio edit or concert can have a different arrangement at the same length.
const editionTitle = (title: string): string => {
  const normalized = foldAccentsAndCase(title)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return /\b(?:edit|edicao|mix|remix|rmx|live|ao vivo|en vivo|extended|cut)\b/u.test(normalized)
    ? normalized
    : "";
};
export interface RecordingCandidate extends RecordingMatchSide {
  readonly id: string;
  readonly source: string;
  readonly isrc: string | null;
  readonly musicBrainzRecordingId: string | null;
  /** A video identifier is retained as context and is never treated as a recording identifier. */
  readonly videoId: string | null;
}

export type RecordingResolution =
  | {
      readonly verdict: "matched";
      readonly candidateId: string;
      readonly basis: "isrc" | "musicBrainzRecordingId" | "metadata";
      readonly source: string;
    }
  | {
      readonly verdict: "abstained";
      readonly reason: "noCompatibleCandidate" | "ambiguousCandidates" | "identityConflict";
    };

const normalizedIsrc = (value: string | null): string | null => {
  const normalized = (value ?? "").replace(/[-\s]/gu, "").toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/u.test(normalized) ? normalized : null;
};

const normalizedMbid = (value: string | null): string | null => {
  const normalized = (value ?? "").trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(normalized)
    ? normalized
    : null;
};

/**
 * Resolve only a unique, version-compatible candidate. Trusted identifiers strengthen the
 * evidence basis but never override conflicting title, artist, duration or edition metadata.
 * Video IDs are intentionally ignored: they identify a video, not a recording.
 */
export const resolveRecordingCandidate = (
  recording: RecordingCandidate,
  candidates: readonly RecordingCandidate[],
): RecordingResolution => {
  const isrc = normalizedIsrc(recording.isrc);
  const mbid = normalizedMbid(recording.musicBrainzRecordingId);
  const compatible: {
    candidate: RecordingCandidate;
    basis: "isrc" | "musicBrainzRecordingId" | "metadata";
  }[] = [];
  let identityConflict = false;

  for (const candidate of candidates) {
    if (candidate.id === recording.id) continue;
    const candidateIsrc = normalizedIsrc(candidate.isrc);
    const candidateMbid = normalizedMbid(candidate.musicBrainzRecordingId);
    const sameIsrc = isrc !== null && candidateIsrc === isrc;
    const sameMbid = mbid !== null && candidateMbid === mbid;
    const idsConflict =
      (isrc !== null && candidateIsrc !== null && !sameIsrc) ||
      (mbid !== null && candidateMbid !== null && !sameMbid);

    const agrees =
      Number.isFinite(recording.durationMs) &&
      Number.isFinite(candidate.durationMs) &&
      isSameRecording(recording, candidate) &&
      editionTitle(recording.title) === editionTitle(candidate.title);
    if ((sameIsrc || sameMbid) && (idsConflict || !agrees)) {
      identityConflict = true;
      continue;
    }
    if (idsConflict || !agrees) continue;
    compatible.push({
      candidate,
      basis: sameIsrc ? "isrc" : sameMbid ? "musicBrainzRecordingId" : "metadata",
    });
  }

  if (identityConflict) return { verdict: "abstained", reason: "identityConflict" };
  if (compatible.length === 0) return { verdict: "abstained", reason: "noCompatibleCandidate" };
  if (compatible.length !== 1) return { verdict: "abstained", reason: "ambiguousCandidates" };
  const match = compatible[0];
  if (match === undefined) return { verdict: "abstained", reason: "noCompatibleCandidate" };
  return {
    verdict: "matched",
    candidateId: match.candidate.id,
    basis: match.basis,
    source: match.candidate.source,
  };
};
