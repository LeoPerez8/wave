/**
 * Whether a catalogue track is the recording a song is (spec #2100): the matcher every genre
 * lookup starts from (download, Fix Song, streamed songs). A track is the song only when all of
 * these hold:
 * - the same title once noise is set aside: accents, case, a featured or "Part." credit,
 *   "(Prod. …)", "(Official …)" and other video notes, a bracketed or dashed note, and an
 *   "Artist - Title" upload's artist;
 * - a credited artist in common, in any order, with "MC", "Mc" and "DJ" prefixes ignored
 *   ("MC X" is "X") and credits split on ",", "&", "+", " x ", "and", "e", "with" and "feat"
 *   lists, the whole credit kept too;
 * - both lengths known and within 3 s;
 * - the same version markers (live, remix, acoustic, slowed, sped up, instrumental,
 *   a cappella, karaoke, cover, demo, a named "… Version") in the title and album.
 *
 * Downloads, Fix Song's tags and DJ matches use it as it is. Lookups that read only a genre also
 * take a title or artist in another script or spelling (`recordingSpelling.ts`).
 */

import { artistPhotoName } from "./artistPhoto.ts";
import { foldAccentsAndCase } from "./library.ts";

/** One side of a match: a song or a catalogue track. */
export interface RecordingMatchSide {
  readonly title: string;
  readonly credit: string;
  /** Null when unknown. */
  readonly album: string | null;
  /** 0 when unknown. */
  readonly durationMs: number;
}

/** Lengths this close are one recording, as strict identity allows. */
const SAME_LENGTH_MS = 3000;

const fold = (text: string): string => foldAccentsAndCase(text);

/**
 * Where a credit lists another artist: ",", "&", "+", " x ", "and", "e", "with", and featured or
 * "Part." credits.
 */
export const CREDIT_SEPARATOR =
  /\s*(?:,|&|\+|\s+(?:x|and|e|with)\s+|\s+(?:feat\.?|ft\.?|featuring|part\.|participação|participacao)\s+|\s*[([]\s*(?:feat\.?|ft\.?|featuring|part\.)\s+)\s*/iu;

/** One artist's name as matching compares it: no accents or prefix, letters and digits only. */
export const aliasKey = (name: string): string =>
  fold(name)
    .replace(/[)\]]/g, "")
    .replace(/\s+-\s+topic$/u, "")
    .replace(/^(?:mcs?|djs?)\.?\s+/u, "")
    .replace(/^the\s+(?=\S)/u, "")
    .replace(/[^\p{L}\p{N}]/gu, "");

/**
 * The artists [credit] names as matching compares them, and the whole credit too, since some
 * band names hold a separator ("Simon & Garfunkel"). "MC X", "Mc X" and "DJ X" are "X".
 */
export const creditAliases = (credit: string): string[] => {
  const names = credit.split(CREDIT_SEPARATOR).map(aliasKey);
  return [...new Set([...names, aliasKey(credit)])].filter((name) => name.length > 1);
};

/** Whether two credits name an artist in common (`creditAliases`). */
export const sharesArtist = (a: string, b: string): boolean => {
  const aliases = new Set(creditAliases(a));
  return creditAliases(b).some((alias) => aliases.has(alias));
};

/** The credited artists alone, without the whole credit: for telling a full-credit match. */
const creditedArtists = (credit: string): ReadonlySet<string> =>
  new Set(
    credit
      .split(CREDIT_SEPARATOR)
      .map(aliasKey)
      .filter((name) => name.length > 1),
  );

/** Notes in brackets that say nothing about the recording: a producer, a video, a guest. */
const NOISE_NOTE =
  /\s*[([][^)\]]*\b(?:prod|official|oficial|clipe|videoclipe|video|vídeo|visualizer|visualiser|lyrics?|letra|audio|áudio|hd|4k|feat|ft|part|participação|participacao|with)\b[^)\]]*[)\]]/giu;
/** A featured or "Part." credit at the end of a title. */
const TRAILING_GUEST = /\s+(?:feat\.?|ft\.?|featuring|part\.|participação|participacao)\s+.*$/iu;
export const DASH = /\s+[-–—]\s+/u;
/** A version note after a dash ("Song - Remastered 2011", "Song - Ao Vivo"): its markers count instead. */
const DASHED_VERSION_NOTE =
  /\s+[-–—]\s+.*\b(?:remaster(?:ed)?|live|ao vivo|en vivo|mono|stereo|version|versão|edit|mix|remix|demo|acoustic|acústico|acustico|bonus|single|radio|explicit|deluxe|slowed|sped up|instrumental|karaoke|\d{4})\b.*$/iu;
