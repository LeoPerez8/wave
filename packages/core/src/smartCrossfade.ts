/**
 * Smart Crossfade (Settings › Playback): with it on, a song ending on its own
 * joins the next on the beat, and consecutive tracks of one disc stay gapless.
 * Its slider says where the next song's first beat lands, counted in beats
 * from where the current song's next beat would fall: 0 carries the music on,
 * below 0 overlaps the two with a fade, above 0 leaves a pause. This is the
 * setting and the picture Settings draws of it; the playback service plans
 * each join.
 */

import type { SliderRange } from "./slider.ts";
import { snapSliderValue } from "./slider.ts";

/** The beats slider: whole beats from −3 (overlap) to +3 (pause); 0, the default, is on the beat. */
export const BEAT_OFFSET = {
  min: -3,
  max: 3,
  step: 1,
  default: 0,
} as const satisfies SliderRange & {
  default: number;
};

/** Smart Crossfade is on unless turned off. */
export const SMART_CROSSFADE_DEFAULT = true;

/** The stored switch (null when nothing is stored): on unless "false". */
export const readSmartCrossfade = (stored: string | null): boolean =>
  stored === null ? SMART_CROSSFADE_DEFAULT : stored !== "false";

/** The beat offset nearest `beats` the slider can hold. */
export const snapBeatOffset = (beats: number): number => snapSliderValue(beats, BEAT_OFFSET);

/** The stored beat offset (null when nothing is stored), back on the slider's range. */
export const readBeatOffset = (stored: string | null): number => {
  const beats = stored === null ? Number.NaN : Number(stored);
  return Number.isFinite(beats) ? snapBeatOffset(beats) : BEAT_OFFSET.default;
};

/**
 * Without a clear beat, or with tempos too far apart: where the next song's
 * sound starts, in ms from where the playing song's sound ends, silence left
 * out. On the beat the two overlap for 2 s (negative); each beat on the slider
 * moves that by a second, so +2 is back to back and +3 a 1 s pause.
 */
export const plainJoinMs = (beats: number): number => snapBeatOffset(beats) * 1000 - 2000;

/** A span on the picture's timeline, in beats from its left edge. */
export interface BeatSpan {
  readonly from: number;
  readonly to: number;
}

/** One song's lane in the picture: beats in timeline order with a loudness each (the fade). */
export interface BeatLane {
  readonly beats: readonly number[];
  readonly levels: readonly number[];
  readonly sound: BeatSpan;
}

/** The picture under the beats slider: two lanes of beats on one timeline, in beats. */
export interface BeatJoinPicture {
  /** The timeline's length; it stays the same at every offset, so the picture never resizes. */
  readonly span: number;
  /** The playing song: its last beats, each beat's loudness from 0 to 1, and where its sound ends. */
  readonly current: BeatLane;
  /** Where the playing song's next beat would fall: offset 0 puts the next song's first beat here. */
  readonly nextBeatAt: number;
  /** The next song: its first beats, each beat's loudness, and where its sound starts. */
  readonly next: BeatLane;
  /** Both songs sounding at once (below 0), or null. */
  readonly overlap: BeatSpan | null;
  /** Silence between the two (above 0), or null. */
  readonly pause: BeatSpan | null;
}

/** Beats drawn per song. */
const SHOWN = 4;

/**
 * The picture of a beat offset: the playing song's last four beats, then the
 * next song's first four placed `offset` beats from where the playing song's
 * next beat would fall. Every offset shares one timeline, long enough for +3.
 */
export const beatJoinPicture = (offset: number): BeatJoinPicture => {
  const beats = snapBeatOffset(offset);
  const nextBeatAt = SHOWN;
  const start = nextBeatAt + beats;
  const span = nextBeatAt + BEAT_OFFSET.max + SHOWN;
  const run = (from: number) => Array.from({ length: SHOWN }, (_, index) => from + index);
  const overlap = beats < 0 ? { from: start, to: nextBeatAt } : null;
  // Across the overlap the playing song fades out as the next fades in, a step a beat.
  const steps = overlap === null ? 0 : overlap.to - overlap.from + 1;
  const inside = (beat: number) => overlap !== null && beat >= overlap.from && beat < overlap.to;
  const out = (beat: number) => (inside(beat) ? (overlap!.to - beat) / steps : 1);
  const into = (beat: number) => (inside(beat) ? (beat - overlap!.from + 1) / steps : 1);
  const current = run(0);
  const next = run(start);
  return {
    span,
    current: { beats: current, levels: current.map(out), sound: { from: 0, to: nextBeatAt } },
    nextBeatAt,
    next: { beats: next, levels: next.map(into), sound: { from: start, to: span } },
    overlap,
    pause: beats > 0 ? { from: nextBeatAt, to: start } : null,
  };
};

