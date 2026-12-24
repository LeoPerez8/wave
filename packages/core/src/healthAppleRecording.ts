import {
  healthSearch,
  genreCredit,
  healthGenreRecording,
  type SongLookup,
} from "./lyricsAndGenre.ts";
import { latinSpelling } from "./recordingSpelling.ts";
import type { AppleSearchQuery } from "./appleGenreSearch.ts";

// Discovery only. Keep the full reference for matching, including guests and edition.
const latinQuery = (text: string) => text.replace(/\s*\([가-힣\s]+\)$/u, "").trim() || text;
export const healthAppleSearchQueries = (song: SongLookup): AppleSearchQuery[] => {
  const { title, artist } = healthSearch({ ...song, artist: genreCredit(song.artist) });
  const queries = [
    { title, artist },
    { title: song.title, artist: song.artist },
    latinSpelling(title, artist) ?? { title: latinQuery(title), artist: latinQuery(artist) },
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
// Public bilingual titles in Melon's monthly charts, excluding versions and producer notes.
// https://github.com/EX3exp/Kpop-lyric-datasets/tree/a7d141f5431fffb61c52c8ec1e48553975fa6350
// PENTAGON and ZICO translations are also credited by the official videos.
// https://www.youtube.com/watch?v=Nu2yQ1zYDYU
// https://www.youtube.com/watch?v=_k7gZaDjTTM
const translations: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "wanna one": {
    energetic: "에너제틱",
    "burn it up": "활활",
    "i.p.u.": "약속해요",
    boomerang: "부메랑",
    light: "켜줘",
    flowerbomb: "불꽃놀이",
    "one love": "묻고싶다",
  },
  mamamoo: {
    "um oh ah yeh": "음오아예",
    decalcomanie: "데칼코마니",
    "yes i am": "나로 말할 것 같으면",
    "rainy season": "장마",
    egotistic: "너나 해",
    gogobebe: "고고베베",
    destiny: "우린 결국 다시 만날 운명이었지",
    dingga: "딩가딩가",
  },
  pentagon: {
    shine: "빛나리",
  },
  zico: {
    eureka: "유레카",
  },
};

const translatedTitle = (artist: string, title: string) => {
  const aliases = translations[artist.toLowerCase()];
  if (!aliases) return title;
  // Match both halves exactly. Keep any guest credit attached for the recording check.
  const suffix = title.match(/\s+\((?:feat\.?|ft\.?|featuring)\s+[^()]+\)$/iu)?.[0] ?? "";
  const base = title.slice(0, title.length - suffix.length).toLowerCase();
  for (const [latin, hangul] of Object.entries(aliases)) {
    if (
      base === latin + " (" + hangul + ")" ||
      base === hangul + " " + latin ||
      base === hangul + " - " + latin ||
      base === hangul + " (" + latin + ")"
    )
      return latin + suffix;
  }
  return title;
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
    { ...song, artist, title: translatedTitle(artist, song.title) },
    { ...candidate, artist },
  );
};
