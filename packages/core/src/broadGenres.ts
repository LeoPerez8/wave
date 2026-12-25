/**
 * Which genre labels are broad (spec #2805): too wide to say a style, or the name of a use, a
 * language or a country. A song tagged with one keeps it and may get one precise genre beside it,
 * and a broad label never takes a precise one's place.
 */

import { genreTagParts } from "./genreMixes.ts";

const BROAD = [
  ..."Pop|Rock|Metal|Punk|Indie|Alternative|Alternativo|Alternative Rock|Pop Rock|Pop/Rock".split(
    "|",
  ),
  ..."Rock Alternativo|Indie Pop/Rock|Heavy Metal|Hip-Hop|Rap|Rap/Hip Hop|Hip-Hop/Rap|R&B|RnB".split(
    "|",
  ),
  ..."R&B/Soul|Contemporary R&B|R&B Contemporâneo|Rhythm and Blues|Soul & Funk|Dance".split("|"),
  ..."Electronic|Electronica|Eletrônica|Electronic/Dance|EDM|Electro|Electropop|Dance Pop".split(
    "|",
  ),
  ..."Teen Pop|Adult Contemporary|Pop Internacional|Pop em Espanhol|Latin|Latin Music".split("|"),
  ..."Latina|Música Latina|Singer-Songwriter|Singer/Songwriter|Singer & Songwriter".split("|"),
  ..."Cantores/Compositores|Soundtrack|Trilha Sonora|Trilhas de Filmes|Filmes/Games|Films/Games".split(
    "|",
  ),
  ..."Anime|Comedy|Comédia|Black Comedy|Sketch Comedy|Experimental|Vocal|Vocal Music|Popular".split(
    "|",
  ),
  ..."Brasileira|World|World Music|Música do Mundo|Música Asiática|Música Africana".split("|"),
  ..."Música Religiosa|Infantil|Natal|Ligeira|New Age|Relaxamento".split("|"),
  ..."Music|Música|Other|Outros|YouTube".split("|"),
];

/** A label as compared: lowercase letters and digits alone, no accents. */
export const genreLabelKey = (label: string): string =>
  label
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

const BROAD_KEYS: ReadonlySet<string> = new Set(BROAD.map(genreLabelKey));

/** Whether two genre labels are one, apart from case, accents and punctuation. */
export const isSameGenreLabel = (a: string, b: string): boolean =>
  genreLabelKey(a) === genreLabelKey(b);

/** Whether [label] is broad; a joined tag ("Pop/Rock") is when each of its parts is. */
export const isBroadGenre = (label: string): boolean =>
  BROAD_KEYS.has(genreLabelKey(label)) ||
  genreTagParts(label).every((part) => BROAD_KEYS.has(genreLabelKey(part)));
