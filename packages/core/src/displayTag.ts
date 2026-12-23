import { UNKNOWN_ALBUM, UNKNOWN_ARTIST } from "./library.ts";
import { catalogueOf, type AppLanguage, type Catalogue } from "./localisation.ts";

/** Translate stored stand-ins only when shown. Library identity and tags stay as stored. */
export const displayTag = (
  value: string,
  kind: "album" | "artist",
  language: AppLanguage,
): string => displayTagIn(value, kind, catalogueOf(language));

/** `displayTag` where a line is written from its [catalogue]. */
export const displayTagIn = (
  value: string,
  kind: "album" | "artist",
  { playbackText: strings }: Catalogue,
): string => {
  if (kind === "album" && value === UNKNOWN_ALBUM) return strings.unknownAlbum;
  if (kind === "artist" && value === UNKNOWN_ARTIST) return strings.unknownArtist;
  return value;
};

/**
 * A stand-in that is a whole part of a line, between its separators. Inside a sentence nothing
 * tells it from a playlist's own name: the sentence translates it (`untaggedPtBr.ts`).
 */
const STAND_IN = new RegExp(
  `(?<=^|, | · |\\n)(?:${UNKNOWN_ALBUM}|${UNKNOWN_ARTIST})(?=$|, | · |\\n)`,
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
