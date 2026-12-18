import type { FavoriteEntry, FavoritePlays } from "@wave/core";
import type { FavoriteRow } from "@wave/client";

type Entries = readonly FavoriteEntry<FavoriteRow>[] | undefined;

import { favoritePlayKey, recordingKey } from "@wave/core";

// The snapshot has only a few favorites. Give the canvas a reproducible listening history.
export const favoritePreview = (starred: Entries, history: FavoritePlays | undefined) => {
  const state = new URLSearchParams(location.search).get("state") ?? "";
  if (!state.startsWith("favorites-last-played-") || !starred || !history)
    return { starred, plays: history, latest: history };
  const now = Date.now();
  const ago = (days: number) => now - days * 86400000;
  const byTrack = new Map<number, number>();
  const byRecording = new Map<string, number>();
  const byVideo = new Map<string, number>();
  const plays = { byTrack, byRecording, byVideo };
  const songs = starred.filter((e) => e.source === "library");
  let oldest: number | undefined;
  const ages = state.endsWith("imported")
    ? [1500, 1200, 910, 750, 521, 410]
    : [380, 190, 61, 15, 1, 0.1];
  if (!state.endsWith("never"))
    songs.slice(2).forEach(({ track }, i) => {
      if (i === 0) oldest = track.id;
      byTrack.set(track.id, ago(ages[i] ?? 3));
    });
  if (state.endsWith("files")) {
    const album = "Discovery",
      artists = ["Daft Punk"];
    const extras = ["Digital Love", "Something About Us"].map((title, i) => {
      const videoId = "canvas" + i;
      if (i === 0) byVideo.set(videoId, ago(620));
      else
        byRecording.set(
          favoritePlayKey(
            recordingKey({ title, album, albumArtist: "Daft Punk", discNumber: 1, trackNumber: 9 }),
          ),
          ago(510),
        );
      return {
        source: "stream" as const,
        favoriteId: videoId,
        starredAt: ago(45),
        song: {
          videoId,
          title,
          artists,
          album,
          durationMs: 240000,
          artworkUrl: null,
          explicit: false,
        },
      };
    });
    return { starred: [...extras, ...songs.slice(2)], plays, latest: plays };
  }
  const latest =
    state.endsWith("just-now") && oldest !== undefined
      ? { ...plays, byTrack: new Map(byTrack).set(oldest, now) }
      : plays;
  return { starred: songs, plays, latest };
};
