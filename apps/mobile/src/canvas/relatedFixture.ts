import type { SongRow } from "@wave/client";
import { ytFavoriteWithoutFile, type YtArtistCandidate } from "@wave/core";

import { setFavoritesWithoutFile } from "@/library/favorites";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { keepRelatedSongs } from "@/nowPlaying/relatedSongs";

import { canvasDatabase } from "./canvasDatabase";
import { setCanvasOnline } from "./canvasConnectivity";

/** What Related answers: its pages of songs, one page, still loading, or nothing offline. */
export type RelatedFixture = "pages" | "one" | "loading" | "failed";

/** The made-up video the playing song was downloaded from, whose Related tab this is. */
const PLAYING_VIDEO = "canvas-related-playing";

/** A made-up picture: two colours of the wheel and a disc, different for each [index]. */
export const picture = (index: number): string => {
  const hue = (index * 67 + 12) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="hsl(${hue} 45% 32%)"/><path d="M0 240L240 ${40 + ((index * 53) % 160)}V240Z" fill="hsl(${(hue + 40) % 360} 60% 52%)"/><circle cx="${70 + ((index * 41) % 100)}" cy="90" r="${28 + ((index * 17) % 30)}" fill="hsl(${(hue + 180) % 360} 55% 72%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

// not UI text: made-up songs and artists, their names as long and as short as real ones run.
const SONGS: readonly (readonly [title: string, artist: string])[] = [
  ["Marés", "Os Faróis"],
  ["Sweater in July", "The Neighbourly"],
  ["No Rest for the Early Birds", "Cage of Elephants"],
  ["Do You Even Know?", "Polar Monkeys"],
  ["Good Enough Inc.", "Gorila Verde"],
  ["Lonely Avenue", "The Brass Keys"],
  ["Canal Lights", "Nothing But Rain"],
  ["Borrowed Kicks", "Foster the Neighbours"],
  ["Nobody Told Us", "Queens of the Paper Age"],
  ["Work It Through", "Copper Blood"],
  ["Carry Me Home", "Ferdinand & Filhos"],
  ["Someone Like Anyone (Live in Porto)", "Kings of Nowhere"],
];
const ARTISTS = [
  "The Strikes",
  "The Neighbourly",
  "Cage of Elephants",
  "The Brass Keys",
  "Maré Alta",
  "Copper Blood",
];

const songs = SONGS.map(([title, artist], index): NativeYtSong => ({
  videoId: `canvas-related-${index}`,
  title,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: (170 + ((index * 37) % 120)) * 1000,
  artworkUrl: picture(index),
  explicit: index === 3,
}));
const artists = ARTISTS.map((name, index): YtArtistCandidate => ({
  name,
  browseId: `UCcanvas${index}`,
  audience: null,
  artworkUrl: picture(index + SONGS.length),
}));

/**
 * Gives [playing], the Library song playing, a video whose Related tab reads as [fixture] says,
 * kept as if this session had read it; "failed" takes the phone offline instead, so the app's own
 * read fails. The second song is a favorite. Everything stays in this page's memory.
 */
export const relatedFixture = async (playing: SongRow, fixture: RelatedFixture): Promise<void> => {
  canvasDatabase().exec(
    `UPDATE tracks SET video_id = '${PLAYING_VIDEO}' WHERE id = ${Number(playing.id)}`,
  );
  if (fixture === "failed") {
    setCanvasOnline(false);
    return;
  }
  await setFavoritesWithoutFile([ytFavoriteWithoutFile(songs[1]!)], true);
  keepRelatedSongs(
    PLAYING_VIDEO,
    fixture === "loading"
      ? { status: "loading" }
      : {
          status: "loaded",
          answer: { songs: fixture === "one" ? songs.slice(0, 5) : songs, artists },
        },
  );
};
