/**
 * Home's DJ card (docs/spec.md, DJ): the artist faces it fans out from its
 * right edge, or, left in Jam (DJ Jam), the people picked and its "Jam with"
 * line.
 */
import type { PlayedSeedArtist } from "./artistMixes.ts";
import { finishSteps } from "./buildSteps.ts";
import { en, type Catalogue } from "./catalogueEn.ts";
import {
  djArtistTile,
  djLibraryArtistTilesSteps,
  type DjArtistTile,
  type DjTile,
  type DjTileKey,
} from "./dj.ts";
import { jamTasteMembers, jamView, type DjMode, type JamGrid, type JamPerson } from "./djJam.ts";
import type { MagicTasteMember } from "./magicQueue.ts";

/** The most faces the DJ card shows. */
export const DJ_CARD_ARTISTS = 4;

/** The most names the DJ card's line starts with, before the card shortens it to fit. */
export const DJ_CARD_NAMES = 2;

/**
 * The artists Home's DJ card shows, at most `DJ_CARD_ARTISTS`: the artist
 * tiles of the selection the last DJ was started from ([remembered]), in the
 * order they were selected, then the most played artists ([played], most
 * played first). Album and genre tiles have no face and are skipped; an
 * artist is shown once, compared as DJ's tiles compare them, and as the
 * Library's artist when [artists] (the Library's) has them, so the card
 * shows their image.
 */
export const djCardArtists = ({
  remembered,
  played,
  artists = [],
}: {
  readonly remembered: readonly DjTile[];
  readonly played: readonly PlayedSeedArtist[];
  readonly artists?: readonly { readonly id: number; readonly name: string }[];
}): DjArtistTile[] => {
  const library = finishSteps(djLibraryArtistTilesSteps(artists));
  const faces = new Map<DjTileKey, DjArtistTile>();
  const add = (tile: DjArtistTile | null): void => {
    if (tile === null || faces.size >= DJ_CARD_ARTISTS || faces.has(tile.key)) return;
    faces.set(tile.key, tile.libraryId === null ? (library.get(tile.key) ?? tile) : tile);
  };
  for (const tile of remembered) if (tile.kind === "artist") add(tile);
  for (const artist of played)
    add(djArtistTile(artist.name, typeof artist.id === "number" ? artist.id : null));
  return [...faces.values()];
};

/** The names shown under DJ on Home, in selection order, and how many follow them. */
export const djCardSelection = (tiles: readonly DjTile[], maxNames = DJ_CARD_NAMES) => {
  const names = tiles.slice(0, Math.max(0, maxNames)).map((tile) => tile.name);
  return { names, more: tiles.length - names.length };
};

/** Home's DJ card left in Jam: who it shows and names, and the Jam its Play starts. */
export interface DjCardJam {
  /** Everyone picked, in selection order: the line names them. */
  readonly people: readonly JamPerson[];
  /** The faces the card fans out: the first `DJ_CARD_ARTISTS` people picked. */
  readonly faces: readonly JamPerson[];
  /** The taste members Play starts the Jam with (`jamTasteMembers`). */
  readonly members: readonly MagicTasteMember[];
}

/**
 * Home's DJ card in [mode] with Jam's [grid] (the remembered selection kept
 * to who is still served): the Jam it shows and plays, or null when the card
 * is DJ's: in DJ mode, or while the selection can't start a Jam (fewer than 2).
 */
export const djCardJam = (mode: DjMode, grid: JamGrid): DjCardJam | null => {
  if (mode !== "jam") return null;
  const members = jamTasteMembers(grid);
  if (members === null) return null;
  const people = jamView(grid).selection;
  return { people, faces: people.slice(0, DJ_CARD_ARTISTS), members };
};

/**
 * The card's line in Jam: "Jam with you, Marina and 1 more", the first
 * [maxNames] people in selection order, the owner named "you"; with no room
 * for a name, how many people.
 */
export const djCardJamLine = (
  people: readonly JamPerson[],
  maxNames = DJ_CARD_NAMES,
  catalogue: Catalogue = en,
): string => {
  const names = people
    .slice(0, Math.max(0, maxNames))
    .map((person) => (person.owner ? catalogue.playbackText.jamYou : person.orbit.name));
  return catalogue.home.djCard.jam(names, people.length - names.length);
};
