import type { ArtistRow, SongRow } from "@wave/client";
import { artworkUri } from "@wave/client/artworkUri";
import {
  identityKey,
  ytFavoriteWithoutFile,
  type WikidataAwardWin,
  type YtArtistAlbum,
  type YtArtistSaved,
} from "@wave/core";

import { setFavoritesWithoutFile } from "@/library/favorites";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { setYtMusicEnabled } from "@/settings/ytMusic";
import { keepYtArtist } from "@/ytmusic/knownYtArtists";

import { readLibrary as read } from "./libraryRead";

/** How many of the artist's songs YouTube Music adds: songs of the snapshot by other artists. */
const STREAMS = 7;

/** [song] as YouTube Music would list it under [artist]'s name, with a made-up video id. */
const ytSong = (song: SongRow, artist: string, videoId: string): NativeYtSong => ({
  videoId,
  title: song.title,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: song.durationMs,
  artworkUrl: artworkUri(song, "medium") ?? null,
  explicit: false,
});

/**
 * A YouTube Music page for [artist], as if just read, whose songs mix theirs in the Library with
 * ones it lacks: songs of the snapshot by other artists, credited to them and streamed. Popular
 * interleaves the two so In Library leaves gaps in the ranks, and one stream is a favorite
 * without a file (made so here), which In Library keeps. No song is invented: the titles are the
 * snapshot's. The page has a placeholder About and the Library's other artists as Fans might
 * also like and placeholder awards, for the About tab, and three singles, for Discography.
 */
const canvasArtistPage = async (
  artist: ArtistRow,
): Promise<Extract<YtArtistSaved<NativeYtSong>, { outcome: "found" }>> => {
  const own = (await read((store) => store.getArtist(artist.id)))?.songs ?? [];
  const titles = new Set(own.map((song) => song.title.toLowerCase()));
  const others = (await read((store) => store.listSongs)).filter(
    (song) => song.artist !== artist.name && !titles.has(song.title.toLowerCase()),
  );
  // A spread over the Library, not its first songs alphabetically.
  const step = Math.max(1, Math.floor(others.length / STREAMS));
  const streams = others
    .filter((_, index) => index % step === 0)
    .slice(0, STREAMS)
    .map((song) => ytSong(song, artist.name, `canvas-stream-${song.id}`));
  const files = own.map((song) => ytSong(song, artist.name, `canvas-file-${song.id}`));
  // Three of theirs, a stream, one of theirs, a stream, one of theirs, then the rest.
  const popular = [
    ...files.slice(0, 3),
    ...streams.slice(0, 1),
    ...files.slice(3, 4),
    ...streams.slice(1, 2),
    ...files.slice(4, 5),
    ...streams.slice(2),
    ...files.slice(5),
  ];
  const favorite = streams.at(-1);
  if (favorite !== undefined)
    await setFavoritesWithoutFile([ytFavoriteWithoutFile(favorite)], true);
  return {
    outcome: "found",
    checkedAt: Date.now(),
    browseId: `canvas-${artist.id}`,
    page: {
      name: artist.name,
      artworkUrl: null,
      songs: popular.slice(0, 5),
      songsPlaylistId: null,
      channelId: null,
      allSongs: popular,
      albums: [],
      singles: singlesOf(own),
      ...aboutOf(others),
      awards: { outcome: "found", checkedAt: Date.now(), wins: PLACEHOLDER_AWARDS },
    },
  };
};

/**
 * Turns YT Music on and keeps a YouTube Music page for [artist] (`canvasArtistPage`) where the
 * Library artist page reads it.
 */
export const artistInLibraryFixture = async (artist: ArtistRow): Promise<void> => {
  const saved = await canvasArtistPage(artist);
  setYtMusicEnabled(true);
  keepYtArtist(identityKey(artist.name), saved);
};

