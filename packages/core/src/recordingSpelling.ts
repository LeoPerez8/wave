/**
 * Whether a catalogue track is a song's recording written in another script or spelling (#2810):
 * "봄날 (Spring Day)" and "Spring Day", "夜に駆ける - Yoru ni Kakeru" and "夜に駆ける", "방탄소년단" and
 * "BTS (방탄소년단)", "A$AP Rocky" and "ASAP Rocky". For lookups that read only a genre, after
 * `isSameRecording` finds nothing.
 *
 * One side has to give both spellings: nothing is translated or romanized. The lengths and version
 * markers must agree as `isSameRecording` asks, and where both sides give a title or name in one
 * script, those must be equal too, so "봄 (Love)" isn't "꿈 (Love)".
 */

import { artistPhotoName } from "./artistPhoto.ts";
import {
  CREDIT_SEPARATOR,
  DASH,
  TITLE_GUEST,
  aliasKey,
  sameLengthAndVersion,
  words,
  type RecordingMatchSide,
} from "./recordingMatch.ts";

const LATIN = /[a-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f\u1e00-\u1eff]/iu;
/** A letter of another script. Modifier letters ("Hawaiʻi") belong to none. */
const OTHER_SCRIPT =
  /(?![a-z\u00aa\u00ba\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f\u02b0-\u02ff\u1e00-\u1eff])\p{L}/iu;

/** [text] with full-width forms folded and a "$" in a word read as "s" ("$100" keeps its own). */
const plain = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(/[\p{L}$]*\p{L}[\p{L}$]*/gu, (word) => word.replaceAll("$", "s"))
    .trim();

/**
 * Words in a title that may tell two takes apart beyond `recordingVersionMarkers`. A note with one
 * is never a spelling of the title, and both titles must hold the same ones.
 */
const TAKE_WORD =
  /\b(?:ver|version|versao|edit|mix|remix|inst|instrumental|mr|piano|guitar|orchestra|orchestral|strings|solo|duet|unplugged|acoustic|live|demo|cover|karaoke|tribute|intro|outro|interlude|skit|reprise|prologue|epilogue|theme|ost|slowed|reverb|sped|nightcore|japanese|korean|english|chinese|spanish|pt|part|vol)\b/gu;
const OTHER_SCRIPT_TAKE_WORD =
  /라이브|리믹스|어쿠스틱|버전|연주|반주|독주|합주|피아노|커버|데모|노래방|인트로|아웃트로|일본어|한국어|영어|중국어|ライブ|ライヴ|リミックス|アコースティック|バージョン|ヴァージョン|インスト|カラオケ|カバー|デモ|ピアノ|伴奏|演奏|弾き語り|日本語|英語|韓国語|中国語|中文|英文|国语|國語|粤语|粵語|现场|現場|版|翻唱|翻自|纯音乐|純音樂|钢琴|鋼琴/gu;

const takeWords = (text: string): string =>
  [
    ...new Set([
      ...(words(text).match(TAKE_WORD) ?? []),
      ...(text.match(OTHER_SCRIPT_TAKE_WORD) ?? []),
    ]),
  ]
    .sort()
    .join(" ");

/** Notes that name the same take: an upload label or an edition. */
const UPLOAD_NOTE =
  /\s*[([]\s*(?:(?:official|oficial)\s+)?(?:music video|lyrics? video|m\/?v|v[ií]deo|[aá]udio|lyrics?|visuali[sz]er|clipe|videoclipe)(?:\s+(?:oficial|official))?\s*[)\]]/giu;
