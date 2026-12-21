// Offline replay of private Library Health observations (#2567). No network or file writes.
import { genreFamily, GENRE_FAMILIES } from "../../packages/core/src/index.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  appleSearchTracks,
  healthAppleGenreDecision,
  healthAppleSearchQueries,
  healthAppleRecording,
  songLookup,
  type AppleSearchTrack,
} from "../../packages/core/src/index.ts";

type Label = string | null;
interface Observation {
  existing: Label;
  local: Label;
  apple: Label;
  revisedApple: Label;
  deezer: Label;
}
const families = new Set(GENRE_FAMILIES.map((f) => f.key));
const fold = (value: string) => value.trim().toLowerCase().replace(/\s+/gu, " ");
const spelling = (value: string) =>
  fold(value)
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/^alternativo$/u, "alternative")
    .replace(/^(raphiphop|hiphoprap)$/u, "hiphop");

export function replacementKind(existing: string, local: Label) {
  if (!local || fold(existing) === fold(local)) return "unchanged";
  if (spelling(existing) === spelling(local)) return "spelling";
  const before = genreFamily(existing),
    after = genreFamily(local);
  if (!before || !after || !families.has(before.key) || !families.has(after.key)) return "other";
  if (before.key !== after.key) return "crossFamily";
  if (spelling(before.name) === spelling(existing) && spelling(after.name) !== spelling(local))
    return "narrower";
  return "other";
}
export function compareHealthGenres(rows: readonly Observation[]) {
  const total = rows.length;
  if (!total) throw new Error("Empty sample");
  const gaps = rows.filter((r) => !r.existing?.trim());
  const existing = { unchanged: 0, spelling: 0, narrower: 0, crossFamily: 0, other: 0 };
  for (const row of rows)
    if (row.existing?.trim()) existing[replacementKind(row.existing, row.local)]++;
  const percent = (n: number) => Math.round((n * 10000) / total) / 100;
  const initial = { covered: total - gaps.length, percent: percent(total - gaps.length) };
  const chain = (apple: "apple" | "revisedApple" | null) => {
    let local = 0,
      onlyApple = 0,
      onlyDeezer = 0,
      overlap = 0;
    for (const gap of gaps) {
      if (apple && gap.local) local++;
      else if (apple && gap[apple]) {
        if (gap.deezer) overlap++;
        else onlyApple++;
      } else if (gap.deezer) onlyDeezer++;
    }
    const added = local + onlyApple + onlyDeezer + overlap;
    const covered = initial.covered + added;
    return {
      covered,
      percent: percent(covered),
      added,
      gainPoints: percent(added),
      remaining: total - covered,
      local,
      onlyApple,
      onlyDeezer,
      overlap,
    };
  };
  return {
    total,
    initial,
    existing,
    deezer: chain(null),
    shipped: chain("apple"),
    revised: chain("revisedApple"),
  };
}

interface FileRow {
  title: string;
  artist: string;
  album: string | null;
  durationMs: number;
  year: number | null;
  trackNumber: number | null;
  discNumber: number | null;
  genre: Label;
}
interface ReplayInput {
  original: Omit<FileRow, "trackNumber" | "discNumber">[];
  snapshot: FileRow[];
  baseline: { i: number; local: Label; apple: Label }[];
  deezer: { i: number; genre: Label }[];
  queries: { i: number; n: number; tracks: AppleSearchTrack[] }[];
  editions: { i: number; tracks: unknown[] }[];
}

function indexed<T extends { i: number }>(items: T[], size: number) {
  const map = new Map<number, T>();
  for (const item of items) {
    if (!Number.isInteger(item.i) || item.i < 0 || item.i >= size || map.has(item.i))
      throw new Error("Invalid or duplicate row index");
    map.set(item.i, item);
  }
  return map;
}

export function replayHealthGenres(input: ReplayInput) {
  const size = input.snapshot.length;
  const fields = ["title", "artist", "album", "durationMs", "year", "genre"] as const;
  if (
    input.original.length !== size ||
    input.snapshot.some((file, i) => fields.some((key) => file[key] !== input.original[i]?.[key]))
  )
    throw new Error("Mismatched source snapshots");
  const baseline = indexed(input.baseline, size);
  const deezer = indexed(input.deezer, size);
  const editions = indexed(input.editions, size);
  const attempts = new Map<number, Map<number, AppleSearchTrack[]>>();
  for (const { i, n, tracks } of input.queries) {
    const row = attempts.get(i) ?? new Map<number, AppleSearchTrack[]>();
    if (!baseline.has(i) || !Number.isInteger(n) || n < 0 || n > 2 || row.has(n))
      throw new Error("Invalid or duplicate search");
    row.set(n, tracks);
    attempts.set(i, row);
  }
  let extraRequests = 0,
    retained = 0,
    replayed = 0,
    extraFills = 0;
  const rows = input.snapshot.map((file, i) => {
    const base = baseline.get(i);
    if (!base) throw new Error("Missing baseline");
    const existing = file.genre;
    const fallback = deezer.get(i);
    const observed = attempts.get(i);
    const edition = editions.get(i);
    if (!existing?.trim() && !fallback) throw new Error("Missing Deezer observation");
    if (existing?.trim() && (fallback || observed || edition))
      throw new Error("Gap captures do not align");
    const row = {
      existing,
      local: base.local,
      apple: base.apple,
      revisedApple: base.apple,
      deezer: fallback?.genre ?? null,
    };
    if (existing?.trim() || base.local) return row;
    if (!observed && !edition) {
      retained++;
      return row;
    }
    const lookup = songLookup({ ...file, album: file.album ?? "" });
    if (!lookup) throw new Error("Unsearchable captured file");
    const song = {
      ...lookup,
      year: file.year,
      trackNumber: file.trackNumber,
      discNumber: file.discNumber,
    };
    const queries = healthAppleSearchQueries(song);
    replayed++;
    for (const [n] of queries.entries()) {
      const tracks =
        n === 0 && edition ? appleSearchTracks({ results: edition.tracks }) : observed?.get(n);
      if (!tracks) throw new Error("Missing required search observation");
      if (n > 0) extraRequests++;
      const result = healthAppleGenreDecision(song, tracks, healthAppleRecording);
      row.revisedApple = result.genre;
      if (n > 0 && result.genre) extraFills++;
      if (result.reason !== "identity" && result.reason !== "noResult") break;
    }
    return row;
  });
  return { ...compareHealthGenres(rows), replayed, retained, extraRequests, extraFills };
}

if (import.meta.main) {
  const dir = process.env.WAVE_GENRE_PILOT_DIR;
  if (!dir) throw new Error("Set WAVE_GENRE_PILOT_DIR to the private replay folder");
  const read = (name: string) => readFileSync(join(dir, name), "utf8").trim();
  const lines = <T>(name: string): T[] =>
    read(name)
      .split(/\r?\n/)
      .filter(Boolean)
      .map((s) => JSON.parse(s) as T);
  try {
    const result = replayHealthGenres({
      original: JSON.parse(read("current.json")),
      snapshot: JSON.parse(read("positions2564.json")),
      baseline: lines("run2562.ndjson"),
      deezer: lines("deezer2562.ndjson"),
      queries: lines("pilot2563-private.ndjson"),
      editions: lines("pilot2564-private.ndjson"),
    });
    console.log(JSON.stringify(result, null, 2));
  } catch {
    // Malformed JSON errors can include private row text.
    console.error("Incomplete, malformed or misaligned private capture.");
    process.exitCode = 1;
  }
}