/** Any note in brackets ("(Live)", "[Remastered]"): its markers count instead. */
const BRACKETED_NOTE = /\s*(?:\([^)]*\)|\[[^\]]*\])/gu;

/**
 * [title] without the notes that say nothing about the recording. An "Artist - Title" upload keeps
 * only the side that isn't one of [credit]'s artists.
 */
const songSide = (title: string, credit: string): string => {
  const bare = title.replace(NOISE_NOTE, "").replace(/\s*[|｜].*$/u, "");
  const parts = bare.split(DASH);
  if (parts.length !== 2) return bare;
  const artists = new Set(creditAliases(credit));
  const isArtist = (part: string) => creditAliases(part).some((name) => artists.has(name));
  const [first = "", second = ""] = parts;
  if (isArtist(first) && !isArtist(second)) return second;
  return isArtist(second) && !isArtist(first) ? first : bare;
};

/** A title as matching compares it (see the module's rules). */
const matchTitle = (title: string, credit: string): string => {
  const bare = songSide(title, credit)
    .replace(TRAILING_GUEST, "")
    .replace(DASHED_VERSION_NOTE, "")
    .replace(BRACKETED_NOTE, "")
    .trim();
  return artistPhotoName(bare === "" ? title : bare);
};

/** What a note says when the recording is still the original. */
const SAME_RECORDING_NOTE =
  "(?:(?:\\d{4}\\s+)?(?:digital(?:ly)?\\s+)?remaster(?:ed)?(?:\\s+\\d{4})?(?:\\s+version)?|(?:album|original|explicit|clean|lp)\\s+version|explicit|mono|stereo|bonus track|radio edit|from\\s[^()[\\]]+)";
const SAME_RECORDING_NOTES = new RegExp(
  `\\s*(?:\\(${SAME_RECORDING_NOTE}\\)|\\[${SAME_RECORDING_NOTE}\\]|\\s[-–—]\\s+${SAME_RECORDING_NOTE}\\s*$)`,
  "giu",
);

/**
 * A title compared in full: like `matchTitle`, but it keeps every note that may name another
 * version ("(Skrillex Edit)", "- Live"), so only the same version's title equals it.
 */
export const exactTitle = (title: string, credit: string): string =>
  artistPhotoName(
    // An artist's every song is compared: a title without a mark any rule looks for is as it is.
    /[([|｜–—-]|\s(?:f|part)/iu.test(title)
      ? songSide(title, credit).replace(TRAILING_GUEST, "").replace(SAME_RECORDING_NOTES, "").trim()
      : title,
  );

/** Words that mark another version of a recording, in a title or an album, and its marker. */
const VERSION_WORDS: readonly (readonly [RegExp, string])[] = [
  [/\b(?:live|ao vivo|en vivo)\b/u, "live"],
  [/\b(?:remix(?:es|ed)?|rmx)\b/u, "remix"],
  [/\b(?:acoustic|acustico|unplugged)\b/u, "acoustic"],
  [/\bslowed\b/u, "slowed"],
  [/\b(?:sped up|speed up|nightcore)\b/u, "spedUp"],
  [/\binstrumentals?\b/u, "instrumental"],
  [/\b(?:a ?cc?app?ellas?)\b/u, "acapella"],
  [/\bkaraoke\b/u, "karaoke"],
];
/** Marked only in a title: an album named "Cover Me" or "Demos" doesn't make its songs covers. */
const TITLE_ONLY_WORDS: readonly (readonly [RegExp, string])[] = [
  [/\bcover\b/u, "cover"],
  [/\bdemo\b/u, "demo"],
];
/** "… Version" notes that name the same recording. */
const SAME_RECORDING_VERSION = new Set([
  "album",
  "original",
  "remaster",
  "remastered",
  "explicit",
  "clean",
  "lp",
]);
const NAMED_VERSION = /\b([\p{L}\p{N}]+) version\b/gu;

export const words = (text: string): string =>
  ` ${fold(text.replace(/['’]/gu, "")).replace(/[^\p{L}\p{N}]+/gu, " ")} `;

/**
 * The version markers of a recording with [title] on [album], in a fixed order. An album's " - Single" or
 * " - EP" suffix marks nothing.
 */
export const recordingVersionMarkers = (title: string, album: string | null): string[] => {
  const inTitle = words(title);
  const inAlbum = words((album ?? "").replace(/\s+-\s+(?:single|ep)$/iu, ""));
  const marked = new Set<string>();
  for (const [pattern, marker] of VERSION_WORDS)
    if (pattern.test(inTitle) || pattern.test(inAlbum)) marked.add(marker);
  for (const [pattern, marker] of TITLE_ONLY_WORDS) if (pattern.test(inTitle)) marked.add(marker);
  for (const [, named] of inTitle.matchAll(NAMED_VERSION))
    if (named !== undefined && !SAME_RECORDING_VERSION.has(named)) marked.add(`${named} version`);
  return [...marked];
};

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item, index) => item === b[index]);

