import { UNKNOWN_ALBUM, UNKNOWN_ARTIST } from "./library.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";

/** Translate stored stand-ins only when shown. Library identity and tags stay as stored. */
export const displayTag = (
  value: string,
  kind: "album" | "artist",
  language: AppLanguage,
): string => {
  const strings = catalogueOf(language).playbackText;
  if (kind === "album" && value === UNKNOWN_ALBUM) return strings.unknownAlbum;
  if (kind === "artist" && value === UNKNOWN_ARTIST) return strings.unknownArtist;
  return value;
};

/** A stand-in that is a whole part of a line: between separators, or after a sentence's preposition. */
const STAND_IN = new RegExp(
  `(?<=^|, | · |\\n|[“"]|(?:^|\\s)(?:de|em|para) )(?:${UNKNOWN_ALBUM}|${UNKNOWN_ARTIST})(?=$|, | · |\\n|[”".?])`,
  "gu",
);

/**
 * `displayTag` for a line as it is drawn, when all that is known is its text ("Unknown Artist ·
 * 2019", "Track 01, Unknown Artist, 3:12"). A longer name holding a stand-in stays as tagged.
 */
export const displayNames = (text: string, language: AppLanguage): string =>
  language === "en" || !text.includes("Unknown A")
    ? text
    : text.replace(STAND_IN, (name) =>
        displayTag(name, name === UNKNOWN_ALBUM ? "album" : "artist", language),
      );
