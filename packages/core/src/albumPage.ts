/**
 * The Album page (docs/spec.md, Album page), whatever the source: a Library album, a Library
 * album with its release's songs joined in, or a YouTube Music album. Each source's reader turns
 * what it read into the same songs (`AlbumPageSong`); the page's rows (disc heads, numbers), its
 * info line and the credit a one-line row matches come from here alone.
 */

import { albumDiscHeads } from "./albumDiscs.ts";
import type { AlbumCredit } from "./songRowView.ts";
import { listDuration, type ListDurationText } from "./time.ts";
import type { MixedSong } from "./ytDiscover.ts";
import { joinArtists, type YtSong } from "./ytMusic.ts";

/**
 * A song of an album's page: a Library song or a streamed one, its number on the album (null:
 * none, its cell left empty) and its disc: a number, null when untagged (disc 1), undefined when
 * its source doesn't say (a streamed song joined into a Library album). A disc's menu and length
 * go by [disc]; its head is placed by [headDisc], undefined for a song that neither leads a disc
 * nor ends one.
 */
export interface AlbumPageSong<S extends YtSong, L> {
  readonly song: MixedSong<S, L>;
  readonly number: number | null;
  readonly disc: number | null | undefined;
  readonly headDisc: number | null | undefined;
}

/** A row of an album's page: a disc's head (with the songs its menu acts on) or a song. */
export type AlbumPageItem<S extends YtSong, L> =
  | {
      readonly type: "disc";
      readonly disc: number;
      readonly songs: readonly AlbumPageSong<S, L>[];
    }
  | { readonly type: "song"; readonly entry: AlbumPageSong<S, L>; readonly index: number };

/** A Library album's [tracks], in album order, as its page lists them. */
export const libraryAlbumPageSongs = <
  S extends YtSong,
  L extends { readonly trackNumber: number | null; readonly discNumber: number | null },
>(
  tracks: readonly L[],
): AlbumPageSong<S, L>[] =>
  tracks.map((track) => ({
    song: { source: "library", track },
    number: track.trackNumber,
    disc: track.discNumber,
    headDisc: track.discNumber,
  }));

/**
 * A Library album's tracklist joined with its release's songs (Core's `ytAlbumTracklist`). The
 * disc heads are the ones the page opened with ([layout], its tracks then): a song downloaded
 * during the visit, or a streamed one, brings none of its own, so no row moves. A downloaded one
 * still joins its disc's menu and length.
 */
export const joinedAlbumPageSongs = <
  S extends YtSong,
  L extends { readonly id: number; readonly discNumber: number | null },
>(
  layout: readonly L[],
  entries: readonly (
    | { readonly source: "library"; readonly track: L; readonly number: number | null }
    | { readonly source: "stream"; readonly song: S; readonly number: number }
  )[],
): AlbumPageSong<S, L>[] => {
  const discs = new Map(layout.map((track) => [track.id, track.discNumber]));
  return entries.map((entry) =>
    entry.source === "library"
      ? {
          song: { source: "library", track: entry.track },
          number: entry.number,
          disc: entry.track.discNumber,
          headDisc: discs.get(entry.track.id),
        }
      : {
          song: { source: "stream", song: entry.song },
          number: entry.number,
          disc: undefined,
          headDisc: undefined,
        },
  );
};

/**
 * A YouTube Music album's songs ([songs], each the Library's file when it has it) with what its
 * page says of each ([tracks], in the same order): its number, else its place; its disc, when
 * the page has discs.
 */
export const ytAlbumPageSongs = <S extends YtSong, L>(
  songs: readonly MixedSong<S, L>[],
  tracks: readonly { readonly trackNumber: number | null; readonly discNumber?: number | null }[],
): AlbumPageSong<S, L>[] =>
  songs.map((song, index) => {
    const disc = tracks[index]?.discNumber ?? null;
    return { song, number: tracks[index]?.trackNumber ?? index + 1, disc, headDisc: disc };
  });

/**
 * The page's rows from its [songs]: a "Disc n" head before each disc when there is more than one
 * (Core's `albumDiscHeads`), each head with its disc's songs, then the songs in order.
 */
export const albumPageItems = <S extends YtSong, L>(
  songs: readonly AlbumPageSong<S, L>[],
): AlbumPageItem<S, L>[] => {
  const heads = new Map(
    albumDiscHeads(songs.map((song) => song.headDisc)).map((head) => [head.at, head.disc]),
  );
  const items: AlbumPageItem<S, L>[] = [];
  songs.forEach((entry, index) => {
    const disc = heads.get(index);
    if (disc !== undefined)
      items.push({
        type: "disc",
        disc,
        songs: songs.filter((song) => song.disc !== undefined && (song.disc ?? 1) === disc),
      });
    items.push({ type: "song", entry, index });
  });
  return items;
};

const lengthOf = <S extends YtSong, L extends { readonly durationMs: number | null }>(
  song: MixedSong<S, L>,
): number => (song.source === "library" ? song.track.durationMs : song.song.durationMs) ?? 0;

/** How long the album's [songs] last together: the songs whose length is known. */
export const albumPageLengthMs = <
  S extends YtSong,
  L extends { readonly durationMs: number | null },
>(
  songs: readonly AlbumPageSong<S, L>[],
): number => songs.reduce((total, entry) => total + Math.max(0, lengthOf(entry.song)), 0);

/** What an album's info line says. */
export interface AlbumInfo {
  readonly genre: string | null;
  readonly year: number | null;
  readonly songs: number;
  readonly lengthMs: number;
}

/** The info line's words: Core's catalogue `library`. */
export interface AlbumInfoWords extends ListDurationText {
  readonly songCount: (count: number) => string;
}

/**
 * The album's info line, "MPB · 1972 · 12 songs · 52 min": its genre when known, its year when
 * known, its songs and its length when any song's is known.
 */
export const albumInfoLine = (info: AlbumInfo, words: AlbumInfoWords): string =>
  [info.genre, info.year, words.songCount(info.songs), listDuration(info.lengthMs, words)]
    .filter((part) => part !== null)
    .join(" · ");

/**
 * The credit an album's one-line rows match (Core's `songRowView` `oneLine`): as the Library
 * writes it ([credit]), or its artists as YouTube Music lists them, joined as a song's are.
 */
export const albumPageCredit = (
  album:
    | { readonly credit: string; readonly compilation: boolean }
    | { readonly artists: readonly string[]; readonly compilation: boolean },
): AlbumCredit => ({
  credit: "credit" in album ? album.credit : joinArtists(album.artists),
  compilation: album.compilation,
});