/** Whether both lengths are known and within 3 s, and the version markers are the same. */
export const sameLengthAndVersion = (
  song: RecordingMatchSide,
  candidate: RecordingMatchSide,
): boolean =>
  song.durationMs > 0 &&
  candidate.durationMs > 0 &&
  Math.abs(song.durationMs - candidate.durationMs) <= SAME_LENGTH_MS &&
  sameList(
    recordingVersionMarkers(song.title, song.album),
    recordingVersionMarkers(candidate.title, candidate.album),
  );

/** Whether [candidate] is the recording [song] is (see the module's rules). */
export const isSameRecording = (
  song: RecordingMatchSide,
  candidate: RecordingMatchSide,
): boolean => {
  if (!sameLengthAndVersion(song, candidate)) return false;
  const title = matchTitle(song.title, song.credit);
  if (title === "" || title !== matchTitle(candidate.title, candidate.credit)) return false;
  const artists = new Set(creditAliases(song.credit));
  return creditAliases(candidate.credit).some((name) => artists.has(name));
};

/** Whether two credits name the same artists, in any order ("A & B" and "B, A"). */
export const isSameFullCredit = (a: string, b: string): boolean => {
  const first = creditedArtists(a);
  const second = creditedArtists(b);
  return (
    (first.size > 0 &&
      first.size === second.size &&
      [...first].every((name) => second.has(name))) ||
    (aliasKey(a) !== "" && aliasKey(a) === aliasKey(b))
  );
};

/** A guest a title credits: "(feat. X)", "[ft. X]", "(Part. X)" or a trailing "feat. X". */
export const TITLE_GUEST =
  /[([]\s*(?:feat\.?|ft\.?|featuring|part\.|participação|participacao|with)\s+([^)\]]+)[)\]]|\s(?:feat\.?|ft\.?|featuring|part\.|participação|participacao)\s+([^([]+)$/giu;

/**
 * Every artist [recording] credits as matching compares them ("MC X" is "X"), the guests its
 * title names too, each once and sorted: the same for "A & B", "B, A" and "Song (feat. B)" by A.
 */
const keyedArtists = (
  recording: Pick<RecordingMatchSide, "title" | "credit">,
  strict = false,
): string[] => {
  const guests = [...recording.title.matchAll(TITLE_GUEST)].map(
    ([, bracketed, trailing]) => bracketed ?? trailing ?? "",
  );
  const names = [recording.credit, ...guests].flatMap((credit) =>
    credit
      .split(CREDIT_SEPARATOR)
      .map((name) =>
        strict ? artistPhotoName(name.replace(/\s+-\s+topic$/iu, "")) : aliasKey(name),
      ),
  );
  return [...new Set(names.filter((name) => name.length > (strict ? 0 : 1)))].sort();
};

/** How many artists [recording] credits, its title's guests too. */
export const creditedArtistCount = (
  recording: Pick<RecordingMatchSide, "title" | "credit">,
): number => keyedArtists(recording).length;

/**
 * The key every copy of one recording shares, so a Library copy and a stream of it keep one
 * genre classification: its title as matching compares it, every artist it credits (as aliases:
 * "MC X" is "X"; in any order; a title's "feat." guests too) and its version markers. Null when
 * the title or credit gives nothing to key on. Lengths aren't keyed: two copies of one recording
 * differ by up to 3 s.
 */
export const recordingKeyOf = (
  recording: Pick<RecordingMatchSide, "title" | "credit" | "album">,
  strictCredit = false,
): string | null => {
  const title = matchTitle(recording.title, recording.credit);
  const [lead] = recording.credit.split(CREDIT_SEPARATOR).map(aliasKey);
  if (title === "" || lead === undefined || lead.length <= 1) return null;
  const markers = recordingVersionMarkers(recording.title, recording.album);
  return [title, keyedArtists(recording, strictCredit).join(","), markers.join(",")].join("\u001f");
};
