import {
  type SoundProfile,
  type RankedRadioSong,
  sharedSoundDimensions,
  magicTransitionScoresClose,
} from "../../packages/core/src/index.ts";
import { parseQueueCaptures, sampledSeedKeys } from "../../packages/client/src/queueCapture.ts";
import { calibrate } from "../queue-capture/calibration.ts";
import { validAuditCode } from "./profile-coverage.ts";

export function capturedVideo(
  track: string,
  recording: string | null | undefined,
  local: ReadonlyMap<string, string>,
  stable?: ReadonlyMap<string, string>,
) {
  const video = local.get(track);
  if (recording === track && video && stable?.get(track) === video) return video;
  return video && recording !== track && video === recording ? video : undefined;
}

type Evidence = { id: string; codes: string[] };
export function studyProfiles(
  profiles: ReadonlyMap<string, SoundProfile>,
  direct: ReadonlyMap<string, string>,
  evidence: Evidence[],
) {
  const byVideo = Map.groupBy(evidence, (row) => row.id);
  return (video: string) => {
    const codes = new Set(
      byVideo.get(video)?.flatMap((row) => row.codes.map((code) => code.toUpperCase())),
    );
    const code = direct.get(video) ?? (codes.size === 1 ? [...codes][0] : undefined);
    return code && validAuditCode(code) ? profiles.get(code) : undefined;
  };
}

/** Never combine provisional evidence with ordinary use or a held-out ballot. */
export function prepareRadioStudy(
  text: string,
  local: Map<string, string>,
  resolve: ReturnType<typeof studyProfiles>,
  stable?: ReadonlyMap<string, string>,
) {
  const { captures, rejected } = parseQueueCaptures(text);
  if (rejected || !captures.length) throw Error("Invalid development data");
  const seen = new Set<string>();
  let comparable = 0,
    withSound = 0,
    seeds = 0;
  const streaming = { total: 0, usable: 0 },
    library = { total: 0, usable: 0 };
  const rows = captures.map((r) => {
    if (
      r.phase !== "start" ||
      r.cohort !== "development" ||
      r.kind !== "sampled-library-seed" ||
      r.settings["silent"] !== true ||
      r.playableTail !== r.seed.id ||
      seen.has(r.sessionId)
    )
      throw Error("Expected distinct silent development starts");
    seen.add(r.sessionId);
    const video = local.get(r.seed.id);
    if (!video || !sampledSeedKeys(r).includes("video:" + video))
      throw Error("Library seed changed");
    const seed = resolve(video) ?? {};
    if (sharedSoundDimensions([seed]).length >= 2) seeds++;
    const candidates = r.candidates.map((c) => {
      const streamed = c.trackId.startsWith("yt:");
      const song = c.snapshot as RankedRadioSong;
      const bindings = song.source === "library" && song.trackId === c.trackId ? stable : undefined;
      const v = streamed
        ? c.trackId.slice(3)
        : capturedVideo(c.trackId, c.recordingId, local, bindings);
      if (streamed && c.recordingId !== v) throw Error("Inconsistent video identity");
      return { ...c, verifiedVideo: v, features: v ? (resolve(v) ?? {}) : {} };
    });
    const accepted = r.accepted.map((id) => candidates.find((c) => c.trackId === id)!);
    for (const [i, a] of accepted.entries()) {
      const stream = a.trackId.startsWith("yt:");
      const source = stream ? streaming : library;
      source.total++;
      if (sharedSoundDimensions([a.features]).length >= 2) source.usable++;
      const b = accepted[i + 1];
      if (
        !b ||
        stream !== b.trackId.startsWith("yt:") ||
        a.pool !== b.pool ||
        a.priority !== b.priority ||
        !magicTransitionScoresClose(a.score, b.score)
      )
        continue;
      comparable++;
      const context = [seed, accepted[i - 1]?.features ?? seed, a.features, b.features];
      if (accepted[i + 2]) context.push(accepted[i + 2]!.features);
      if (sharedSoundDimensions(context).length >= 2) withSound++;
    }
    return { ...r, candidates, seedFeatures: seed, tailFeatures: seed };
  });
  return { rows, seeds, streaming, library, comparable, withSound };
}

export function radioStudy(...args: Parameters<typeof prepareRadioStudy>) {
  return summarizeRadioStudy(prepareRadioStudy(...args));
}

export function summarizeRadioStudy({ rows, ...coverage }: ReturnType<typeof prepareRadioStudy>) {
  const result = calibrate(rows);
  const cohort = result.cohorts.development;
  if (cohort.reproduced !== rows.length || cohort.mismatched)
    throw Error("Could not reproduce every original order");
  return {
    sessions: cohort.sessions,
    changed: cohort.sessions - cohort.sessionsWithoutChange,
    ...coverage,
    seedAware: result.metrics.development.start,
    tailOnly: result.tailOnly.development.start,
  };
}
