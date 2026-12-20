import { splitCredit } from "./credits.ts";
import { normalizeSearchText } from "./search.ts";
import type { YtSong } from "./ytMusic.ts";

const fold = normalizeSearchText;
const credit = (text: string): string =>
  text
    .replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s+[^)\]]*[)\]]/gi, "")
    .replace(/\s+\b(?:feat\.?|ft\.?|featuring)\s+.*$/i, "")
    .trim();
const editionMarker =
  /\b(?:live|remix|mix|radio edit|edit|extended|acoustic|instrumental|demo|remaster(?:ed)?|re[ -]?record(?:ed|ing)|clean|explicit|mono|stereo|version)\b/i;

const editions = (text: string, album = false): string[] => {
  const notes = [...text.matchAll(/[([]([^\])]+)[\])]/g)].map((match) => match[1] ?? "");
  if (
    album &&
    !notes.some((note) => editionMarker.test(note)) &&
    /^(?:live\b|.*\b(?:remix|remaster(?:ed)?|acoustic|instrumental|radio edit|clean|explicit)\b)/i.test(
      text,
    )
  )
    notes.push(text);
  const suffix = text.match(/\s+-\s+(.+)$/)?.[1];
  if (suffix !== undefined) notes.push(suffix);
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
  return [...new Set(notes.filter((note) => editionMarker.test(note)).map(fold))].sort();
};

/** The title without guests and edition notes, as written. */
const bareTitle = (text: string): string =>
  credit(text)
    .replace(/[([]([^\])]+)[\])]/g, (whole: string, note: string) =>
      editionMarker.test(note) ? "" : whole,
    )
    .replace(/\s+-\s+(.+)$/, (whole: string, note: string) =>
      editionMarker.test(note) ? "" : whole,
    );
const title = (text: string): string => fold(bareTitle(text));
/** A vinyl rip's side and track ("A2 "), which some put before the title. */
const vinylSide = /^[A-H]\d{1,2}\s*[._ -]\s*/;
const positiveDuration = (value: number | null): value is number =>
  value !== null && Number.isFinite(value) && value > 0;
const sameEditions = (a: readonly string[], b: readonly string[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
const featuredNames = (text: string): string[] =>
  [...text.matchAll(/\b(?:feat\.?|ft\.?|featuring)\s+([^)[\]]+)/gi)]
    .flatMap((match) => (match[1] ?? "").split(/,\s*|\s+(?:&|and)\s+/i))
    .map(fold)
    .filter((name) => name !== "");

/** Identity used for queue deduplication and checking legacy MP3 tags. */
export interface DownloadRecording {
  readonly title: string;
  readonly artist: string;
  readonly artistCredits: readonly string[];
  readonly editions: readonly string[];
  readonly durationMs: number | null;
}

export const downloadRecording = (song: YtSong): DownloadRecording => ({
  title: title(song.title),
  artist: fold(credit(song.artists[0] ?? "")),
  artistCredits: [
    ...new Set([
      ...song.artists.map((artist) => fold(credit(artist))),
      ...song.artists.flatMap(featuredNames),
      ...featuredNames(song.title),
    ]),
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
  ].sort(),
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
  editions: [...new Set([...editions(song.title), ...editions(song.album ?? "", true)])].sort(),
  durationMs: positiveDuration(song.durationMs) ? song.durationMs : null,
});

const artistMatches = (text: string, recording: DownloadRecording): boolean => {
  if (!featuredNames(text).every((name) => recording.artistCredits.includes(name))) return false;
  if (fold(credit(text)) === recording.artist) return true;
  const names = splitCredit(credit(text)).map(fold);
  return (
    names[0] === recording.artist &&
    names.slice(1).every((name) => recording.artistCredits.includes(name))
  );
};

export interface ReceivedRecordingTags {
  readonly title: string | null;
  readonly artist: string | null;
  readonly album: string | null;
}

/** Missing tags use trusted result metadata; a contradictory tag rejects a staged file. */
export const receivedRecordingMatches = (
  song: YtSong,
  tags: ReceivedRecordingTags,
  durationMs: number,
): boolean => {
  const recording = downloadRecording(song);
  if (
    !positiveDuration(durationMs) ||
    (recording.durationMs !== null && Math.abs(recording.durationMs - durationMs) > 3_000)
  )
    return false;
  if (
    tags.title !== null &&
    ((title(tags.title) !== recording.title &&
      title(tags.title.replace(vinylSide, "")) !== recording.title) ||
      !featuredNames(tags.title).every((name) => recording.artistCredits.includes(name)) ||
      !editions(tags.title).every((edition) => recording.editions.includes(edition)))
  )
    return false;
  if (tags.artist !== null && !artistMatches(tags.artist, recording)) return false;
  if (
    tags.album !== null &&
    !editions(tags.album, true).every((edition) => recording.editions.includes(edition))
  )
    return false;
  return true;
};

/** Unknown duration never establishes cross-result recording identity. */
export const sameDownloadRecording = (a: YtSong, b: YtSong): boolean => {
  const left = downloadRecording(a),
    right = downloadRecording(b);
  return (
    left.durationMs !== null &&
    right.durationMs !== null &&
    Math.abs(left.durationMs - right.durationMs) <= 3_000 &&
    left.title !== "" &&
    left.artist !== "" &&
    left.title === right.title &&
    left.artist === right.artist &&
    sameEditions(left.editions, right.editions) &&
    sameEditions(left.artistCredits, right.artistCredits)
  );
};

/**
 * What two songs that are the same recording (`sameDownloadRecording`) have
 * in common, their title and artist; null for a song that is no other's, as
 * one of unknown length. Songs with different keys are never the same
 * recording, so it narrows who to compare.
 */
export const downloadRecordingKey = (song: YtSong): string | null => {
  const { title, artist, durationMs } = downloadRecording(song);
  return title === "" || artist === "" || durationMs === null
    ? null
    : JSON.stringify([title, artist]);
};