/**
 * Turns YT Music on and keeps the same page (`canvasArtistPage`) as a YouTube Music artist page
 * read by its browse id, which it returns for `openYtArtist`. Its songs that are [artist]'s play
 * the Library's files, so In Library shows; its image is the opener's cover.
 */
export const ytArtistPageFixture = async (artist: ArtistRow): Promise<string> => {
  const saved = await canvasArtistPage(artist);
  setYtMusicEnabled(true);
  // Where `useYtArtistPage` reads a page by browse id.
  keepYtArtist(`yt:${saved.browseId}`, saved);
  return saved.browseId;
};

/**
 * About for the canvas: a placeholder description (no claim about the artist), made-up counts,
 * and the first artists of [others] (the Library's other songs) as Fans might also like.
 */
const aboutOf = (others: readonly SongRow[]) => {
  const names = [...new Set(others.map((song) => song.artist))].slice(0, 6);
  return {
    description:
      "Placeholder text for the canvas. The artist's YouTube Music description shows here, " +
      "folded to its first four lines until Show more opens the rest. It runs long enough to " +
      "fold, as most artists' descriptions do, so the canvas shows the button and the counts " +
      "under the text, and how the tab reads with a real paragraph at the top of it.",
    subscribers: "1.2M",
    views: "842,113,904",
    similar: names.map((name, index) => ({
      name,
      browseId: `canvas-similar-${index}`,
      audience: null,
    })),
  };
};

/**
 * Singles & EPs for the canvas: three of the artist's own songs as YouTube Music lists singles,
 * with made-up browse ids and no year, so Discography has a kind beside the Library's albums.
 */
const singlesOf = (own: readonly SongRow[]): YtArtistAlbum[] =>
  own.slice(0, 3).map((song) => ({
    kind: "album",
    releaseType: "single",
    browseId: `canvas-single-${song.id}`,
    title: song.title,
    artists: [song.artist],
    year: null,
    artworkUrl: artworkUri(song, "medium") ?? null,
  }));

/** A placeholder win: made-up names in both languages, so no award is claimed for a real artist. */
const win = (
  group: readonly [string, string, string] | null,
  award: readonly [string, string, string],
  year: number | null,
  work: string | null,
): WikidataAwardWin => ({
  award: { id: award[0], labels: { en: award[1], pt: award[2] } },
  group: group === null ? null : { id: group[0], labels: { en: group[1], pt: group[2] } },
  year,
  work: work === null ? null : { en: work, pt: work },
});

const MUSIC = ["canvas-music", "Example Music Awards", "Prêmios Exemplo de Música"] as const;
const CRITICS = ["canvas-critics", "Example Critics' Prize", "Prêmio Exemplo da Crítica"] as const;

/** Awards for the canvas: placeholder names, five awards so Show more shows. */
const PLACEHOLDER_AWARDS: readonly WikidataAwardWin[] = [
  win(MUSIC, ["canvas-aoty", "Album of the Year", "Álbum do Ano"], 2023, "Example Album"),
  win(MUSIC, ["canvas-pop", "Best Pop Song", "Melhor Canção Pop"], 2023, "Example Song"),
  win(MUSIC, ["canvas-new", "Best New Artist", "Artista Revelação"], 2020, null),
  win(CRITICS, ["canvas-critics-aoty", "Album of the Year", "Álbum do Ano"], 2023, "Example Album"),
  win(CRITICS, ["canvas-artist", "Artist of the Year", "Artista do Ano"], 2022, null),
  win(
    ["canvas-video", "Example Video Awards", "Prêmios Exemplo de Vídeo"],
    ["canvas-best-video", "Best Video", "Melhor Vídeo"],
    2022,
    null,
  ),
  win(
    ["canvas-radio", "Example Radio Awards", "Prêmios Exemplo de Rádio"],
    ["canvas-song", "Song of the Year", "Música do Ano"],
    2021,
    null,
  ),
  win(null, ["canvas-city", "Example City Award", "Prêmio Exemplo da Cidade"], 2019, null),
];