const EDITION_NOTE = /\s*[([][^)\]]*\b(?:remaster\w*|deluxe|explicit|bonus track)\b[^)\]]*[)\]]/giu;
const DASHED_EDITION_NOTE = /\s+[-–—]\s+[^-–—]*\b(?:remaster\w*|explicit)\b.*$/iu;
/** "Explicit Ver." is the song as recorded: its "ver" names no other take. */
const EXPLICIT_VERSION = /\bexplicit\s+ver(?:sion|\b\.?)/giu;
const NOTE = /\s*[([【][^()[\]【】]*[)\]】]/gu;
/** A title's guest credit. "Part. 2" is a part of the title. */
const GUEST =
  /\s*[([]\s*(?:feat\.?|ft\.?|featuring|part\.(?!\s*\d)|participação|participacao|with)\s+[^)\]]+[)\]]|\s+(?:feat\.?|ft\.?|featuring|part\.(?!\s*\d)|participação|participacao)\s+[^([]+$/giu;

/** A title or name as written in Latin letters and in another script; "" for one it doesn't give. */
interface Spelling {
  readonly latin: string;
  readonly other: string;
  /** The one the text leads with, when the text gives both. */
  readonly lead: "latin" | "other" | null;
}

const numbersOf = (text: string): string => (text.match(/\d+/gu) ?? []).join(" ");

/** [lead] and [note] as one text's two spellings; null when they aren't in two scripts. */
const twoScripts = (lead: string, note: string): Spelling | null => {
  if (takeWords(note) !== "" || numbersOf(lead) !== numbersOf(note)) return null;
  const isLatin = (text: string) => LATIN.test(text) && !OTHER_SCRIPT.test(text);
  if (isLatin(note) && OTHER_SCRIPT.test(lead)) return { latin: note, other: lead, lead: "other" };
  if (isLatin(lead) && OTHER_SCRIPT.test(note)) return { latin: lead, other: note, lead: "latin" };
  return null;
};

const oneScript = (text: string): Spelling =>
  OTHER_SCRIPT.test(text)
    ? { latin: "", other: text, lead: null }
    : { latin: text, other: "", lead: null };

/** "Lead (Note)" as two spellings. */
const bracketed = (text: string): Spelling | null => {
  const [, lead = "", note = ""] =
    /^([^()[\]【】]+)[([【]([^()[\]【】]+)[)\]】]$/u.exec(text.trim()) ?? [];
  return twoScripts(lead.trim(), note.trim());
};

/** [name] as two spellings joined by a space ("에픽하이 Epik High"); null when it isn't. */
const spaced = (name: string): Spelling | null => {
  const parts = name.split(/\s+/u);
  for (let at = 1; at < parts.length; at++) {
    const lead = parts.slice(0, at).join(" ");
    const rest = parts.slice(at).join(" ");
    if (LATIN.test(lead) && OTHER_SCRIPT.test(lead)) break;
    const split = LATIN.test(rest) && OTHER_SCRIPT.test(rest) ? null : twoScripts(lead, rest);
    if (split !== null) return split;
  }
  return null;
};

/** An artist's name, its spellings in brackets or joined by a space. */
const nameSpelling = (name: string, exact: boolean): Spelling => {
  const both = bracketed(name) ?? spaced(name);
  if (both !== null) return both;
  // "Name (UK)" is "Name", "Name (Karaoke)" isn't.
  const bare = name.replace(NOTE, "").trim();
  return oneScript(exact || bare === "" || takeWords(name) !== "" ? name : bare);
};

/** An artist [credit] names, as written, and the whole credit unless [exact]. */
const namesOf = (credit: string, exact: boolean): string[] => {
  const whole = plain(credit).replace(/\s+-\s+topic$/iu, "");
  const names = whole.split(CREDIT_SEPARATOR).filter((name) => name.trim() !== "");
  return exact ? names : [...names, whole];
};

const keyed = (spelling: Spelling, latinKey: (text: string) => string): Spelling => ({
  ...spelling,
  latin: latinKey(spelling.latin),
  // Keeps the marks that make other letters in another script ("か" and "が").
  other: spelling.other
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, ""),
});

const nameKeys = (names: readonly string[], exact: boolean): Spelling[] =>
  names
    .map((name) => keyed(nameSpelling(name, exact), exact ? artistPhotoName : aliasKey))
    .map((name) => ({ ...name, latin: !exact && name.latin.length < 2 ? "" : name.latin }))
    .filter((name) => name.latin !== "" || name.other !== "");

/**
 * Whether two spellings name one thing: equal in a script both give, and in every one. With
 * [exact], a title that matches only without its note doesn't count.
 */
const sameSpelling = (a: Spelling, b: Spelling, exact = false): boolean => {
  const shared = (["latin", "other"] as const).filter(
    (script) => a[script] !== "" && b[script] !== "",
  );
  if (shared.some((script) => a[script] !== b[script])) return false;
  return exact
    ? shared.length === 2 || shared.some((script) => a.lead !== script && b.lead !== script)
    : shared.length > 0;
};

/** A title's spellings as written, its guests, upload labels and [credit]'s artists set aside. */
const titleSpelling = (
  title: string,
  credit: string,
  exact: boolean,
  joined = !exact,
): Spelling => {
  let text = plain(title).replace(GUEST, "").replace(UPLOAD_NOTE, "");
  if (!exact)
    text = text
      .replace(EDITION_NOTE, "")
      .replace(DASHED_EDITION_NOTE, "")
      .replace(NOTE, (note) => (takeWords(note) === "" ? note : ""));
  const artists = nameKeys(namesOf(credit, false), false);
  const parts = text.split(DASH).map((part) => part.trim());
  const own = parts.filter(
    (part) =>
      !nameKeys([part], false).some((name) => artists.some((artist) => sameSpelling(name, artist))),
  );
  const [lead = "", note, more] = own.length === 0 ? parts : own;
  const whole = (own.length === 0 ? parts : own).join(" - ");
  const dashed = note === undefined || more !== undefined ? null : twoScripts(lead, note);
  const split = dashed ?? bracketed(whole);
  if (split !== null) return split;
  // One letter beside one word is a phrase ("내 Love"), and "BTS 봄날" names its artist: neither
  // gives the title twice.
  const pair = joined ? spaced(whole) : null;
  const phrase = pair !== null && [...pair.other].length === 1 && !/[\s-]/u.test(pair.latin);
  const both = phrase ? null : pair;
  const namesArtist =
    both !== null &&
    nameKeys([both.latin, both.other], false).some((name) =>
      artists.some((artist) => sameSpelling(name, artist)),
    );
  return both === null || namesArtist ? oneScript(whole) : both;
};

/** The artists of [side]: with [exact], every one it credits, the guests in its title too. */
const artistsOf = (side: RecordingMatchSide, exact: boolean): Spelling[] => {
  const guests = exact
    ? [...side.title.matchAll(TITLE_GUEST)].map(([, inside, trailing]) => inside ?? trailing ?? "")
    : [];
  return nameKeys(
    [side.credit, ...guests].flatMap((credit) => namesOf(credit, exact)),
    exact,
  );
};

/**
 * Whether [candidate] is [song]'s recording in another script or spelling (see the module's
 * rules). With [exact], as a homonym artist's proof needs (`wikidataGenres.ts`), both must credit the
 * same artists and no note of a title is dropped: "Light (켜줘)" is "켜줘" but not "Light", since the
 * note may name another take.
 */
export const isSameSpelledRecording = (
  song: RecordingMatchSide,
  candidate: RecordingMatchSide,
  { exact = false }: { readonly exact?: boolean } = {},
): boolean => {
  if (!sameLengthAndVersion(song, candidate)) return false;
  const take = (side: RecordingMatchSide) => {
    const text = plain(side.title).replace(GUEST, "");
    return takeWords(exact ? text : text.replace(EXPLICIT_VERSION, ""));
  };
  if (take(song) !== take(candidate)) return false;
  const title = (side: RecordingMatchSide) =>
    keyed(titleSpelling(side.title, side.credit, exact), artistPhotoName);
  if (!sameSpelling(title(song), title(candidate), exact)) return false;
  const ours = artistsOf(song, exact);
  const theirs = artistsOf(candidate, exact);
  const among = (artists: readonly Spelling[]) => (artist: Spelling) =>
    artists.some((other) => sameSpelling(artist, other));
  return exact
    ? ours.length > 0 &&
        ours.length === theirs.length &&
        ours.every(among(theirs)) &&
        theirs.every(among(ours))
    : ours.some(among(theirs));
};

/** Whether [a] and [b] are one title, or one album's name, in any script or spelling. */
export const isSameSpelledTitle = (a: RecordingMatchSide, b: RecordingMatchSide): boolean =>
  sameSpelling(
    keyed(titleSpelling(a.title, a.credit, false), artistPhotoName),
    keyed(titleSpelling(b.title, b.credit, false), artistPhotoName),
    false,
  );

/** Whether [a] and [b] are one artist's name in any script or spelling ("MC X" is "X"). */
export const isSameSpelledArtist = (a: string, b: string): boolean =>
  nameKeys([a], false).some((name) =>
    nameKeys([b], false).some((other) => sameSpelling(name, other)),
  );

/**
 * What to search for [title] by [credit] when either is written in two scripts: the Latin spelling
 * of each, with the title's version notes, and the first artist alone. Null when neither is.
 */
export const latinSpelling = (
  title: string,
  credit: string,
): { readonly title: string; readonly artist: string } | null => {
  const name = nameSpelling(namesOf(credit, true)[0] ?? credit, true);
  const song = titleSpelling(title, credit, true, true);
  if (name.lead === null && song.lead === null) return null;
  return { title: song.latin || song.other, artist: name.latin || name.other };
};