/** Library identity, independent of the order or context of the queue. */
export interface DiscTrack {
  readonly albumId: number;
  readonly discNumber: number | null;
  readonly trackNumber: number | null;
}

/** Times are already on the player timeline, including any format correction. */
export interface BeatEdge {
  readonly trimMs: number | null;
  readonly beatMs: number | null;
  readonly periodMs: number | null;
  readonly confidence: number;
}

/** Compare faster to slower, optionally folding one period by an octave. */
export const MAX_TEMPO_DIFFERENCE = 0.15;
const compatible = (a: number, b: number) => {
  const ratio = Math.max(a, b) / Math.min(a, b);
  return (
    ratio <= 1 + MAX_TEMPO_DIFFERENCE || Math.max(2 / ratio, ratio / 2) <= 1 + MAX_TEMPO_DIFFERENCE
  );
};
const clear = (edge: BeatEdge | null): edge is BeatEdge & { beatMs: number; periodMs: number } =>
  edge !== null &&
  edge.confidence >= 0.75 &&
  edge.periodMs != null &&
  edge.periodMs >= 250 &&
  edge.periodMs <= 1000 &&
  edge.beatMs != null &&
  Number.isFinite(edge.beatMs) &&
  edge.beatMs >= 0;
/** The shortest silence worth running muted: a player's first timing comes 100 to 200 ms after it starts. */
const MIN_RUNWAY_MS = 400;
export const smartTransition = (
  a: DiscTrack | null,
  b: DiscTrack | null,
  durationMs: number,
  beats: number,
  tail: BeatEdge | null = null,
  head: BeatEdge | null = null,
) => {
  const sameDisc =
    a &&
    b &&
    a.albumId === b.albumId &&
    (a.discNumber ?? 1) === (b.discNumber ?? 1) &&
    a.trackNumber !== null &&
    a.trackNumber > 0 &&
    b.trackNumber === a.trackNumber + 1;
  const end = sameDisc ? durationMs : Math.min(durationMs, Math.max(0, tail?.trimMs ?? durationMs));
  const pulses =
    clear(tail) && clear(head) && tail.beatMs <= end && head.beatMs >= (head.trimMs ?? 0);
  const beat = !sameDisc && pulses && compatible(tail.periodMs, head.periodMs);
  const reason =
    sameDisc || beat
      ? null
      : !tail || !head
        ? "analysis not ready"
        : !pulses
          ? "no clear beat"
          : "tempos too far apart";
  const anchor = beat ? tail.beatMs + tail.periodMs : end;
  // What sounds before the first beat (a pickup) is heard, over the outgoing song's last beat.
  const pickup = beat ? head.beatMs - (head.trimMs ?? head.beatMs) : 0;
  const offsetMs = sameDisc
    ? 0
    : beat
      ? snapBeatOffset(beats) * tail.periodMs - pickup
      : plainJoinMs(beats);
  const overlap = Math.min(Math.max(0, -Math.round(offsetMs)), Math.floor(anchor / 2));
  const pauseMs = Math.max(0, Math.round(offsetMs));
  const audibleAtMs = Math.round(anchor) - overlap + pauseMs;
  // Up to two seconds of known silence run muted before a beat join, to line the
  // players up. With less than MIN_RUNWAY_MS of it there is no reading in time, and
  // a plain join needs none: both start at the sound itself.
  const trim = sameDisc ? 0 : Math.round(head?.trimMs ?? 0);
  const startFromMs =
    beat && trim >= MIN_RUNWAY_MS ? Math.max(0, trim - 2000, trim - audibleAtMs) : trim;
  return {
    rule: sameDisc ? ("sameDisc" as const) : beat ? ("beat" as const) : ("plain" as const),
    reason,
    startAtMs: audibleAtMs - (trim - startFromMs),
    startFromMs,
    audibleAtMs,
    endMs: Math.round(Math.min(anchor, end)),
    fadeInMs: overlap,
    fadeOutMs: overlap,
    pauseMs,
  };
};
