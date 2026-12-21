import {
  healthSearch,
  genreCredit,
  healthGenreRecording,
  type SongLookup,
} from "./lyricsAndGenre.ts";
import type { AppleSearchQuery } from "./appleGenreSearch.ts";

// Discovery only. Keep the full reference for matching, including guests and edition.
const latinQuery = (text: string) => text.replace(/\s*\([가-힣\s]+\)$/u, "").trim() || text;
export const healthAppleSearchQueries = (song: SongLookup): AppleSearchQuery[] => {
  const { title, artist } = healthSearch({ ...song, artist: genreCredit(song.artist) });
  const queries = [
    { title, artist },
    { title: song.title, artist: song.artist },
    { title: latinQuery(title), artist: latinQuery(artist) },
  ];
  const seen = new Set<string>();
  return queries.filter((q) => {
    const key = (q.title + " " + q.artist).toLowerCase().replace(/\s+/gu, " ").trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

// Never treat arbitrary parenthesized credits as translations.
const bilingualArtist = (artist: string) =>
  genreCredit(artist)
    .replace(/^PENTAGON\s*\(펜타곤\)$/iu, "PENTAGON")
    .replace(/^The Rose\s*\(더 로즈\)$/iu, "The Rose")
    .replace(/^UNIQ\s*\(유니크\)$/iu, "UNIQ")
    .replace(/^Hwa Sa\s*\(화사\)$/iu, "Hwa Sa")
    .replace(/^MAMAMOO\s*\(마마무\)$/iu, "MAMAMOO")
    .replace(/^지코 \(ZICO\)$/iu, "ZICO");

const release = (album: string | null) =>
  album
    ?.replace(/\s+-\s+(?:ep|single)$/iu, "")
    .trim()
    .toLowerCase();
// Preserve Korean release, performer and arrangement notes even when the duration agrees.
const koreanEdition =
  /라이브|리믹스|버전|어쿠스틱|데모|피처링|참여|합창|리메이크|리마스터|정규|코러스|보컬|솔로|청음|커버|실황|음악방송|한국어|일본어|영어|연주|반주|녹음|공연|현장|듀엣|편곡|편집|가사|무대/u;

const translatedTitle = (title: string) => {
  if (koreanEdition.test(title)) return title;
  return title
    .replace(/^([a-z][a-z0-9 '!?-]*)\s*\([가-힣]+\)$/iu, "$1")
    .replace(/^[가-힣]+\s+(?:-\s+)?(?=[a-z])/iu, "")
    .trim();
};
// Only the original file may carry a bilingual annotation. Require its verified
// stage name, the same release and a near-identical duration before trying a translation.
// Never drop a guest, version, unit or a second translation from the catalogue result.
export const healthAppleRecording = (song: SongLookup, candidate: SongLookup): boolean => {
  if (healthGenreRecording(song, candidate)) return true;
  const album = release(song.album);
  if (
    !album ||
    release(candidate.album) !== album ||
    Math.abs(song.durationMs - candidate.durationMs) > 250
  )
    return false;
  const artist = bilingualArtist(song.artist);
  if (!/[가-힣]/u.test(song.artist) || /[가-힣]/u.test(artist)) return false;
  if (artist.toLowerCase() !== bilingualArtist(candidate.artist).toLowerCase()) return false;
  return healthGenreRecording(
    { ...song, artist, title: translatedTitle(song.title) },
    { ...candidate, artist },
  );
};
