import { makeExternalStore } from "@wave/client/externalStore";

/** Canvas study: draws Now Playing's scrubber as the song's waveform. Off everywhere else. */
export const waveformStudy = makeExternalStore(false);

/**
 * Made-up peaks for [key], the same on every render: sections of different loudness, a pulse
 * inside them and a quiet start and end. The study has no audio to decode.
 */
export const studyPeaks = (key: string, count: number): number[] => {
  let seed = 2166136261;
  for (const char of key) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  const random = (): number => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x6d2b79f5;
    return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296;
  };
  const sections = [0.34, 0.55, 0.88, 0.5, 0.95, 0.4, 1, 0.45].map(
    (level) => level * (0.85 + random() * 0.15),
  );
  const peaks = Array.from({ length: count }, (_, i) => {
    const at = i / Math.max(1, count - 1);
    const level = sections[Math.min(sections.length - 1, Math.floor(at * sections.length))]!;
    const beat = i % 4 === 0 ? 1 : 0.72;
    const edge = Math.min(1, at * 14 + 0.2, (1 - at) * 9 + 0.12);
    return Math.max(0.06, Math.min(1, level * beat * edge * (0.6 + random() * 0.5)));
  });
  const loudest = Math.max(...peaks);
  return peaks.map((peak) => peak / loudest);
};
